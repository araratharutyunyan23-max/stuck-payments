import type { Proposal } from '../../../shared/types.ts';
import { useLanguage } from '../i18n/language.tsx';
import { scrollBehavior } from '../lib/browser.ts';
import type { PrintedReceipt, Run } from '../lib/run.ts';
import { FIX_ID } from './Fix.tsx';

interface ReceiptBarProps {
  run: Run | null;
  printed: PrintedReceipt | null;
  isStarting: boolean;
  proposal: Proposal | null;
  onSkip: () => void;
}

/** The line above the paper. On a phone it stays at the top of the screen while the paper is being printed. */
export function ReceiptBar({ run, printed, isStarting, proposal, onSkip }: ReceiptBarProps) {
  const { t } = useLanguage();
  const isLost = run?.connection === 'lost';
  const isPrinting = run !== null && !run.instant && !printed?.complete && !isLost;
  const isDecisionNeeded = printed?.complete && proposal?.state === 'waiting';
  return (
    <div
      className={`sticky top-0 z-10 -mx-4 min-h-14 items-center justify-between gap-4 bg-counter px-[1.625rem] py-1.5 split:static split:mx-0 split:flex split:h-14 split:px-2.5 split:py-0 ${
        printed || isStarting ? 'flex' : 'hidden'
      }`}
    >
      <div className="min-w-0">
        <h2
          id="receipt-title"
          className="sr-only text-[0.9375rem] leading-tight font-semibold split:not-sr-only"
        >
          {t.receipt.title}
        </h2>
        <Status printed={printed} isStarting={isStarting} isLost={isLost} />
      </div>
      {isPrinting && (
        <button type="button" className="link shrink-0 text-sm" onClick={onSkip}>
          {t.receipt.skip}
        </button>
      )}
      {isDecisionNeeded && (
        <button type="button" className="link shrink-0 text-sm" onClick={showFix}>
          {t.receipt.toFix}
        </button>
      )}
    </div>
  );
}

/** The result is longer than most screens, and the decision is at its end. */
function showFix(): void {
  const fix = document.getElementById(FIX_ID);
  fix?.focus({ preventScroll: true });
  fix?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
}

interface StatusProps {
  printed: PrintedReceipt | null;
  isStarting: boolean;
  isLost: boolean;
}

/** Everybody sees where the agent is now. A screen reader gets the result of every step instead. */
function Status({ printed, isStarting, isLost }: StatusProps) {
  const { say, t } = useLanguage();
  const steps = printed?.blocks.filter((block) => block.type === 'step') ?? [];
  const step = steps.at(-1)?.event;

  let status = printed || isStarting ? t.receipt.starting : t.receipt.ready;
  let spoken = step ? say(step.summary) : '';
  if (isLost) status = t.receipt.lost;
  else if (printed?.verdict) {
    status = t.receipt.done(steps.length);
    spoken = t.verdict.cause[printed.verdict.verdict.cause];
  } else if (printed?.failure) {
    status = t.receipt.stopped;
    spoken = say(printed.failure.message);
  } else if (step) {
    status = printed?.queued ? t.receipt.step(step.n, t.tool[step.tool]) : t.receipt.thinking;
  }
  return (
    <>
      <p className="text-sm leading-snug text-muted">{status}</p>
      <p role="status" className="sr-only">
        {spoken}
      </p>
    </>
  );
}
