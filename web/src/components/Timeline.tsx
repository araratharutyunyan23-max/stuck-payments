import { type ReactNode, useEffect, useRef } from 'react';
import type { TimelineEntry } from '../../../shared/types.ts';
import { useLanguage } from '../i18n/language.tsx';
import { scrollBehavior } from '../lib/browser.ts';
import { formatDate, formatPause, formatTime } from '../lib/format.ts';
import { buildTimeline, type CallbackRow, factKey, type TimelineRow } from '../lib/timeline.ts';
import { ArrowHead, BrokenEnd } from './marks.tsx';

export interface Mark {
  fact: TimelineEntry;
  /** Changes with every press, so that the same fact can be shown again. */
  press: number;
}

interface TimelineProps {
  known: readonly TimelineEntry[];
  facts: readonly TimelineEntry[];
  isLive: boolean;
  /** Until then the lane of DemoPay is empty, and the page says why. */
  isGatewayAsked: boolean;
  marked: Mark | null;
  onBack: () => void;
}

export function Timeline({ known, facts, isLive, isGatewayAsked, marked, onBack }: TimelineProps) {
  const { t } = useLanguage();
  const knownRefs = new Set(known.map((entry) => entry.ref));
  const context: FactContext = {
    isNew: (entry) => isLive && !knownRefs.has(entry.ref),
    marked,
    onBack,
  };
  const rows = buildTimeline(facts);

  return (
    <section
      aria-labelledby="timeline-title"
      className="bg-panel px-4 pt-2 pb-8 [grid-area:timeline] split:ps-6 desk:px-8"
    >
      <h2 id="timeline-title" className="border-t border-line pt-5 text-[0.9375rem] font-semibold">
        {t.timeline.title}
      </h2>
      <p className="mt-1 max-w-[60ch] text-sm text-pretty text-muted">{t.timeline.legend}</p>
      <div className="sticky top-0 z-10 mt-2 grid grid-cols-[4.375rem_minmax(0,1fr)] bg-panel text-sm font-semibold">
        <span className="py-1.5 font-mono text-xs leading-5 font-normal text-muted">UTC</span>
        <div className="flex flex-wrap gap-x-4 py-1.5">
          <span>{t.timeline.shop}</span>
          <span className="ms-auto">{t.timeline.gateway}</span>
        </div>
      </div>
      {!isGatewayAsked && (
        <Lanes>
          <p className="ms-auto max-w-[60%] pe-3 pt-1 pb-2 text-end text-sm text-muted">
            {t.timeline.notAsked}
          </p>
        </Lanes>
      )}
      <ol>
        {rows.map((row) => (
          <Row key={rowKey(row)} row={row} context={context} />
        ))}
      </ol>
    </section>
  );
}

interface FactContext {
  isNew: (entry: TimelineEntry) => boolean;
  marked: Mark | null;
  onBack: () => void;
}

function rowKey(row: TimelineRow): string {
  if (row.type === 'fact') return factKey(row.entry);
  const callback = row.type === 'callback' && (row.delivery ?? row.record);
  return callback ? factKey(callback) : `${row.type} ${row.at}`;
}

function Row({ row, context }: { row: TimelineRow; context: FactContext }) {
  const { lang, t } = useLanguage();
  switch (row.type) {
    case 'day':
      return (
        <li>
          <Lanes>
            <p className="py-1.5 text-center text-[0.8125rem] font-semibold">{formatDate(row.at, lang)}</p>
          </Lanes>
        </li>
      );
    case 'pause':
      return (
        <li>
          <Lanes dashed>
            <p className="py-2 text-center text-[0.8125rem] text-muted">
              {t.timeline.later(formatPause(row.ms, lang))}
            </p>
          </Lanes>
        </li>
      );
    case 'callback':
      return (
        <li>
          <Lanes at={row.at}>
            <Callback row={row} context={context} />
          </Lanes>
        </li>
      );
    case 'fact':
      return (
        <li>
          <Lanes at={row.at}>
            <Fact entry={row.entry} context={context} hasDot />
          </Lanes>
        </li>
      );
  }
}

