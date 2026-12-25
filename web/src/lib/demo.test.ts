import { describe, expect, it } from 'vitest';
import type { Meta, Proposal, TicketDetails, TicketState } from '../../../shared/types.ts';
import { Problem } from './api.ts';
import {
  type DemoAction,
  type DemoState,
  demoReducer,
  EMPTY_DEMO,
  hasResults,
  ticketsOnPage,
} from './demo.ts';
import { started, step, verdict } from './fixtures.ts';

const meta: Meta = {
  source: 'recorded',
  model: 'model',
  recordedAt: null,
  demoNow: '2026-12-23T15:10:00Z',
  evals: [],
  repoUrl: null,
  activeRun: null,
};

const ticket = (id: string, state: TicketState = 'new'): TicketDetails => ({
  id,
  customerName: 'Maria Keller',
  customerEmail: 'maria@example.com',
  lang: 'en',
  subject: 'Subject',
  preview: 'Message',
  createdAt: '2026-12-23T14:41:00Z',
  state,
  message: 'Message',
  known: [],
  run: null,
});

const proposal: Proposal = {
  id: 'fix_1',
  ticketId: 'T-101',
  runId: 'run_1',
  kind: 'mark_paid',
  paymentId: 'p_1',
  amount: { minor: 4900, currency: 'USD' },
  state: 'waiting',
  createdAt: '2026-12-23T15:11:00Z',
  decidedAt: null,
  result: null,
};

const play = (state: DemoState, ...actions: DemoAction[]) => actions.reduce(demoReducer, state);

const loaded = play(EMPTY_DEMO, { type: 'loaded', meta, tickets: [ticket('T-101'), ticket('T-102')] });
const start = (ticketId: string): DemoAction => ({
  type: 'runStarted',
  ticketId,
  runId: `run of ${ticketId}`,
  lang: 'en',
  instant: false,
});

describe('choosing a ticket', () => {
  it('opens the first ticket, or the one from the address if it exists', () => {
    const tickets = [ticket('T-101'), ticket('T-112')];
    const openedWith = (ticketId: string | null) =>
      play({ ...EMPTY_DEMO, ticketId }, { type: 'loaded', meta, tickets }).ticketId;
    expect(openedWith(null)).toBe('T-101');
    expect(openedWith('T-112')).toBe('T-112');
    expect(openedWith('<img>')).toBe('T-101');
  });

  it('ignores an address that is not a ticket', () => {
    expect(play(loaded, { type: 'selected', ticketId: 'how' })).toBe(loaded);
  });

  it('does not keep printing for a ticket that nobody looks at', () => {
    const state = play(loaded, start('T-101'), { type: 'selected', ticketId: 'T-102' });
    expect(state.runs['T-101']?.instant).toBe(true);
  });
});

describe('runs', () => {
  const receive = (ticketId: string, index: number, event: typeof started | typeof verdict): DemoAction => ({
    type: 'run',
    ticketId,
    action: { type: 'received', index, event },
  });

  it('knows which ticket the agent is working on until the last event', () => {
    const working = play(loaded, start('T-101'), receive('T-101', 0, started));
    expect(working.activeId).toBe('T-101');
    expect(play(working, receive('T-101', 1, verdict)).activeId).toBeNull();
  });

  it('does not wait for a run that is lost', () => {
    const connection = (value: 'lost' | 'reconnecting'): DemoAction => ({
      type: 'run',
      ticketId: 'T-101',
      action: { type: 'connection', connection: value },
    });
    const working = play(loaded, start('T-101'), connection('reconnecting'));
    expect(working.activeId).toBe('T-101');
    expect(play(working, connection('lost')).activeId).toBeNull();
  });

  it('keeps the old result when a new run cannot start', () => {
    const done = play(loaded, start('T-101'), receive('T-101', 0, started), receive('T-101', 1, verdict));
    const problem = new Problem('refused');
    const refused = play(done, { type: 'starting', ticketId: 'T-101' }, { type: 'startFailed', problem });
    expect(refused.startProblem).toBe(problem);
    expect(refused.runs['T-101']).toBe(done.runs['T-101']);
  });

  it('restores the last run of a ticket, but never over a run that is on the page', () => {
    const withRun = { ...ticket('T-101'), run: [started, step(1, 1), verdict] };
    expect(play(loaded, { type: 'ticketLoaded', ticket: withRun }).runs['T-101']?.events).toHaveLength(3);

    const running = play(loaded, start('T-101'));
    const refreshed = play(running, { type: 'ticketLoaded', ticket: withRun });
    expect(refreshed.runs['T-101']).toBe(running.runs['T-101']);
  });
});

describe('the state of a ticket in the list', () => {
  const events = [started, step(1, 1), verdict];
  const received = events.map(
    (event, index): DemoAction => ({
      type: 'run',
      ticketId: 'T-101',
      action: { type: 'received', index, event },
    }),
  );
  const investigated: DemoAction = {
    type: 'ticketsRefreshed',
    tickets: [ticket('T-101', 'investigated'), ticket('T-102', 'fixed')],
  };
  const states = (state: DemoState) => ticketsOnPage(state).map((shown) => shown.state);

  it('changes only when the receipt is printed to the end', () => {
    const printing = play(loaded, start('T-101'), ...received, investigated);
    expect(states(printing)).toEqual(['new', 'fixed']);
    const skip: DemoAction = { type: 'run', ticketId: 'T-101', action: { type: 'skipped' } };
    expect(states(play(printing, skip))).toEqual(['investigated', 'fixed']);
  });
});

describe('decisions', () => {
  it('shows the stamp only for a decision made just now', () => {
    const pending = play(loaded, { type: 'deciding', proposal, pending: 'confirm' });
    expect(pending.decisions.fix_1).toMatchObject({ pending: 'confirm', fresh: false });
    const applied = play(pending, { type: 'decided', proposal: { ...proposal, state: 'applied' } });
    expect(applied.decisions.fix_1).toMatchObject({
      pending: null,
      fresh: true,
      proposal: { state: 'applied' },
    });
  });

  it('lets the person try again after an error', () => {
    const problem = new Problem('network');
    const state = play(
      loaded,
      { type: 'deciding', proposal, pending: 'confirm' },
      { type: 'decisionFailed', proposal, problem },
    );
    expect(state.decisions.fix_1).toMatchObject({ pending: null, problem, proposal: { state: 'waiting' } });
  });
});

describe('starting over', () => {
  it('asks only if there is something to lose', () => {
    expect(hasResults(loaded)).toBe(false);
    expect(hasResults(play(loaded, start('T-101')))).toBe(true);
    const fixed = { type: 'ticketsRefreshed', tickets: [ticket('T-101', 'fixed')] } as const;
    expect(hasResults(play(loaded, fixed))).toBe(true);
  });

  it('forgets everything except the open ticket', () => {
    const state = play(loaded, { type: 'selected', ticketId: 'T-102' }, start('T-102'), { type: 'reset' });
    expect(state).toEqual({ ...EMPTY_DEMO, meta, ticketId: 'T-102' });
  });
});
