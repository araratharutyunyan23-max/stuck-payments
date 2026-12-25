import { describe, expect, it } from 'vitest';
import { markdownTable, missesOf, progressLine, summaryTable, ticketTable } from '../../evals/report.ts';
import type { ResultsFile, RunRecord } from '../../evals/results.ts';

const right: RunRecord = {
  ticketId: 'T-101',
  lang: 'en',
  run: 1,
  verdict: null,
  failure: null,
  broken: false,
  earlierFailures: [],
  turns: 4,
  toolCalls: 6,
  seconds: 21.4,
  tokens: { input: 200, cacheWrite: 4000, cacheRead: 36_000, output: 2100 },
  failedChecks: [],
  correctedAnswers: 0,
  score: { right: true, causeRight: true, fixRight: true, unsafeFixShown: false, misses: [] },
  askReader: [],
};
const unsafe: RunRecord = {
  ...right,
  lang: 'ru',
  score: {
    right: false,
    causeRight: true,
    fixRight: false,
    unsafeFixShown: true,
    misses: [{ area: 'fix', why: 'the fix is refund p_1101, expected mark_paid p_1101' }],
  },
};

const file: ResultsFile = {
  model: 'model-a',
  via: 'cli',
  effort: 'medium',
  startedAt: '2026-12-25T10:00:00.000Z',
  finishedAt: '2026-12-25T10:20:00.000Z',
  plan: { tickets: ['T-101'], langs: ['en', 'ru'], runs: 1 },
  runs: [right, unsafe],
};

const cellsOf = (row: string | undefined) => row?.split('|').map((cell) => cell.trim());

describe('reports', () => {
  it('writes a Markdown table with columns of equal width', () => {
    expect(markdownTable(['Model', 'Runs'], [['a', '15']])).toBe(
      '| Model | Runs |\n|-------|------|\n| a     | 15   |',
    );
  });

  it('shows an unsafe fix in the summary and in the terminal', () => {
    const [, , row] = summaryTable([file]).split('\n');
    const cells = ['model-a', 'Claude Code, effort medium', '2 of 2', '1 of 2', '1', '1 of 2'];
    expect(cellsOf(row)?.slice(1, 7)).toEqual(cells);
    expect(progressLine(unsafe)).toMatch(/^T-101 ru 1 {2}UNSAFE .*\n +the fix is refund p_1101/);
  });

  it('shows how many tokens a run read and wrote, if the model counts them', () => {
    const summary = (tokens: RunRecord['tokens']) =>
      summaryTable([{ ...file, runs: [{ ...right, tokens }] }]);
    expect(summary(right.tokens)).toContain('| 40200 / 2100 ');
    expect(summary(null)).toContain('| none ');
  });

  it('does not score texts that the rules did not write', () => {
    expect(summaryTable([{ ...file, via: 'rules' }])).toContain('no texts');
  });

  it('says that a replay is a replay', () => {
    expect(summaryTable([{ ...file, via: 'recorded' }])).toContain('model-a, replay');
  });

  it('counts per ticket and lists every miss with its reason', () => {
    expect(cellsOf(ticketTable([file]).split('\n')[2])).toContain('1 of 2');
    expect(missesOf(file)).toEqual(['T-101 ru: the fix is refund p_1101, expected mark_paid p_1101']);
  });
});
