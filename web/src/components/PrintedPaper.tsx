import type { ReactNode } from 'react';
import type {
  CheckEvent,
  Lang,
  Proposal,
  RunStartedEvent,
  TicketDetails,
  TimelineEntry,
} from '../../../shared/types.ts';
import { useLanguage } from '../i18n/language.tsx';
import type { Texts } from '../i18n/texts.ts';
import type { Decision } from '../lib/demo.ts';
import { callText, formatDate } from '../lib/format.ts';
import { isFinished, type PrintedReceipt, type PrintedStep, type Run } from '../lib/run.ts';
import { Leader } from './Leader.tsx';
import { Notice } from './Notice.tsx';
import type { ReceiptActions } from './Receipt.tsx';
import { Verdict } from './Verdict.tsx';

interface PrintedPaperProps {
  ticket: TicketDetails;
  run: Run;
  printed: PrintedReceipt;
  facts: readonly TimelineEntry[];
  proposal: Proposal | null;
  decision: Decision | null;
  suggestion: ReactNode;
  actions: ReceiptActions;
}

export function PrintedPaper(props: PrintedPaperProps) {
  const { ticket, run, printed, facts, proposal, decision, suggestion, actions } = props;
  const { lang, say, t } = useLanguage();
  const { started, blocks, verdict, parts, failure } = printed;
  const isWorking = !printed.complete && run.connection !== 'lost';
  const animation = run.instant ? '' : 'print-line';

  return (
    <div>
      <div className="text-center">
        <p className="text-lg leading-tight font-extrabold tracking-[0.12em] uppercase">Demo Notes</p>
        <p>{t.receipt.subtitle}</p>
      </div>
      <div className="mt-3">
        <Leader label={t.receipt.ticket} value={ticket.id} />
        <Leader label={t.receipt.customer} value={ticket.customerName} />
        {started && (
          <div className={animation}>
            <Leader label={t.receipt.agent} value={started.model} />
            <Leader label={t.receipt.decisions} value={sourceText(started, lang, t)} />
          </div>
        )}
      </div>

      {blocks.map((block, index) =>
        block.type === 'step' ? (
          <Step key={`step ${block.event.n}`} step={block} animation={animation} />
        ) : (
          <Checks
            // biome-ignore lint/suspicious/noArrayIndexKey: blocks are only ever added at the end
            key={`checks ${index}`}
            checks={block.checks}
            isFinal={isFinished(run) && index === blocks.length - 1}
            animation={animation}
          />
        ),
      )}

      {run.connection !== 'open' && (
        <div className="mt-4">
          <Notice>{run.connection === 'lost' ? t.problem.lost : t.problem.reconnecting}</Notice>
        </div>
      )}
      {isWorking && !verdict && <div aria-hidden="true" className="print-head mt-4 mb-1" />}

      {failure && (
        <div data-result className="mt-4 border-t-[0.1875rem] border-double border-ink pt-3">
          <p className="text-lg leading-snug font-bold text-bad">{t.failure[failure.reason]}</p>
          <p className="mt-2">{say(failure.message)}</p>
        </div>
      )}
      {verdict && (
        <Verdict
          verdict={verdict.verdict}
          parts={parts}
          run={run}
          ticket={ticket}
          facts={facts}
          proposal={proposal}
          decision={decision}
          suggestion={suggestion}
          actions={actions}
        />
      )}
    </div>
  );
}

function sourceText({ source, recordedAt }: RunStartedEvent, lang: Lang, t: Texts): string {
  if (source === 'live') return t.receipt.live;
  return recordedAt ? t.receipt.recordedOn(formatDate(recordedAt, lang)) : t.receipt.recorded;
}

function Step({ step: { event, lines }, animation }: { step: PrintedStep; animation: string }) {
  const { say, t } = useLanguage();
  return (
    <div className="mt-3 border-t border-dashed border-lane pt-2.5">
      <div className={animation}>
        <p className="font-bold">
          {event.n}. {t.tool[event.tool]}
        </p>
        <p className="text-xs text-muted">{callText(event.tool, event.input)}</p>
      </div>
      {lines.map((line) => (
        <Leader
          key={`${line.label.en} ${line.value.en}`}
          className={animation}
          label={say(line.label)}
          value={say(line.value)}
          tone={line.tone}
        />
      ))}
    </div>
  );
}

interface ChecksProps {
  checks: readonly CheckEvent[];
  /** The agent has no more attempts. */
  isFinal: boolean;
  animation: string;
}

function Checks({ checks, isFinal, animation }: ChecksProps) {
  const { say, t } = useLanguage();
  const isRefused = checks.some((check) => !check.ok);
  return (
    <div className="mt-3 border-t border-dashed border-lane pt-2.5">
      <p className="font-bold">{t.checks.title}</p>
      {checks.map(({ check, ok, detail }) => (
        <div key={check} className={animation}>
          <Leader
            label={t.checks.name[check]}
            value={ok ? t.checks.yes : t.checks.no}
            tone={ok ? 'good' : 'bad'}
          />
          {!ok && <p className="text-bad">{say(detail)}</p>}
        </div>
      ))}
      {isRefused && !isFinal && checks.length === 3 && <p>{t.checks.sentBack}</p>}
    </div>
  );
}
