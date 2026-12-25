import { useEffect, useMemo, useRef, useState } from 'react';
import type { TicketDetails } from '../../shared/types.ts';
import { About } from './components/About.tsx';
import { Header } from './components/Header.tsx';
import { goToMessage, Message } from './components/Message.tsx';
import { Notice, problemText } from './components/Notice.tsx';
import { Receipt, type ReceiptActions } from './components/Receipt.tsx';
import { TicketList } from './components/TicketList.tsx';
import { type Mark, Timeline } from './components/Timeline.tsx';
import { evidenceId } from './components/Verdict.tsx';
import { useLanguage } from './i18n/language.tsx';
import { type DemoState, hasResults, ticketsOnPage } from './lib/demo.ts';
import { printReceipt } from './lib/run.ts';
import { mergeFacts } from './lib/timeline.ts';
import { type DemoActions, useDemo } from './useDemo.ts';
import { useReceiptScroll } from './useReceiptScroll.ts';

/** In this ticket the message itself tries to command the agent. Easy to miss in the list. */
const TICKET_WITH_ORDERS = 'T-112';

export function App() {
  const { say, t } = useLanguage();
  const [state, actions] = useDemo();
  const { meta, ticketId, loadProblem } = state;
  const ticket = ticketId === null ? undefined : state.details[ticketId];
  useStartAtTitle(ticket?.id);

  return (
    <div className="mx-auto max-w-[100rem]">
      <button
        type="button"
        className="button button-main sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-20"
        onClick={goToMessage}
      >
        {t.tickets.skip}
      </button>
      <Header
        repoUrl={meta?.repoUrl ?? null}
        asksBeforeReset={hasResults(state)}
        onStartOver={actions.startOver}
      />
      <main>
        {loadProblem && (
          <div className="mx-4 mb-10 max-w-xl split:mx-6">
            <Notice title={t.problem.loadTitle} action={t.problem.retry} onAction={actions.load}>
              {problemText(loadProblem, say, t.problem)}
            </Notice>
          </div>
        )}
        {!meta && !loadProblem && <p className="px-4 text-muted split:px-6">{t.loading}</p>}
        {meta && !loadProblem && (
          <>
            {/* As high as the window, so that nothing below it jumps when a ticket arrives. */}
            <div className="desk min-h-screen">
              <TicketList
                tickets={ticketsOnPage(state)}
                selectedId={ticketId}
                demoNow={meta.demoNow}
                onSelect={actions.select}
              />
              {ticket && <Case key={ticket.id} ticket={ticket} state={state} actions={actions} />}
            </div>
            <About meta={meta} />
          </>
        )}
      </main>
      {meta?.repoUrl && (
        <footer className="px-4 py-6 split:px-6">
          <a href={meta.repoUrl} className="link inline-flex items-center font-semibold">
            {t.about.code}
          </a>
        </footer>
      )}
    </div>
  );
}

/** The link to the next ticket stands far below its title. The first ticket was not opened by the visitor. */
function useStartAtTitle(ticketId: string | undefined): void {
  const shown = useRef<string>(undefined);
  useEffect(() => {
    if (!ticketId) return;
    const isAnother = shown.current !== undefined && shown.current !== ticketId;
    shown.current = ticketId;
    if (!isAnother) return;
    // After Back the browser restores the old scroll position first, so this waits for the next frame.
    const frame = requestAnimationFrame(goToMessage);
    return () => cancelAnimationFrame(frame);
  }, [ticketId]);
}

function Case({ ticket, state, actions }: { ticket: TicketDetails; state: DemoState; actions: DemoActions }) {
  const { lang } = useLanguage();
  const [marked, setMarked] = useState<Mark | null>(null);
  const run = state.runs[ticket.id] ?? null;
  const printed = useMemo(() => run && printReceipt(run), [run]);
  const facts = useMemo(() => mergeFacts(printed?.facts ?? [], ticket.known), [printed, ticket.known]);
  const scroll = useReceiptScroll(printed);

  const proposed = printed?.verdict?.proposal ?? null;
  const decision = proposed && (state.decisions[proposed.id] ?? null);
  const proposal = decision?.proposal ?? proposed;
  const orders = state.tickets.find(({ id, state }) => id === TICKET_WITH_ORDERS && state === 'new');

  const isStarting = state.startingId === ticket.id;
  const busyWith = state.activeId === ticket.id ? null : state.activeId;

  const receiptActions: ReceiptActions = {
    investigate: () => {
      if (isStarting || busyWith) return;
      scroll.follow();
      setMarked(null);
      void actions.investigate(ticket.id, lang);
    },
    skip: () => actions.skip(ticket.id),
    openTicket: actions.select,
    showFact: (fact) => setMarked((before) => ({ fact, press: (before?.press ?? 0) + 1 })),
    confirm: () => proposal && void actions.confirm(proposal),
    reject: () => proposal && void actions.reject(proposal),
    renew: () => void actions.startOver(),
  };

  return (
    <>
      <Message
        ticket={ticket}
        canStart={!run && !busyWith}
        isStarting={isStarting}
        onInvestigate={receiptActions.investigate}
      />
      <Receipt
        ticket={ticket}
        run={run}
        printed={printed}
        facts={facts}
        scroll={scroll}
        isStarting={isStarting}
        startProblem={state.startProblem}
        busyWith={busyWith}
        suggestedId={orders && orders.id !== ticket.id ? orders.id : null}
        proposal={proposal}
        decision={decision}
        actions={receiptActions}
      />
      <Timeline
        known={ticket.known}
        facts={facts}
        isLive={run !== null && !run.instant}
        isGatewayAsked={facts.some((fact) => fact.lane === 'gateway')}
        marked={marked}
        onBack={() => {
          setMarked(null);
          if (marked) document.getElementById(evidenceId(marked.fact.ref))?.focus();
        }}
      />
    </>
  );
}
