import type { FactKind, TimelineEntry } from '../../../shared/types.ts';
import { isSameDay } from './format.ts';

/** Shorter pauses get no note: the retries of one delivery have to look like one story. */
export const LONG_PAUSE_MS = 15 * 60_000;

/** Our server saves a callback within seconds after DemoPay has sent it. */
const SAME_CALLBACK_MS = 20_000;

const CALLBACK_RECORDS: ReadonlySet<FactKind> = new Set([
  'callback_ok',
  'callback_rejected',
  'callback_duplicate',
  'callback_ignored',
]);

/** One callback on its way from DemoPay to us. What DemoPay says about it, what we have saved, or both. */
export interface CallbackRow {
  type: 'callback';
  at: string;
  delivery: TimelineEntry | null;
  record: TimelineEntry | null;
  arrived: boolean;
  /** What our server answered. Null when it did not answer in time or DemoPay was not asked about it. */
  httpStatus: number | null;
}

export interface FactRow {
  type: 'fact';
  at: string;
  entry: TimelineEntry;
}

export type TimelineRow =
  CallbackRow | FactRow | { type: 'day'; at: string } | { type: 'pause'; at: string; ms: number };

/** A fix gives a record a new state under the same ref. The old state stays: the evidence was about it. */
export const factKey = ({ ref, title }: TimelineEntry) => `${ref} ${title.en}`;

/** Every fact once, in time order. */
export function mergeFacts(...lists: readonly (readonly TimelineEntry[])[]): TimelineEntry[] {
  const byKey = new Map<string, TimelineEntry>();
  for (const entry of lists.flat()) byKey.set(factKey(entry), entry);
  return [...byKey.values()].sort((a, b) => time(a) - time(b));
}

/** Rows in time order, with a note for every new day and every long pause. */
export function buildTimeline(facts: readonly TimelineEntry[]): TimelineRow[] {
  const rows = pairCallbacks(facts).sort((a, b) => time(a) - time(b) || rank(a) - rank(b));
  return rows.flatMap((row, index): TimelineRow[] => {
    const previous = rows[index - 1];
    if (!previous) return [{ type: 'day', at: row.at }, row];

    const ms = time(row) - time(previous);
    const pause: TimelineRow[] = ms >= LONG_PAUSE_MS ? [{ type: 'pause', at: row.at, ms }] : [];
    const day: TimelineRow[] = isSameDay(previous.at, row.at) ? [] : [{ type: 'day', at: row.at }];
    return [...pause, ...day, row];
  });
}

/** In the same second what DemoPay did comes first, because our records and our log are the answer to it. */
function rank(row: CallbackRow | FactRow): number {
  return row.type === 'callback' || row.entry.lane === 'gateway' ? 0 : 1;
}

function pairCallbacks(facts: readonly TimelineEntry[]): (CallbackRow | FactRow)[] {
  const unpaired = new Set(facts.filter((fact) => CALLBACK_RECORDS.has(fact.kind)));
  const others = facts.filter((fact) => !unpaired.has(fact));

  const rows = others.map((fact): CallbackRow | FactRow => {
    if (fact.kind !== 'delivery_attempt') return { type: 'fact', at: fact.at, entry: fact };
    const record = nearestRecord(fact, [...unpaired]);
    if (record) unpaired.delete(record);
    return callbackRow(fact, fact, record);
  });
  return [...rows, ...[...unpaired].map((record) => callbackRow(record, null, record))];
}

function nearestRecord(delivery: TimelineEntry, records: readonly TimelineEntry[]): TimelineEntry | null {
  const distance = (record: TimelineEntry) => Math.abs(time(record) - time(delivery));
  const near = records.filter(
    (record) => record.paymentId === delivery.paymentId && distance(record) <= SAME_CALLBACK_MS,
  );
  return near.sort((a, b) => distance(a) - distance(b))[0] ?? null;
}

function callbackRow(
  source: TimelineEntry,
  delivery: TimelineEntry | null,
  record: TimelineEntry | null,
): CallbackRow {
  // Our own record is the better witness: a slow answer looks like a failure to DemoPay,
  // although the callback did arrive.
  const arrived = record ? record.kind !== 'callback_rejected' : source.tone !== 'bad';
  const httpStatus = delivery?.httpStatus ?? null;
  return { type: 'callback', at: source.at, delivery, record, arrived, httpStatus };
}

const time = ({ at }: { at: string }) => Date.parse(at);