function Lanes({ at, dashed = false, children }: { at?: string; dashed?: boolean; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.375rem_minmax(0,1fr)]">
      <span className="pt-1 font-mono text-xs leading-5 text-muted">
        {at && <time dateTime={at}>{formatTime(at)}</time>}
      </span>
      <div className={`lanes ${dashed ? 'lanes-pause' : ''}`}>{children}</div>
    </div>
  );
}

const DOT_COLOR = { neutral: 'text-ink', good: 'text-good', bad: 'text-bad' };

function Fact({
  entry,
  context,
  hasDot = false,
}: {
  entry: TimelineEntry;
  context: FactContext;
  hasDot?: boolean;
}) {
  const { say, t } = useLanguage();
  const element = useRef<HTMLDivElement>(null);
  const { marked } = context;
  const mark = marked && factKey(marked.fact) === factKey(entry) ? marked : null;
  const isGateway = entry.lane === 'gateway';

  useEffect(() => {
    if (!mark || !element.current) return;
    element.current.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
    element.current.focus({ preventScroll: true });
  }, [mark]);

  return (
    <div
      ref={element}
      tabIndex={-1}
      className={`relative py-1 text-sm leading-5 ${isGateway ? 'ps-[14%] pe-3.5 text-end' : 'ps-3.5 pe-[14%]'} ${
        mark ? 'bg-stamp/12 outline-2 -outline-offset-1 outline-stamp' : ''
      } ${context.isNew(entry) ? 'fact-new' : ''}`}
    >
      {hasDot && (
        <span
          aria-hidden="true"
          className={`lane-dot ${DOT_COLOR[entry.tone]} ${isGateway ? '-right-[0.3125rem]' : '-left-[0.3125rem]'}`}
        />
      )}
      <span className="sr-only">
        {entry.lane === 'customer' ? t.timeline.customer : t.timeline[entry.lane]}:{' '}
      </span>
      <span
        className={`${entry.kind === 'log' ? 'font-mono text-xs' : ''} ${entry.tone === 'bad' ? 'text-bad' : ''}`}
      >
        {say(entry.title)}
      </span>
      {mark && (
        <div>
          <button
            type="button"
            className="link split:sr-only split:focus:not-sr-only"
            onClick={context.onBack}
          >
            {t.timeline.backToReceipt}
          </button>
        </div>
      )}
    </div>
  );
}

function Callback({ row, context }: { row: CallbackRow; context: FactContext }) {
  const { t } = useLanguage();
  const { delivery, record, arrived, httpStatus } = row;
  const isNew = [delivery, record].some((entry) => entry && context.isNew(entry));
  return (
    <div className="py-1">
      {delivery && <Fact entry={delivery} context={context} />}
      <div className={`flex h-5 items-center ${arrived ? '' : 'text-bad'} ${isNew ? 'arrow-new' : ''}`}>
        <span className="sr-only">{arrivalText(row, t.timeline)}</span>
        {arrived ? (
          <ArrowHead />
        ) : (
          <>
            <span
              aria-hidden="true"
              className="ms-auto w-[38%] pe-2 text-end font-mono text-[0.8125rem] font-bold"
            >
              {httpStatus ?? t.timeline.noCode}
            </span>
            <BrokenEnd />
          </>
        )}
        <span aria-hidden="true" className="h-0.5 flex-1 bg-current" />
      </div>
      {record && <Fact entry={record} context={context} />}
    </div>
  );
}

function arrivalText(
  { arrived, httpStatus }: CallbackRow,
  texts: { arrived: string; lost: string; lostWithCode: (code: number) => string },
): string {
  if (arrived) return texts.arrived;
  return httpStatus ? texts.lostWithCode(httpStatus) : texts.lost;
}
