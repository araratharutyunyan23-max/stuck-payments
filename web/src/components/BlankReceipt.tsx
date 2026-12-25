import { useLanguage } from '../i18n/language.tsx';
import type { Problem } from '../lib/api.ts';
import { Leader } from './Leader.tsx';
import { Notice, ProblemNotice } from './Notice.tsx';

interface BlankReceiptProps {
  isStarting: boolean;
  busyWith: string | null;
  problem: Problem | null;
  onInvestigate: () => void;
  onOpenTicket: (ticketId: string) => void;
  onRenew: () => void;
}

export function BlankReceipt(props: BlankReceiptProps) {
  const { isStarting, busyWith, problem, onInvestigate, onOpenTicket, onRenew } = props;
  const { t } = useLanguage();
  return (
    <div className="space-y-4">
      {busyWith ? (
        <Notice isCalm action={t.receipt.openBusy} onAction={() => onOpenTicket(busyWith)}>
          {t.receipt.busy(busyWith)}
        </Notice>
      ) : (
        <button
          type="button"
          className="button button-main w-full"
          aria-disabled={isStarting}
          onClick={onInvestigate}
        >
          {isStarting ? t.receipt.starting : t.receipt.investigate}
        </button>
      )}
      {problem && <ProblemNotice problem={problem} onRenew={onRenew} />}
      <div className="text-muted">
        <p>{t.receipt.blankIntro}</p>
        <div className="mt-3 space-y-2">
          {t.receipt.blankLabels.map((label) => (
            <Leader key={label} label={label} />
          ))}
        </div>
      </div>
    </div>
  );
}
