import type { Lang, Meta, Proposal, TicketDetails, TicketSummary } from '../../../shared/types.ts';
import type { Problem } from './api.ts';
import {
  isFinished,
  newRun,
  printReceipt,
  type Run,
  type RunAction,
  restoredRun,
  runReducer,
} from './run.ts';

/** What a person has done with a proposal in this tab. */
export interface Decision {
  proposal: Proposal;
  pending: 'confirm' | 'reject' | null;
  problem: Problem | null;
  /** The person has pressed the button just now, so the stamp may fall. */
  fresh: boolean;
}

export interface DemoState {
  meta: Meta | null;
  tickets: readonly TicketSummary[];
  loadProblem: Problem | null;
  ticketId: string | null;
  details: Readonly<Record<string, TicketDetails>>;
  runs: Readonly<Record<string, Run>>;
  /** The request to start a run has been sent and is not answered yet. */
  startingId: string | null;
  startProblem: Problem | null;
  /** The ticket the agent is working on. The server allows one at a time. */
  activeId: string | null;
  decisions: Readonly<Record<string, Decision>>;
}

export type DemoAction =
  | { type: 'loaded'; meta: Meta; tickets: readonly TicketSummary[] }
  | { type: 'loadFailed'; problem: Problem }
  | { type: 'ticketsRefreshed'; tickets: readonly TicketSummary[] }
  | { type: 'selected'; ticketId: string }
  | { type: 'ticketLoaded'; ticket: TicketDetails }
  | { type: 'starting'; ticketId: string }
  | { type: 'startFailed'; problem: Problem }
  | { type: 'runStarted'; ticketId: string; runId: string; lang: Lang; instant: boolean }
  | { type: 'run'; ticketId: string; action: RunAction }
  | { type: 'deciding'; proposal: Proposal; pending: 'confirm' | 'reject' }
  | { type: 'decided'; proposal: Proposal }
  | { type: 'decisionFailed'; proposal: Proposal; problem: Problem }
  | { type: 'reset' };

export const EMPTY_DEMO: DemoState = {
  meta: null,
  tickets: [],
  loadProblem: null,
  ticketId: null,
  details: {},
  runs: {},
  startingId: null,
  startProblem: null,
  activeId: null,
  decisions: {},
};

export function demoReducer(state: DemoState, action: DemoAction): DemoState {
  switch (action.type) {
    case 'loaded':
      return {
        ...state,
        meta: action.meta,
        tickets: action.tickets,
        loadProblem: null,
        ticketId: knownTicket(state.ticketId, action.tickets),
      };
    case 'loadFailed':
      return { ...state, loadProblem: action.problem };
    case 'ticketsRefreshed':
      return { ...state, tickets: action.tickets };
    case 'selected':
      return selectTicket(state, action.ticketId);
    case 'ticketLoaded':
      return addTicket(state, action.ticket);
    case 'starting':
      return { ...state, startingId: action.ticketId, startProblem: null };
    case 'startFailed':
      return { ...state, startingId: null, startProblem: action.problem };
    case 'runStarted':
      return {
        ...state,
        startingId: null,
        startProblem: null,
        activeId: action.ticketId,
        runs: { ...state.runs, [action.ticketId]: newRun(action.runId, action.lang, action.instant) },
      };
    case 'run':
      return updateRun(state, action.ticketId, action.action);
    case 'deciding':
      return decide(state, {
        proposal: action.proposal,
        pending: action.pending,
        problem: null,
        fresh: false,
      });
    case 'decided':
      return decide(state, { proposal: action.proposal, pending: null, problem: null, fresh: true });
    case 'decisionFailed':
      return decide(state, {
        proposal: action.proposal,
        pending: null,
        problem: action.problem,
        fresh: false,
      });
    case 'reset':
      return { ...EMPTY_DEMO, meta: state.meta, ticketId: state.ticketId };
  }
}

/** The id may come from the address of the page, where anything can be written. */
function knownTicket(ticketId: string | null, tickets: readonly TicketSummary[]): string | null {
  return (tickets.find((ticket) => ticket.id === ticketId) ?? tickets[0])?.id ?? null;
}

/** Nobody looks at the ticket that was open before, so its receipt does not have to be printed slowly. */
function selectTicket(state: DemoState, ticketId: string): DemoState {
  if (ticketId === state.ticketId) return state;
  const left = state.ticketId === null ? state : updateRun(state, state.ticketId, { type: 'skipped' });
  return { ...left, ticketId, startProblem: null };
}

function addTicket(state: DemoState, ticket: TicketDetails): DemoState {
  const details = { ...state.details, [ticket.id]: ticket };
  const run = state.runs[ticket.id] ?? restoredRun(ticket.run ?? []);
  return { ...state, details, runs: run ? { ...state.runs, [ticket.id]: run } : state.runs };
}

function updateRun(state: DemoState, ticketId: string, action: RunAction): DemoState {
  const before = state.runs[ticketId];
  if (!before) return state;
  const run = runReducer(before, action);
  return {
    ...state,
    activeId: activeAfter(state, ticketId, run, action),
    runs: { ...state.runs, [ticketId]: run },
  };
}

/** A lost run must not keep the visitor from the other tickets. If it comes back, it is active again. */
function activeAfter(state: DemoState, ticketId: string, run: Run, action: RunAction): string | null {
  if (isFinished(run) || run.connection === 'lost')
    return state.activeId === ticketId ? null : state.activeId;
  return action.type === 'connection' ? ticketId : state.activeId;
}

function decide(state: DemoState, decision: Decision): DemoState {
  return { ...state, decisions: { ...state.decisions, [decision.proposal.id]: decision } };
}

/** The server is done long before the paper is, and the list must not know the end earlier than the receipt. */
export function ticketsOnPage(state: DemoState): TicketSummary[] {
  return state.tickets.map((ticket) => {
    const run = state.runs[ticket.id];
    const isPrinting = run && run.connection !== 'lost' && !printReceipt(run).complete;
    return isPrinting ? { ...ticket, state: 'new' } : ticket;
  });
}

export function hasResults(state: DemoState): boolean {
  return Object.keys(state.runs).length > 0 || state.tickets.some((ticket) => ticket.state !== 'new');
}
