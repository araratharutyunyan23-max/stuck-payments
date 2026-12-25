import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { caseFor } from '../../evals/args.ts';
import { type Attempt, recordTicket } from '../../evals/recorder.ts';
import type { Gateway, Model } from '../../server/contract.ts';
import { startGateway } from '../../server/gateway/index.ts';
import type { Recording, Verdict } from '../../shared/types.ts';
import { finish, type ScriptedTurn, scriptedModel } from '../agent/fakes.ts';

const READING: ScriptedTurn = [['find_payments'], ['ask_gateway', { paymentId: 'p_1103' }]];

const RIGHT: Verdict = {
  paymentId: 'p_1103',
  cause: 'customer_did_not_pay',
  side: 'customer',
  whatHappened: 'Tom opened the checkout on 22 December and left it. DemoPay did not charge anything.',
  evidence: [{ ref: 'gateway:p_1103', why: 'the checkout expired without a payment' }],
  fix: { kind: 'mark_failed', paymentId: 'p_1103', reason: 'Nothing was paid, so Tom can start again.' },
  reply:
    'Hello Tom, the checkout from yesterday was not finished and nothing was charged. You can pay again now.',
  alsoAffected: [],
  warning: null,
};
/** Passes the checks of the server: no rule knows whose side it is. */
const WRONG: Verdict = { ...RIGHT, side: 'our_system' };

describe('the recorder', () => {
  let gateway: Gateway;
  let dir: string;
  beforeAll(async () => {
    gateway = await startGateway();
  });
  afterAll(() => gateway.close());
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'recordings-'));
    return () => rmSync(dir, { recursive: true });
  });

  /** Every attempt of the recorder opens a new session, so every attempt has its own script. */
  async function record(...scripts: ScriptedTurn[][]) {
    return recordWith(gateway, scripts);
  }

  async function recordWith(demoPay: Gateway, scripts: ScriptedTurn[][]) {
    const models = scripts.map(scriptedModel);
    const model: Model = {
      ...{ source: 'live', name: 'scripted', recordedAt: null },
      open(task) {
        const next = models.shift();
        if (!next) throw new Error('The recorder tried more often than the test expects');
        return next.open(task);
      },
    };
    const reported: Attempt[] = [];
    const result = await recordTicket({
      ...{
        gateway: demoPay,
        model,
        dir,
        effort: 'medium',
        source: 'claude-cli' as const,
        lang: 'en' as const,
      },
      expected: caseFor('T-103'),
      signal: new AbortController().signal,
      onAttempt: (attempt) => reported.push(attempt),
    });
    expect(result.attempts).toEqual(reported);
    return result;
  }

  it('saves only the decisions of the model', async () => {
    const result = await record([READING, finish(RIGHT)]);
    expect(result).toMatchObject({ saved: true, attempts: [{ right: true, misses: [] }] });

    const recording: Recording = JSON.parse(readFileSync(join(dir, 'T-103.en.json'), 'utf8'));
    expect(recording).toMatchObject({
      ...{ ticketId: 'T-103', lang: 'en', model: 'scripted', effort: 'medium', source: 'claude-cli' },
    });
    expect(recording.turns.map(({ calls }) => calls.map(({ tool }) => tool))).toEqual([
      ['find_payments', 'ask_gateway'],
      ['finish'],
    ]);
  });

  it('tries again after a wrong verdict and shows both attempts', async () => {
    const result = await record([READING, finish(WRONG)], [READING, finish(RIGHT)]);
    expect(result.saved).toBe(true);
    expect(result.attempts).toMatchObject([
      { right: false, misses: ['the side is our_system, expected customer'] },
      { right: true, misses: [] },
    ]);
  });

  it('gives up after three attempts and saves nothing', async () => {
    const wrong: ScriptedTurn[] = [READING, finish(WRONG)];
    const result = await record(wrong, wrong, wrong);
    expect(result).toMatchObject({ saved: false, attempts: [{}, {}, {}] });
    expect(readdirSync(dir)).toEqual([]);
  });

  it('counts a broken run as an attempt', async () => {
    const result = await record([new Error('the API is down')], [READING, finish(RIGHT)]);
    expect(result.attempts[0]?.misses).toEqual(['the run broke: the API is down']);
    expect(existsSync(join(dir, 'T-103.en.json'))).toBe(true);
  });

  it('does not save a recording that plays differently', async () => {
    let shops = 0;
    // Every second shop is the one of a replay. DemoPay does not know it, so the verdict cannot be confirmed.
    const forgetful: Gateway = {
      ...gateway,
      seedMerchant: (id) => {
        if (++shops % 2 === 1) gateway.seedMerchant(id);
      },
    };
    const right: ScriptedTurn[] = [READING, finish(RIGHT)];
    const result = await recordWith(forgetful, [right, right, right]);
    expect(result.saved).toBe(false);
    expect(result.attempts[0]?.misses[0]).toContain('does not replay to the same result');
    expect(readdirSync(dir)).toEqual([]);
  });
});
