import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  median,
  plannedRuns,
  publishable,
  type ResultsFile,
  RULES_ONLY,
  type RunRecord,
  resultsFileName,
  summarize,
  writeJson,
  writeSummary,
} from '../../evals/results.ts';
import { SETS } from '../../evals/sets.ts';

const ticketsOf = ({ cases }: (typeof SETS)['known']) => cases.map(({ ticketId }) => ticketId);
const ALL_TICKETS = ticketsOf(SETS.known);

function record(changes: Partial<RunRecord> = {}): RunRecord {
  return {
    ticketId: 'T-101',
    lang: 'en',
    run: 1,
    score: { right: true, causeRight: true, fixRight: true, unsafeFixShown: false, misses: [] },
    verdict: null,
    failure: null,
    broken: false,
    earlierFailures: [],
    turns: 4,
    toolCalls: 6,
    seconds: 20,
    tokens: null,
    failedChecks: [],
    correctedAnswers: 0,
    askReader: [],
    ...changes,
  };
}

function resultsFile(changes: Partial<ResultsFile> = {}): ResultsFile {
  return {
    model: 'model-a',
    via: 'cli',
    effort: 'medium',
    startedAt: '2026-12-25T10:00:00.000Z',
    finishedAt: '2026-12-25T10:20:00.000Z',
    plan: { tickets: ALL_TICKETS, langs: ['en', 'ru'], runs: 1 },
    runs: [],
    ...changes,
  };
}

describe('what may be shown as the result of a model', () => {
  it('takes the newest finished run of every model and puts the rules last', () => {
    const old = resultsFile();
    const rules = resultsFile({
      model: RULES_ONLY,
      via: 'rules',
      plan: { tickets: ALL_TICKETS, langs: ['en'], runs: 1 },
    });
    const newest = resultsFile({ startedAt: '2026-12-26T10:00:00.000Z' });
    const other = resultsFile({ model: 'model-b' });
    expect(publishable([old, rules, newest, other])).toEqual([newest, other, rules]);
  });

  it('keeps the second set apart and puts it after the first', () => {
    const known = resultsFile();
    const plan: ResultsFile['plan'] = { tickets: ticketsOf(SETS.unseen), langs: ['en', 'ru'], runs: 1 };
    const unseen = resultsFile({ plan });
    expect(publishable([unseen, known])).toEqual([known, unseen]);
    expect([known, unseen].map((file) => summarize(file).set)).toEqual(['known', 'unseen']);
    const cut = resultsFile({ plan: { ...plan, tickets: plan.tickets.slice(1) } });
    expect(publishable([cut])).toEqual([]);
  });

  it.each<[string, Partial<ResultsFile>]>([
    ['a run that was interrupted', { finishedAt: null }],
    ['a run over some of the tickets', { plan: { tickets: ['T-101'], langs: ['en', 'ru'], runs: 1 } }],
    ['a run in one language', { plan: { tickets: ALL_TICKETS, langs: ['en'], runs: 1 } }],
    ['a replay of recordings', { via: 'recorded' }],
  ])('ignores %s', (_, changes) => {
    expect(publishable([resultsFile(changes)])).toEqual([]);
  });
});

describe('numbers', () => {
  it('counts right answers and unsafe fixes', () => {
    const wrong = { right: false, causeRight: true, fixRight: false, unsafeFixShown: true, misses: [] };
    const file = resultsFile({
      runs: [record(), record({ score: wrong, seconds: 40, toolCalls: 9 }), record({ seconds: 31.26 })],
    });
    expect(summarize(file)).toEqual({
      set: 'known',
      tickets: 15,
      kind: 'model',
      model: 'model-a',
      ranAt: '2026-12-25T10:20:00.000Z',
      runs: 3,
      causeRight: 3,
      fixRight: 2,
      everythingRight: 2,
      unsafeFixesShown: 1,
      medianSeconds: 31.3,
      medianToolCalls: 6,
    });
  });

  it('says nothing about the texts of the rules, because they write none', () => {
    const file = resultsFile({ model: RULES_ONLY, via: 'rules', runs: [record()] });
    expect(summarize(file)).toMatchObject({ kind: 'rules', everythingRight: null });
  });

  it('does not let a run that broke at once make a model look faster', () => {
    const file = resultsFile({ runs: [record(), record({ broken: true, seconds: 0, toolCalls: 0 })] });
    expect(summarize(file)).toMatchObject({ runs: 2, medianSeconds: 20, medianToolCalls: 6 });
  });

  it.each([
    [[], 0],
    [[5, 1, 3], 3],
    [[4, 1, 3, 2], 2.5],
  ])('median of %j is %d', (values, expected) => {
    expect(median(values)).toBe(expected);
  });
});

it('plans every ticket in every language', () => {
  const plan: ResultsFile['plan'] = { tickets: ['T-101', 'T-102'], langs: ['en', 'ru'], runs: 2 };
  expect(plannedRuns(plan)).toHaveLength(8);
});

describe('files', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'evals-'));
  });
  afterEach(() => rmSync(dir, { recursive: true }));

  it('names a file after the date and the model, and marks a replay', () => {
    expect(resultsFileName(resultsFile())).toBe('2026-12-25T100000-model-a.json');
    expect(resultsFileName(resultsFile({ via: 'recorded' }))).toBe('2026-12-25T100000-recorded-model-a.json');
    expect(resultsFileName(resultsFile({ model: RULES_ONLY }))).toBe('2026-12-25T100000-rules-only.json');
  });

  it('builds the summary from the results only and not from other files in the folder', () => {
    const file = resultsFile({ runs: [record()] });
    writeJson(join(dir, resultsFileName(file)), file);
    writeFileSync(join(dir, 'recording-log.json'), '[]');
    const summary = writeSummary(dir);
    expect(summary.map(({ model, runs }) => [model, runs])).toEqual([['model-a', 1]]);
    expect(JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8'))).toEqual(summary);
  });

  it('gives an empty summary when nothing was run', () => {
    expect(writeSummary(join(dir, 'new'))).toEqual([]);
  });
});
