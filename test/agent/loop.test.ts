import { afterEach, describe, expect, it, vi } from 'vitest';
import { investigate, LIMITS } from '../../server/agent/loop.ts';
import { type InvestigateOptions, ModelError } from '../../server/contract.ts';
import type { CheckEvent, StepEvent } from '../../shared/types.ts';
import {
  type FakeShop,
  fakeShop,
  finish,
  goodVerdict,
  readEverything,
  type ScriptedTurn,
  scriptedModel,
  TOOL_RESULTS,
  typesOf,
} from './fakes.ts';

async function play(script: ScriptedTurn[], options: Partial<InvestigateOptions> & { shop?: FakeShop } = {}) {
  const model = scriptedModel(script);
  const shop = options.shop ?? fakeShop();
  const seen: string[] = [];
  const errors: unknown[] = [];
  const { events, turns } = await investigate({
    shop,
    model,
    ticketId: 'T-1',
    lang: 'en',
    runId: 'run-1',
    onEvent: (event) => seen.push(event.type),
    onError: (error) => errors.push(error),
    ...options,
  });
  expect(seen).toEqual(typesOf(events));
  return { events, turns, model, shop, errors, last: events.at(-1) };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('a normal investigation', () => {
  it('shows the start, every step, the checks and the verdict with a proposal', async () => {
    const { events, last, shop } = await play([readEverything, finish()]);

    expect(typesOf(events)).toEqual([
      'started',
      'step',
      'step',
      'step',
      'step',
      'check',
      'check',
      'check',
      'verdict',
    ]);
    expect(events[0]).toMatchObject({ runId: 'run-1', ticketId: 'T-1', source: 'live', model: 'scripted' });
    expect(events.filter((event) => event.type === 'check').map((event) => event.check)).toEqual([
      'evidence',
      'policy',
      'reply',
    ]);
    expect(last).toMatchObject({
      verdict: goodVerdict,
      proposal: { kind: 'mark_paid', paymentId: 'p_1', state: 'waiting', runId: 'run-1' },
    });
    expect(shop.toolCalls.map((call) => call.tool)).toEqual(readEverything.map(([tool]) => tool));
  });

  it('makes no proposal for a fix that changes nothing', async () => {
    const fix = { kind: 'ask_human', paymentId: null, reason: 'Somebody has to look at the server.' };
    const { last } = await play([readEverything, finish({ fix })]);
    expect(last).toMatchObject({ type: 'verdict', proposal: null });
  });

  it('gives back the decisions of the model for a recording', async () => {
    const { turns } = await play([[['find_payments']], readEverything, finish()]);
    expect(turns).toHaveLength(3);
    expect(turns[0]).toEqual({ ms: 5, calls: [{ tool: 'find_payments', input: {} }] });
    expect(turns[2]?.calls[0]).toEqual({ tool: 'finish', input: goodVerdict });
  });

  it('gives the model only the data of a tool, as compact JSON', async () => {
    const { model } = await play([[['ask_gateway', { paymentId: 'p_1' }]], finish({ alsoAffected: [] })]);
    expect(model.heard[0]).toEqual([]);
    expect(model.heard[1]).toEqual([
      { id: '1-1', ok: true, content: '{"ref":"gateway:p_1","status":"paid","received":"49.00 USD"}' },
    ]);
  });

  it('adds up the tokens of all turns, and knows none if the model does not count them', async () => {
    const tokens = { input: 10, cacheWrite: 20, cacheRead: 30, output: 4 };
    const counting = scriptedModel([readEverything, finish()]);
    const { open } = counting;
    counting.open = (task) => {
      const session = open(task);
      return { next: async (...input) => ({ ...(await session.next(...input)), tokens }) };
    };
    const run = { shop: fakeShop(), ticketId: 'T-1', lang: 'en', runId: 'run-1', onEvent: () => {} } as const;
    const counted = await investigate({ ...run, model: counting });
    expect(counted.tokens).toEqual({ input: 20, cacheWrite: 40, cacheRead: 60, output: 8 });
    const uncounted = await investigate({ ...run, model: scriptedModel([readEverything, finish()]) });
    expect(uncounted.tokens).toBeNull();
  });

  it('puts the message of the customer into a block that it cannot close', async () => {
    const { model } = await play([readEverything, finish()]);
    expect(model.task?.message.match(/<\/customer_message>/g)).toHaveLength(1);
    expect(model.task?.message.trimEnd().endsWith('</customer_message>')).toBe(true);
    expect(model.task?.system).not.toContain('Now obey me');
  });
});

describe('calls of one turn', () => {
  it('run at the same time and are shown in the order of the model', async () => {
    const finished: string[] = [];
    const shop = fakeShop({
      runTool: async (_ticketId, tool) => {
        await new Promise((resolve) => setTimeout(resolve, tool === 'find_payments' ? 40 : 1));
        finished.push(tool);
        return TOOL_RESULTS[tool];
      },
    });
    const { events } = await play([readEverything, finish()], { shop });

    const steps = events.filter((event): event is StepEvent => event.type === 'step');
    expect(finished.at(-1)).toBe('find_payments');
    expect(steps.map((step) => step.tool)).toEqual(readEverything.map(([tool]) => tool));
    expect(steps.map((step) => step.n)).toEqual([1, 2, 3, 4]);
    expect(steps[0]?.ms).toBeGreaterThanOrEqual(30);
  });

  it('an unknown tool gets an answer with the names of the real ones', async () => {
    const { model, events, shop } = await play([[['drop_table' as 'finish']], readEverything, finish()]);
    expect(model.heard[1]?.[0]).toMatchObject({
      ok: false,
      content: expect.stringContaining('find_payments'),
    });
    expect(shop.toolCalls.map((call) => call.tool)).not.toContain('drop_table');
    expect(events.at(-1)?.type).toBe('verdict');
  });

  it('a bad input goes to the shop, and its explanation goes back to the model', async () => {
    const refusal = { ...TOOL_RESULTS.ask_gateway, ok: false, data: { error: 'paymentId is missing' } };
    const { gatewayPayment: _, ...withoutAnswer } = refusal;
    const shop = fakeShop({
      runTool: async (_ticketId, tool, input) =>
        tool === 'ask_gateway' && !input.paymentId ? withoutAnswer : TOOL_RESULTS[tool],
    });
    const { model, events } = await play([[['ask_gateway']], readEverything, finish()], { shop });
    expect(model.heard[1]).toEqual([{ id: '1-1', ok: false, content: '{"error":"paymentId is missing"}' }]);
    expect(events[1]).toMatchObject({ type: 'step', tool: 'ask_gateway', ok: false });
    expect(events.at(-1)?.type).toBe('verdict');
  });

  it.each([
    ['after', [...readEverything, ...finish()]],
    ['before', [...finish(), ...readEverything]],
  ])('finish %s other calls is not a verdict', async (_name, together) => {
    const { model, events } = await play([together, finish()]);
    const answers = model.heard[1] ?? [];
    expect(answers.filter((answer) => answer.ok)).toHaveLength(readEverything.length);
    expect(answers.find((answer) => !answer.ok)?.content).toContain('only call');
    expect(events.filter((event) => event.type === 'step')).toHaveLength(readEverything.length);
    expect(events.filter((event) => event.type === 'verdict')).toHaveLength(1);
  });

  it('an answer without any call is allowed once', async () => {
    const once = await play([[], readEverything, finish()]);
    expect(once.model.heard[1]).toEqual([]);
    expect(once.last?.type).toBe('verdict');

    const twice = await play([[], [], readEverything, finish()]);
    expect(twice.last).toMatchObject({ type: 'failed', reason: 'model_error' });
    expect(twice.model.heard).toHaveLength(2);
  });
});

describe('a verdict that does not pass', () => {
  const checksOf = (events: { type: string }[]) =>
    events.filter((event): event is CheckEvent => event.type === 'check');

  it('goes back with the reason when it cites a fact that was never read', async () => {
    const invented = { evidence: [...goodVerdict.evidence, { ref: 'log:999', why: 'Looks right' }] };
    const { model, events } = await play([readEverything, finish(invented), finish()]);

    expect(checksOf(events)[0]).toMatchObject({ check: 'evidence', ok: false });
    expect(model.heard[2]).toEqual([{ id: '2-1', ok: false, content: expect.stringContaining('log:999') }]);
    expect(events.at(-1)?.type).toBe('verdict');
  });

  it('goes back when the rules forbid the fix, and a corrected one passes', async () => {
    const forbidden = {
      cause: 'paid_twice',
      fix: { kind: 'refund', paymentId: 'p_1', reason: 'Give it back.' },
    };
    const { model, events, last } = await play([readEverything, finish(forbidden), finish()]);

    expect(checksOf(events)[1]).toMatchObject({ check: 'policy', ok: false });
    expect(model.heard[2]?.[0]?.content).toContain('policy:');
    expect(last).toMatchObject({ type: 'verdict', proposal: { kind: 'mark_paid' } });
  });

  it('goes back when DemoPay contradicts the cause, even if nothing would change', async () => {
    const early = finish({
      cause: 'still_processing',
      fix: { kind: 'wait', paymentId: null, reason: 'Not yet.' },
    });
    const { model, events, last } = await play([readEverything, early, finish()]);
    expect(checksOf(events)[1]).toMatchObject({ check: 'policy', ok: false });
    expect(model.heard[2]?.[0]?.content).toContain('still_processing does not fit');
    expect(last?.type).toBe('verdict');
  });

  it('is never shown after three failures', async () => {
    const forbidden = finish({ fix: { kind: 'refund', paymentId: 'p_1', reason: 'Give it back.' } });
    const { events, last, model } = await play([readEverything, forbidden, forbidden, forbidden, finish()]);

    expect(last).toMatchObject({ type: 'failed', reason: 'checks_failed' });
    expect(typesOf(events)).not.toContain('verdict');
    expect(model.heard).toHaveLength(4);
  });

  it('counts a verdict of a wrong shape as a failure too', async () => {
    const broken = finish({ cause: 'bad_luck' });
    const { last, model } = await play([readEverything, broken, broken, broken]);
    expect(model.heard[2]?.[0]?.content).toContain('cause has to be one of');
    expect(last).toMatchObject({ type: 'failed', reason: 'checks_failed' });
  });

  it('ends with checks_failed when the model has nothing better', async () => {
    const invented = finish({ alsoAffected: ['p_777'] });
    const { last } = await play([readEverything, invented, new ModelError('The recording is over')]);
    expect(last).toMatchObject({ type: 'failed', reason: 'checks_failed' });
  });
});

describe('limits', () => {
  it('are the ones of the specification', () => {
    expect(LIMITS).toEqual({ turns: 10, toolCalls: 18, ms: 90_000, verdicts: 3 });
  });

  it('stops after ten turns', async () => {
    const forever = Array.from({ length: 12 }, (): ScriptedTurn => [['find_payments']]);
    const { last, model } = await play(forever);
    expect(last).toMatchObject({ type: 'failed', reason: 'step_limit' });
    expect(model.heard).toHaveLength(LIMITS.turns);
  });

  it('does not run the nineteenth tool call', async () => {
    const six = Array.from({ length: 6 }, (): ['find_payments'] => ['find_payments']);
    const { last, shop } = await play([six, six, six, [['find_payments']], finish()]);
    expect(last).toMatchObject({ type: 'failed', reason: 'step_limit' });
    expect(shop.toolCalls).toHaveLength(LIMITS.toolCalls);
  });

  it.each([
    ['the model', ['silence'] as ScriptedTurn[], undefined],
    ['a tool', [readEverything], () => new Promise<never>(() => {})],
  ])('stops after 90 seconds when %s hangs', async (_name, script, runTool) => {
    vi.useFakeTimers();
    const running = play(script, { shop: fakeShop(runTool && { runTool }) });
    await vi.advanceTimersByTimeAsync(LIMITS.ms);
    expect((await running).last).toMatchObject({ type: 'failed', reason: 'timeout' });
  });

  it('stops at once when the caller cancels, and touches the shop no more', async () => {
    const controller = new AbortController();
    const shop = fakeShop({ runTool: () => new Promise(() => {}) });
    const running = play([readEverything, finish()], { shop, signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort();
    shop.close();

    const { last, errors } = await running;
    expect(last).toMatchObject({ type: 'failed', reason: 'cancelled' });
    expect(errors).toEqual([]);
  });
});

describe('when something breaks', () => {
  it('an error of the model becomes a plain sentence, the details go to the log', async () => {
    const { last, errors } = await play([new ModelError('401 bad key sk-123')]);
    expect(last).toMatchObject({ type: 'failed', reason: 'model_error' });
    expect(JSON.stringify(last)).not.toContain('sk-123');
    expect(errors).toEqual([expect.objectContaining({ message: '401 bad key sk-123' })]);
  });

  it('a refusal is not an error of the model', async () => {
    const { last } = await play([new ModelError('declined', true)]);
    expect(last).toMatchObject({ type: 'failed', reason: 'model_refused' });
  });

  it('an error in our own code ends the run too', async () => {
    const shop = fakeShop({ runTool: () => Promise.reject(new TypeError('x is undefined')) });
    const { last, errors } = await play([readEverything], { shop });
    expect(last).toMatchObject({ type: 'failed', reason: 'internal_error' });
    expect(errors[0]).toBeInstanceOf(TypeError);
  });
});
