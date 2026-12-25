import type { TicketDetails, TimelineEntry } from '../../../shared/types.ts';
import { useLanguage } from '../i18n/language.tsx';
import type { Problem } from '../lib/api.ts';
import type { Decision } from '../lib/demo.ts';
import type { PrintedReceipt, Run } from '../lib/run.ts';
import { useReceiptScroll } from '../useReceiptScroll.ts';
import { BlankReceipt } from './BlankReceipt.tsx';
import { TornEdge } from './marks.tsx';
import { ProblemNotice } from './Notice.tsx';
import { PrintedPaper } from './PrintedPaper.tsx';
import { ReceiptBar } from './ReceiptBar.tsx';

export interface ReceiptActions {
  investigate(): void;
  reconnect(): void;
  skip(): void;
  openTicket(ticketId: string): void;
  showFact(fact: TimelineEntry): void;
  confirm(): void;
  reject(): void;
  /** Throws the expired copy of the demo away and takes a new one. */
  renew(): void;
}

interface ReceiptProps {
  ticket: TicketDetails;
  run: Run | null;
  printed: PrintedReceipt | null;
  facts: readonly TimelineEntry[];
  isStarting: boolean;
  startProblem: Problem | null;
  /** Another ticket, if the agent is working on it now. */
  busyWith: string | null;
  /** The ticket to look at after this one. */
  suggestedId: string | null;
  decision: Decision | null;
  actions: ReceiptActions;
}

export function Receipt(props: ReceiptProps) {
  const { ticket, run, printed, facts, isStarting, startProblem, busyWith, suggestedId, decision, actions } =
    props;
  const scroll = useReceiptScroll(printed);
  const isOver = printed?.complete || run?.connection === 'lost';

  const investigate = () => {
    if (isStarting || busyWith) return;
    scroll.follow();
    actions.investigate();
  };

  return (
    <section
      ref={scroll.section}
      tabIndex={-1}
      aria-labelledby="receipt-title"
      className="px-4 pt-3 pb-8 [grid-area:receipt] split:ps-0 split:pe-6 split:pt-0"
    >
      <div className="split:sticky split:top-0">
        <ReceiptBar
          run={run}
          printed={printed}
          isStarting={isStarting}
          proposal={decision?.proposal ?? printed?.verdict?.proposal ?? null}
          onSkip={actions.skip}
        />
        <div className="printer-slot" />
        <div ref={scroll.pane} className="receipt-pane">
          <div className="paper-shadow">
            <div className="paper px-5 pt-5 pb-4">
              {run && printed ? (
                <PrintedPaper
                  ticket={ticket}
                  run={run}
                  printed={printed}
                  facts={facts}
                  decision={decision}
                  actions={actions}
                />
              ) : (
                <BlankReceipt
                  isStarting={isStarting}
                  busyWith={busyWith}
                  problem={startProblem}
                  onInvestigate={investigate}
                  onOpenTicket={actions.openTicket}
                  onRenew={actions.renew}
                />
              )}
            </div>
            <TornEdge />
          </div>
          {isOver && (
            <div className="px-2.5 py-2 text-sm">
              {startProblem && <ProblemNotice problem={startProblem} onRenew={actions.renew} />}
              {printed?.complete && suggestedId && (
                <Suggestion ticketId={suggestedId} onOpen={actions.openTicket} />
              )}
              {ticket.state !== 'fixed' && !busyWith && (
                <InvestigateAgain isStarting={isStarting} onPress={investigate} />
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Suggestion({ ticketId, onOpen }: { ticketId: string; onOpen: (ticketId: string) => void }) {
  const { t } = useLanguage();
  return (
    <>
      <p>{t.next(ticketId)}</p>
      <button type="button" className="link" onClick={() => onOpen(ticketId)}>
        {t.openNext(ticketId)}
      </button>
    </>
  );
}

function InvestigateAgain({ isStarting, onPress }: { isStarting: boolean; onPress: () => void }) {
  const { t } = useLanguage();
  return (
    <button type="button" className="link block" aria-disabled={isStarting} onClick={onPress}>
      {t.receipt.investigateAgain}
    </button>
  );
}
