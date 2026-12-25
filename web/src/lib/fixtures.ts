import type {
  CheckEvent,
  FactKind,
  RunFailedEvent,
  RunStartedEvent,
  StepEvent,
  TimelineEntry,
  VerdictEvent,
} from '../../../shared/types.ts';

// Short events and facts for the tests of this folder.

const same = (text: string) => ({ en: text, ru: text });

export function fact(ref: string, time: string, changes: Partial<TimelineEntry> = {}): TimelineEntry {
  const at = time.includes('T') ? time : `2026-12-23T${time}Z`;
  return {
    ref,
    at,
    lane: 'shop',
    kind: 'payment',
    title: same(ref),
    tone: 'neutral',
    paymentId: 'p_1',
    ...changes,
  };
}

export const delivery = (ref: string, time: string, httpStatus: number | null) =>
  fact(ref, time, {
    lane: 'gateway',
    kind: 'delivery_attempt',
    httpStatus,
    tone: httpStatus === 200 ? 'good' : 'bad',
  });

export const record = (ref: string, time: string, kind: FactKind) => fact(ref, time, { kind });

export const started: RunStartedEvent = {
  type: 'started',
  runId: 'run_1',
  ticketId: 'T-101',
  lang: 'ru',
  source: 'recorded',
  model: 'model',
  recordedAt: null,
};

export function step(n: number, lineCount: number, facts: TimelineEntry[] = []): StepEvent {
  const lines = Array.from({ length: lineCount }, (_, index) => ({
    label: same(`line ${index + 1}`),
    value: same('value'),
    tone: 'neutral' as const,
  }));
  return {
    type: 'step',
    n,
    tool: 'ask_gateway',
    input: {},
    ok: true,
    ms: 1,
    summary: same('done'),
    lines,
    facts,
  };
}

export const check = (name: CheckEvent['check'], ok = true): CheckEvent => ({
  type: 'check',
  check: name,
  ok,
  detail: same(name),
});

export const verdict: VerdictEvent = {
  type: 'verdict',
  verdict: {
    paymentId: 'p_1',
    cause: 'webhook_lost',
    side: 'our_system',
    whatHappened: 'It was lost.',
    evidence: [],
    fix: { kind: 'none', paymentId: null, reason: '' },
    reply: 'Hello',
    alsoAffected: [],
    warning: null,
  },
  proposal: null,
};

export const failed: RunFailedEvent = { type: 'failed', reason: 'timeout', message: same('Too long') };
