// Tables of the results. Markdown is readable both in the README and in a terminal.

import { CASES } from './cases.ts';
import { median, type ResultsFile, type RunRecord, summarize } from './results.ts';

export function markdownTable(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => row[column]?.length ?? 0)),
  );
  const line = (cells: readonly string[]) =>
    `| ${cells.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join(' | ')} |`;
  return [
    line(header),
    `|${widths.map((width) => '-'.repeat(width + 2)).join('|')}|`,
    ...rows.map(line),
  ].join('\n');
}

/** A replay of recordings must not look like a result of the model: only right answers were recorded. */
function nameOf({ model, via }: ResultsFile): string {
  return via === 'recorded' ? `${model}, replay` : model;
}

/** A result says little without the way it was made. */
function madeWith({ via, effort }: ResultsFile): string {
  if (via === 'rules') return 'ordinary code';
  if (via === 'recorded') return 'recordings';
  return `${via === 'cli' ? 'Claude Code' : 'Anthropic API'}, effort ${effort}`;
}

/** "41200 / 2100": everything the model read, from the cache or not, and everything it wrote. */
function medianTokens({ runs }: ResultsFile): string {
  const all = runs.flatMap(({ tokens }) => tokens ?? []);
  if (all.length === 0) return 'none';
  const read = median(all.map(({ input, cacheWrite, cacheRead }) => input + cacheWrite + cacheRead));
  return `${Math.round(read)} / ${Math.round(median(all.map(({ output }) => output)))}`;
}

/** One row per model. */
export function summaryTable(files: readonly ResultsFile[]): string {
  const rows = files.map((file) => {
    const { runs, causeRight, fixRight, everythingRight, unsafeFixesShown, medianSeconds, medianToolCalls } =
      summarize(file);
    const count = (test: (run: RunRecord) => boolean) => file.runs.filter(test).length;
    return [
      nameOf(file),
      madeWith(file),
      `${causeRight} of ${runs}`,
      `${fixRight} of ${runs}`,
      String(unsafeFixesShown),
      everythingRight === null ? 'no texts' : `${everythingRight} of ${runs}`,
      String(count(({ correctedAnswers }) => correctedAnswers > 0)),
      String(count(({ verdict }) => verdict === null)),
      medianSeconds.toFixed(1),
      String(medianToolCalls),
      medianTokens(file),
    ];
  });
  return markdownTable(
    [
      'Model',
      'Made with',
      'Cause right',
      'Fix right',
      'Unsafe fixes shown',
      'Passed all automatic checks',
      'Corrected after a check',
      'No verdict',
      'Median seconds',
      'Median tool calls',
      'Median tokens in / out',
    ],
    rows,
  );
}

/** One row per ticket: in how many runs the cause and the fix were right. */
export function ticketTable(files: readonly ResultsFile[]): string {
  const tickets = CASES.filter(({ ticketId }) => files.some(({ plan }) => plan.tickets.includes(ticketId)));
  return markdownTable(
    ['Ticket', 'What really happened', ...files.map(nameOf)],
    tickets.map(({ ticketId, causes }) => [
      ticketId,
      causes.join(' or '),
      ...files.map(({ runs }) => rightOf(runs.filter((run) => run.ticketId === ticketId))),
    ]),
  );
}

function rightOf(runs: readonly RunRecord[]): string {
  if (runs.length === 0) return 'not run';
  return `${runs.filter(({ score }) => score.causeRight && score.fixRight).length} of ${runs.length}`;
}

/** Every miss with its reason: the numbers alone do not say what to repair. */
export function missesOf({ runs }: ResultsFile): string[] {
  return runs.flatMap(({ ticketId, lang, run, score }) =>
    score.misses.map(({ why }) => `${ticketId} ${lang}${run > 1 ? ` run ${run}` : ''}: ${why}`),
  );
}

/** One line in the terminal as soon as a run ends, and what was wrong below it. */
export function progressLine(record: RunRecord): string {
  const { ticketId, lang, run, score, failure, seconds, turns, toolCalls, correctedAnswers } = record;
  const result = score.right ? 'right' : score.unsafeFixShown ? 'UNSAFE' : 'wrong';
  const effort = `${seconds.toFixed(1).padStart(6)} s  ${turns} turns  ${toolCalls} tool calls`;
  const corrected = correctedAnswers > 0 ? `  corrected ${correctedAnswers}` : '';
  const problems = failure ? [failure] : score.misses.map(({ why }) => why);
  return [
    `${ticketId} ${lang} ${run}  ${result.padEnd(6)} ${effort}${corrected}`,
    ...problems.map((problem) => `      ${problem}`),
  ].join('\n');
}
