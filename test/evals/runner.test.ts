import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ResultsFile } from '../../evals/results.ts';
import { execute, missingAnswers, type Solve } from '../../evals/runner.ts';

const RIGHT_ANSWER: Awaited<ReturnType<Solve>> = {
  score: { right: true, causeRight: true, fixRight: true, unsafeFixShown: false, misses: [] },
  verdict: null,
  failure: null,
  broken: false,
  turns: 1,
  toolCalls: 1,
  seconds: 1,
  tokens: null,
  failedChecks: [],
  correctedAnswers: 0,
};

describe('the runner', () => {
  let dir: string;
  let file: ResultsFile;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'evals-'));
    file = {
      model: 'model-a',
      via: 'cli',
      effort: 'medium',
      startedAt: '2026-12-25T10:00:00.000Z',
      finishedAt: null,
      plan: { tickets: ['T-101', 'T-102', 'T-103'], langs: ['en'], runs: 1 },
      runs: [],
    };
  });
  afterEach(() => rmSync(dir, { recursive: true }));

  const saved = (): ResultsFile => JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8'));
  const run = (solve: Solve, signal = new AbortController().signal) =>
    execute({ file, path: join(dir, 'results.json'), solve, parallel: 1, signal, onRecord: () => {} });

  it('tries a broken run again and keeps the reason', async () => {
    let isDown = true;
    await run(async ({ ticketId }) => {
      if (ticketId === 'T-102' && isDown) {
        isDown = false;
        throw new Error('the API is down');
      }
      return RIGHT_ANSWER;
    });
    expect(saved().runs.map(({ ticketId, broken }) => [ticketId, broken])).toEqual([
      ['T-101', false],
      ['T-102', false],
      ['T-103', false],
    ]);
    expect(saved().runs[1]?.earlierFailures).toEqual(['the API is down']);
    expect(saved().finishedAt).not.toBeNull();
    expect(missingAnswers(saved())).toBe(0);
  });

  it('gives up after three tries, goes on with the others and does not call the file finished', async () => {
    const asked: string[] = [];
    await run(async ({ ticketId }) => {
      asked.push(ticketId);
      if (ticketId === 'T-102') throw new Error('the API is down');
      return RIGHT_ANSWER;
    });
    expect(asked).toEqual(['T-101', 'T-102', 'T-102', 'T-102', 'T-103']);
    expect(saved().runs[1]).toMatchObject({
      broken: true,
      failure: 'the API is down',
      earlierFailures: ['the API is down', 'the API is down'],
    });
    expect(saved().finishedAt).toBeNull();
    expect(missingAnswers(saved())).toBe(1);
  });

  it('does not try a wrong answer again', async () => {
    let asked = 0;
    await run(async () => {
      asked++;
      return { ...RIGHT_ANSWER, failure: 'checks_failed: not accepted' };
    });
    expect(asked).toBe(3);
  });

  it('keeps finished runs after an interruption and forgets the one that was cut off', async () => {
    const interrupted = new AbortController();
    await run(async ({ ticketId }) => {
      if (ticketId === 'T-102') interrupted.abort();
      return RIGHT_ANSWER;
    }, interrupted.signal);
    expect(saved().runs.map(({ ticketId }) => ticketId)).toEqual(['T-101']);
    expect(saved().finishedAt).toBeNull();
  });
});
