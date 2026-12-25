import type {
  CheckEvent,
  Lang,
  ReceiptLine,
  RunEvent,
  RunFailedEvent,
  RunStartedEvent,
  StepEvent,
  TimelineEntry,
  VerdictEvent,
} from '../../../shared/types.ts';

export type Connection = 'open' | 'reconnecting' | 'lost';

/** One investigation as the browser knows it. `printed` counts the pieces that are already on the paper. */
export interface Run {
  id: string;
  lang: Lang;
  events: readonly RunEvent[];
  printed: number;
  /** true: everything that has arrived is shown at once, without printing. */
  instant: boolean;
  connection: Connection;
}

export type RunAction =
  | { type: 'received'; index: number; event: RunEvent }
  | { type: 'printed' }
  | { type: 'skipped' }
  | { type: 'connection'; connection: Connection };

/** The verdict is printed in this order, one part after another. */
export const VERDICT_PARTS = ['total', 'story', 'evidence', 'fix', 'reply'] as const;
export type VerdictPart = (typeof VERDICT_PARTS)[number];

export function newRun(id: string, lang: Lang, instant: boolean): Run {
  return { id, lang, events: [], printed: 0, instant, connection: 'open' };
}

/** A run that ended before the page was loaded. */
export function restoredRun(events: readonly RunEvent[]): Run | null {
  const started = events.find((event) => event.type === 'started');
  return started ? { ...newRun(started.runId, started.lang, true), events } : null;
}

export function runReducer(run: Run, action: RunAction): Run {
  switch (action.type) {
    case 'received':
      // After a reconnect the server may repeat events that are already here.
      if (action.index < run.events.length) return run;
      return { ...run, connection: 'open', events: [...run.events, action.event] };
    case 'printed':
      return { ...run, printed: Math.min(run.printed + 1, pieceCount(run.events)) };
    case 'skipped':
      return { ...run, instant: true };
    case 'connection':
      return { ...run, connection: action.connection };
  }
}

export interface PrintedStep {
  type: 'step';
  event: StepEvent;
  lines: readonly ReceiptLine[];
}

export interface PrintedChecks {
  type: 'checks';
  checks: readonly CheckEvent[];
}

/** What the paper shows now. */
export interface PrintedReceipt {
  started: RunStartedEvent | null;
  blocks: readonly (PrintedStep | PrintedChecks)[];
  verdict: VerdictEvent | null;
  parts: readonly VerdictPart[];
  failure: RunFailedEvent | null;
  facts: readonly TimelineEntry[];
  /** How many pieces are on the paper, and how many have arrived and wait for their turn. */
  onPaper: number;
  queued: number;
  /** The agent has finished and everything is on the paper. */
  complete: boolean;
}

export function printReceipt(run: Run): PrintedReceipt {
  const total = pieceCount(run.events);
  const onPaper = run.instant ? total : run.printed;
  const queued = total - onPaper;
  let left = onPaper;

  let started: RunStartedEvent | null = null;
  let verdict: VerdictEvent | null = null;
  let failure: RunFailedEvent | null = null;
  let parts: readonly VerdictPart[] = [];
  const blocks: (PrintedStep | { type: 'checks'; checks: CheckEvent[] })[] = [];
  const facts: TimelineEntry[] = [];

  for (const event of run.events) {
    if (left <= 0) break;
    const shown = Math.min(left, pieces(event));
    left -= shown;

    if (event.type === 'started') started = event;
    else if (event.type === 'failed') failure = event;
    else if (event.type === 'step') {
      blocks.push({ type: 'step', event, lines: event.lines.slice(0, shown - 1) });
      facts.push(...event.facts);
    } else if (event.type === 'check') {
      const last = blocks.at(-1);
      // Every new answer of the agent is checked from the beginning, so a repeated check opens a new block.
      const sameAttempt =
        last?.type === 'checks' && !last.checks.some((check) => check.check === event.check);
      if (sameAttempt) last.checks.push(event);
      else blocks.push({ type: 'checks', checks: [event] });
    } else {
      verdict = event;
      parts = VERDICT_PARTS.slice(0, shown);
    }
  }

  const complete = isFinished(run) && queued === 0;
  return { started, blocks, verdict, parts, failure, facts, onPaper, queued, complete };
}

/** Nothing comes after a verdict or a failure. */
export function isLastEvent(event: RunEvent): boolean {
  return event.type === 'verdict' || event.type === 'failed';
}

/** The server has sent everything. */
export function isFinished(run: Run): boolean {
  return run.events.some(isLastEvent);
}

/** How long to wait before the next piece, in milliseconds. A long queue is printed faster. */
export function printDelay(run: Run): number {
  const { queued, verdict } = printReceipt(run);
  if (verdict) return 420;
  return queued > 10 ? 90 : 210;
}

function pieceCount(events: readonly RunEvent[]): number {
  return events.reduce((sum, event) => sum + pieces(event), 0);
}

function pieces(event: RunEvent): number {
  if (event.type === 'step') return 1 + event.lines.length;
  return event.type === 'verdict' ? VERDICT_PARTS.length : 1;
}
