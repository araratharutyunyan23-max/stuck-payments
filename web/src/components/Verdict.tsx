import type { ReactNode } from 'react';
import type {
  Proposal,
  TicketDetails,
  TimelineEntry,
  Verdict as VerdictData,
} from '../../../shared/types.ts';
import { useLanguage } from '../i18n/language.tsx';
import type { Decision } from '../lib/demo.ts';
import { formatTime, keepTogether } from '../lib/format.ts';
import type { Run, VerdictPart } from '../lib/run.ts';
import { Fix } from './Fix.tsx';
import { Leader } from './Leader.tsx';
import type { ReceiptActions } from './Receipt.tsx';
import { Reply } from './Reply.tsx';

interface VerdictProps {
  verdict: VerdictData;
  parts: readonly VerdictPart[];
  run: Run;
  ticket: TicketDetails;
  facts: readonly TimelineEntry[];
  proposal: Proposal | null;
  decision: Decision | null;
  /** What to look at next, once there is nothing left to decide. */
  suggestion: ReactNode;
  actions: ReceiptActions;
}

export function Verdict(props: VerdictProps) {
  const { verdict, parts, run, ticket, facts, proposal, decision, suggestion, actions } = props;
  const { lang, t } = useLanguage();
  const animation = run.instant ? '' : 'print-line';

  return (
    <div data-result className="mt-4 border-t-[0.1875rem] border-double border-ink pt-3">
      <div className={animation}>
        <p className="font-bold uppercase">{t.verdict.total}</p>
        <h3 className="text-xl leading-[1.25] font-extrabold text-balance">
          {t.verdict.cause[verdict.cause]}
        </h3>
        <Leader className="mt-1.5" label={t.verdict.where} value={t.verdict.side[verdict.side]} />
      </div>

      {parts.includes('story') && (
        <div className={`mt-3 ${animation}`}>
          <p lang={run.lang}>{keepTogether(verdict.whatHappened)}</p>
          {run.lang !== lang && <p className="mt-1.5 text-muted">{t.verdict.writtenIn}</p>}
          {verdict.warning && (
            <div className="mt-3 border border-bad px-3 py-2">
              <p className="font-bold text-bad">{t.verdict.warning}</p>
              <p lang={run.lang}>{keepTogether(verdict.warning)}</p>
            </div>
          )}
        </div>
      )}

      {parts.includes('evidence') && (
        <div className={`mt-4 ${animation}`}>
          <h4 className="font-bold">{t.verdict.evidence}</h4>
          <Evidence items={verdict.evidence} lang={run.lang} facts={facts} onShowFact={actions.showFact} />
          {verdict.alsoAffected.length > 0 && (
            <>
              <Leader
                className="mt-2"
                label={t.verdict.alsoAffected}
                value={verdict.alsoAffected.join(', ')}
              />
              <p className="text-muted">{t.verdict.alsoAffectedNote}</p>
            </>
          )}
        </div>
      )}

      {parts.includes('fix') && (
        <Fix
          verdict={verdict}
          proposal={proposal}
          lang={run.lang}
          decision={decision}
          suggestion={suggestion}
          animation={animation}
          actions={actions}
        />
      )}
      {parts.includes('reply') && (
        <Reply text={verdict.reply} lang={ticket.lang} fix={proposal?.state ?? null} animation={animation} />
      )}
    </div>
  );
}

export const evidenceId = (ref: string) => `evidence-${ref}`;

interface EvidenceProps {
  items: VerdictData['evidence'];
  lang: Run['lang'];
  facts: readonly TimelineEntry[];
  onShowFact: (fact: TimelineEntry) => void;
}

function Evidence({ items, lang, facts, onShowFact }: EvidenceProps) {
  const { t } = useLanguage();
  return (
    <ul>
      {items.map(({ ref, why }) => {
        // The earliest state is the one the agent has read. A fix adds a later one.
        const fact = facts.find((entry) => entry.ref === ref);
        if (!fact) {
          return (
            <li key={ref} className="flex min-h-10 flex-wrap items-baseline gap-x-3 py-1.5">
              <span className="shrink-0 text-muted">{t.verdict.log}</span>
              <span lang={lang} className="min-w-0 flex-[1_1_10rem]">
                {keepTogether(why)}
              </span>
            </li>
          );
        }
        return (
          <li key={ref}>
            <button
              id={evidenceId(ref)}
              type="button"
              onClick={() => onShowFact(fact)}
              className="group -mx-2 flex min-h-10 w-[calc(100%+1rem)] cursor-pointer flex-wrap items-baseline gap-x-3 px-2 py-1.5 text-start hover:bg-stamp/8"
            >
              <span className="shrink-0 text-stamp underline decoration-1 underline-offset-[0.25em] group-hover:decoration-2">
                {formatTime(fact.at)}
              </span>
              <span lang={lang} className="min-w-0 flex-[1_1_10rem]">
                {keepTogether(why)}
              </span>
              <span className="sr-only">. {t.verdict.showFact}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
