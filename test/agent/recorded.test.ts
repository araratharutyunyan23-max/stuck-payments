import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { investigate } from '../../server/agent/loop.ts';
import { createRecordedModel } from '../../server/agent/models/recorded.ts';
import type { Recording } from '../../shared/types.ts';
import { type FakeShop, fakeShop, goodVerdict, readEverything, TOOL_RESULTS } from './fakes.ts';

const recording: Recording = {
  ticketId: 'T-1',
  lang: 'en',
  model: 'claude-opus-5-6',
  effort: 'medium',
  source: 'claude-cli',
  recordedAt: '2026-12-24T10:00:00.000Z',
  turns: [
    { ms: 3000, calls: readEverything.map(([tool, input = {}]) => ({ tool, input })) },
    { ms: 6000, calls: [{ tool: 'finish', input: { ...goodVerdict } }] },
  ],
};

let dir: string;
const save = (name: string, content: unknown) => writeFileSync(join(dir, name), JSON.stringify(content));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'stuck-payments-test-'));
  save('T-1.en.json', recording);
});
afterEach(() => rmSync(dir, { recursive: true }));

function play(options: { shop?: FakeShop; lang?: 'en' | 'ru'; pace?: boolean } = {}) {
  const { shop = fakeShop(), lang = 'en', pace = false } = options;
  const model = createRecordedModel({ dir });
  return investigate({ shop, model, ticketId: 'T-1', lang, runId: 'run-1', onEvent: () => {}, pace });
}

describe('a recording', () => {
  it('replays the decisions while the tools and the checks run for real', async () => {
    const shop = fakeShop();
    const { events, turns } = await play({ shop });
    expect(events[0]).toMatchObject({ source: 'recorded', model: 'claude-opus-5-6' });
    expect(events.at(-1)).toMatchObject({ type: 'verdict', proposal: { state: 'waiting' } });
    expect(shop.toolCalls).toHaveLength(readEverything.length);
    expect(turns).toEqual(recording.turns);
  });

  it('cannot fake a result: with other data the same decisions do not pass', async () => {
    const { gatewayPayment } = TOOL_RESULTS.ask_gateway;
    if (!gatewayPayment) throw new Error('The fake shop has to answer');
    const expired = { ...gatewayPayment, status: 'expired' as const, received: null, paidAt: null };
    const shop = fakeShop({
      runTool: async (_id, tool) =>
        tool === 'ask_gateway' ? { ...TOOL_RESULTS[tool], gatewayPayment: expired } : TOOL_RESULTS[tool],
    });
    const { events } = await play({ shop });
    expect(events).toContainEqual(expect.objectContaining({ check: 'policy', ok: false }));
    expect(events.at(-1)).toMatchObject({ type: 'failed', reason: 'checks_failed' });
  });

  it('takes a readable pause before each turn, much shorter than the real one', async () => {
    const startedAt = performance.now();
    await play({ pace: true });
    const ms = performance.now() - startedAt;
    expect(ms).toBeGreaterThan(1300);
    expect(ms).toBeLessThan(2900);
  });

  it('that does not exist ends the run', async () => {
    const { events } = await play({ lang: 'ru' });
    expect(events.at(-1)).toMatchObject({ type: 'failed', reason: 'model_error' });
    expect(createRecordedModel({ dir }).forTicket('T-1', 'ru')).toBeNull();
  });
});

describe('the folder with recordings', () => {
  it('is described by its newest recording, a ticket by its own', () => {
    save('T-2.ru.json', {
      ...recording,
      ticketId: 'T-2',
      lang: 'ru',
      model: 'other',
      recordedAt: '2026-12-25',
    });
    const model = createRecordedModel({ dir });
    expect(model).toMatchObject({ name: 'other', recordedAt: '2026-12-25' });
    expect(model.forTicket('T-1', 'en')).toMatchObject({ name: 'claude-opus-5-6' });
  });

  it('may be missing, but a file under a wrong name is an error', () => {
    expect(createRecordedModel({ dir: join(dir, 'nothing') })).toMatchObject({ recordedAt: null });
    save('T-3.en.json', recording);
    expect(() => createRecordedModel({ dir })).toThrow('T-3.en.json');
  });
});
