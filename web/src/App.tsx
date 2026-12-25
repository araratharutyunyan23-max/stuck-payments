import { useMemo, useState } from 'react';
import type { TicketDetails } from '../../shared/types.ts';
import { About } from './components/About.tsx';
import { Header } from './components/Header.tsx';
import { Message } from './components/Message.tsx';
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

/** In this ticket the message itself tries to command the agent. Easy to miss in the list. */
const TICKET_WITH_ORDERS = 'T-112';

export function App() {
  const { say, t } = useLanguage();
  const [state, actions] = useDemo();
  const { meta, ticketId, loadProblem } = state;
  const ticket = ticketId === null ? undefined : state.details[ticketId];

  return (
    <div className="mx-auto max-w-[100rem]">
      <Header asksBeforeReset={hasResults(state)} onStartOver={actions.startOver} />
      <main>
        {loadProblem && (
          <div className="mx-4 mb-10 max-w-xl split:mx-6">
            <Notice title={t.problem.loadTitle} action={t.problem.retry} onAction={actions.load}>
              {problemText(loadProblem, say, t.problem)}
            </Notice>
          </div>
        )}
        {meta && !loadProblem && (
          <>
            <div className="desk min-h-[60vh]">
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

function Case({ ticket, state, actions }: { ticket: TicketDetails; state: DemoState; actions: DemoActions }) {
  const { lang } = useLanguage();
  const [marked, setMarked] = useState<Mark | null>(null);
  const run = state.runs[ticket.id] ?? null;
  const printed = useMemo(() => run && printReceipt(run), [run]);
  const facts = useMemo(() => mergeFacts(printed?.facts ?? [], ticket.known), [printed, ticket.known]);

  const proposal = printed?.verdict?.proposal ?? null;
  const decision = proposal ? (state.decisions[proposal.id] ?? null) : null;
  const orders = state.tickets.find(({ id, state }) => id === TICKET_WITH_ORDERS && state === 'new');

  const receiptActions: ReceiptActions = {
    investigate: () => {
      setMarked(null);
      void actions.investigate(ticket.id, lang);
    },
    reconnect: () => run && actions.reconnect({ ticketId: ticket.id, runId: run.id, lang: run.lang }),
    skip: () => actions.skip(ticket.id),
    openTicket: actions.select,
    showFact: (fact) => setMarked((before) => ({ fact, press: (before?.press ?? 0) + 1 })),
    confirm: () => proposal && void actions.confirm(proposal),
    reject: () => proposal && void actions.reject(proposal),
    renew: () => void actions.startOver(),
  };

  return (
    <>
      <Message ticket={ticket} />
      <Receipt
        ticket={ticket}
        run={run}
        printed={printed}
        facts={facts}
        isStarting={state.startingId === ticket.id}
        startProblem={state.startProblem}
        busyWith={state.activeId === ticket.id ? null : state.activeId}
        suggestedId={orders && orders.id !== ticket.id ? orders.id : null}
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
