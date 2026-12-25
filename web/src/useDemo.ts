import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import type { ActiveRun, Lang, Proposal } from '../../shared/types.ts';
import { api, followRun, toProblem } from './lib/api.ts';
import { wantsLessMotion } from './lib/browser.ts';
import { type DemoState, demoReducer, EMPTY_DEMO } from './lib/demo.ts';
import { isLastEvent, printDelay, printReceipt } from './lib/run.ts';

export interface DemoActions {
  load(): Promise<void>;
  select(ticketId: string): void;
  investigate(ticketId: string, lang: Lang): Promise<void>;
  skip(ticketId: string): void;
  confirm(proposal: Proposal): Promise<void>;
  reject(proposal: Proposal): Promise<void>;
  startOver(): Promise<void>;
}

/** The data of the page and everything a visitor can do with it. */
export function useDemo(): [DemoState, DemoActions] {
  const [state, dispatch] = useReducer(demoReducer, EMPTY_DEMO, (empty) => ({
    ...empty,
    ticketId: location.hash.slice(1) || null,
  }));
  const stopFollowing = useRef(() => {});

  /** The page already shows the result itself, so a failed refresh is not worth a message. */
  const refresh = useCallback(async (ticketId: string) => {
    const [tickets, ticket] = await Promise.allSettled([api.tickets(), api.ticket(ticketId)]);
    if (tickets.status === 'fulfilled') dispatch({ type: 'ticketsRefreshed', tickets: tickets.value });
    if (ticket.status === 'fulfilled') dispatch({ type: 'ticketLoaded', ticket: ticket.value });
  }, []);

  const follow = useCallback(
    ({ ticketId, runId }: ActiveRun) => {
      stopFollowing.current();
      stopFollowing.current = followRun(runId, {
        onEvent(index, event) {
          dispatch({ type: 'run', ticketId, action: { type: 'received', index, event } });
          if (isLastEvent(event)) void refresh(ticketId);
        },
        onReconnecting() {
          dispatch({ type: 'run', ticketId, action: { type: 'connection', connection: 'reconnecting' } });
        },
        onLost() {
          dispatch({ type: 'run', ticketId, action: { type: 'connection', connection: 'lost' } });
        },
      });
    },
    [refresh],
  );

  /** A page that was reloaded in the middle of a run goes on watching it. */
  const loadDemo = useCallback(async () => {
    const [meta, tickets] = await Promise.all([api.meta(), api.tickets()]);
    dispatch({ type: 'loaded', meta, tickets });
    if (!meta.activeRun) return;
    dispatch({ type: 'runStarted', ...meta.activeRun, instant: true });
    follow(meta.activeRun);
  }, [follow]);

  const actions = useMemo<DemoActions>(() => {
    const decide = async (proposal: Proposal, pending: 'confirm' | 'reject') => {
      dispatch({ type: 'deciding', proposal, pending });
      try {
        dispatch({ type: 'decided', proposal: await api[pending](proposal.id) });
      } catch (error) {
        dispatch({ type: 'decisionFailed', proposal, problem: toProblem(error) });
        return;
      }
      await refresh(proposal.ticketId);
    };

    const load = async () => {
      try {
        await loadDemo();
      } catch (error) {
        dispatch({ type: 'loadFailed', problem: toProblem(error) });
      }
    };

    return {
      load,
      select(ticketId) {
        dispatch({ type: 'selected', ticketId });
      },
      async investigate(ticketId, lang) {
        dispatch({ type: 'starting', ticketId });
        try {
          const run = { ticketId, lang, runId: (await api.startRun(ticketId, lang)).runId };
          dispatch({ type: 'runStarted', ...run, instant: wantsLessMotion() });
          follow(run);
        } catch (error) {
          dispatch({ type: 'startFailed', problem: toProblem(error) });
        }
      },
      skip(ticketId) {
        dispatch({ type: 'run', ticketId, action: { type: 'skipped' } });
      },
      confirm: (proposal) => decide(proposal, 'confirm'),
      reject: (proposal) => decide(proposal, 'reject'),
      async startOver() {
        stopFollowing.current();
        try {
          await api.reset();
          dispatch({ type: 'reset' });
          await loadDemo();
        } catch (error) {
          dispatch({ type: 'loadFailed', problem: toProblem(error) });
        }
      },
    };
  }, [follow, loadDemo, refresh]);

  useEffect(() => {
    void actions.load();
    return () => stopFollowing.current();
  }, [actions]);

  const { ticketId, tickets, loadProblem } = state;
  /** Every opened ticket is a step in the history of the browser, so Back returns to the one before. */
  useEffect(() => {
    const address = location.hash.slice(1);
    if (ticketId === null || ticketId === address) return;
    const leavesTicket = tickets.some(({ id }) => id === address);
    history[leavesTicket ? 'pushState' : 'replaceState'](null, '', `#${ticketId}`);
  }, [ticketId, tickets]);
  useEffect(() => {
    const readAddress = () => dispatch({ type: 'selected', ticketId: location.hash.slice(1) });
    addEventListener('popstate', readAddress);
    return () => removeEventListener('popstate', readAddress);
  }, []);

  const needsTicket = tickets.length > 0 && !loadProblem && ticketId !== null && !state.details[ticketId];
  useEffect(() => {
    if (!needsTicket || !ticketId) return;
    api.ticket(ticketId).then(
      (ticket) => dispatch({ type: 'ticketLoaded', ticket }),
      (error) => dispatch({ type: 'loadFailed', problem: toProblem(error) }),
    );
  }, [needsTicket, ticketId]);

  const run = ticketId === null ? undefined : state.runs[ticketId];
  useEffect(() => {
    if (!run || !ticketId || printReceipt(run).queued === 0) return;
    const timer = setTimeout(
      () => dispatch({ type: 'run', ticketId, action: { type: 'printed' } }),
      printDelay(run),
    );
    return () => clearTimeout(timer);
  }, [run, ticketId]);

  return [state, actions];
}
