import { type ReactNode, useEffect, useRef } from 'react';
import { formatMoney } from '../../../shared/money.ts';
import type { Lang, Proposal, Verdict } from '../../../shared/types.ts';
import { useLanguage } from '../i18n/language.tsx';
import { scrollBehavior } from '../lib/browser.ts';
import type { Decision } from '../lib/demo.ts';
import { formatMoment, keepTogether } from '../lib/format.ts';
import { Leader } from './Leader.tsx';
import { StampInk } from './marks.tsx';
import { Notice, ProblemNotice } from './Notice.tsx';
import type { ReceiptActions } from './Receipt.tsx';

/** The place where a person decides. */
export const FIX_ID = 'fix';

interface FixProps {
  verdict: Verdict;
  proposal: Proposal | null;
  lang: Lang;
  decision: Decision | null;
  suggestion: ReactNode;
  animation: string;
  actions: ReceiptActions;
}

export function Fix({ verdict, proposal, lang, decision, suggestion, animation, actions }: FixProps) {
  const { t } = useLanguage();
  return (
    <div
      id={FIX_ID}
      tabIndex={-1}
      className={`mt-4 scroll-mt-20 border-t border-dashed border-lane pt-3 ${animation}`}
    >
      <p className="font-bold uppercase">{proposal ? t.fix.title : t.fix.noChange}</p>
      <h4 className="text-[0.9375rem] leading-snug font-extrabold">{t.fix.kind[verdict.fix.kind]}</h4>
      <p lang={lang} className="mt-1.5">
        {keepTogether(verdict.fix.reason)}
      </p>
      {proposal && (
        <>
          <div className="mt-3">
            <Leader label={t.fix.payment} value={proposal.paymentId} />
            <Leader label={t.fix.amount} value={formatMoney(proposal.amount)} />
          </div>
          <p className="mt-1.5">{t.fix.effect[proposal.kind]}</p>
          {proposal.state === 'waiting' ? (
            <Buttons result={proposal.result} decision={decision} actions={actions} />
          ) : (
            <Outcome proposal={proposal} suggestion={suggestion} isFresh={decision?.fresh ?? false} />
          )}
        </>
      )}
    </div>
  );
}

interface ButtonsProps {
  /** Why the last attempt has not changed anything. */
  result: Proposal['result'];
  decision: Decision | null;
  actions: ReceiptActions;
}

function Buttons({ result, decision, actions }: ButtonsProps) {
  const { say, t } = useLanguage();
  const element = useRef<HTMLDivElement>(null);
  const pending = decision?.pending ?? null;
  const hasNews = decision !== null && !pending;
  useEffect(() => {
    if (hasNews) element.current?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
  }, [hasNews]);

  const press = (action: () => void) => () => {
    if (!pending) action();
  };

  if (decision?.problem?.kind === 'expired') {
    // There is nothing left to confirm.
    return (
      <div ref={element} className="mt-3">
        <ProblemNotice problem={decision.problem} onRenew={actions.renew} />
      </div>
    );
  }
  return (
    <div ref={element} className="mt-3">
      {decision?.problem && <ProblemNotice problem={decision.problem} onRenew={actions.renew} />}
      {result && !pending && <Notice title={t.fix.notYet}>{say(result)}</Notice>}
      <div className="mt-3 flex flex-wrap gap-3">
        <button
          type="button"
          className="button button-main grow"
          aria-disabled={pending !== null}
          onClick={press(actions.confirm)}
        >
          {t.fix.confirm}
        </button>
        <button
          type="button"
          className="button"
          aria-disabled={pending !== null}
          onClick={press(actions.reject)}
        >
          {t.fix.reject}
        </button>
      </div>
      <p role="status" className="mt-2 text-muted">
        {pending === 'confirm' && t.fix.confirming}
        {pending === 'reject' && t.fix.rejecting}
        {!pending && t.fix.askedAgain}
      </p>
    </div>
  );
}

interface OutcomeProps {
  proposal: Proposal;
  suggestion: ReactNode;
  isFresh: boolean;
}

/** Takes the focus from the button that has just disappeared. */
function Outcome({ proposal, suggestion, isFresh }: OutcomeProps) {
  const { lang, say, t } = useLanguage();
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isFresh) return;
    element.current?.focus({ preventScroll: true });
    element.current?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
  }, [isFresh]);

  const moment = formatMoment(proposal.decidedAt ?? proposal.createdAt, lang);
  const result = proposal.result && <p>{say(proposal.result)}</p>;
  return (
    <div ref={element} tabIndex={-1} className="mt-3 min-h-24">
      {proposal.state === 'applied' && (
        <>
          <p className="font-bold text-good">{t.fix.applied}</p>
          {result}
          <div className="pt-4 pb-3 text-center">
            <StampInk />
            <p className={`stamp ${isFresh ? 'stamp-falls' : ''}`}>
              {t.fix.stamp}
              <br />
              <time dateTime={proposal.decidedAt ?? undefined}>{moment}</time>
            </p>
          </div>
        </>
      )}
      {proposal.state === 'rejected' && (
        <>
          <p className="font-bold">{t.fix.rejected(moment)}</p>
          <p>{t.fix.notChanged}</p>
        </>
      )}
      {proposal.state === 'blocked' && (
        <Notice title={t.fix.blocked}>{proposal.result ? say(proposal.result) : t.fix.notChanged}</Notice>
      )}
      {suggestion && <div className="mt-3 font-sans text-sm">{suggestion}</div>}
    </div>
  );
}
