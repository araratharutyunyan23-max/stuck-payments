// npm run eval:table: the Markdown tables for the README, from the files in evals/results.

import { missesOf, summaryTable, ticketTable } from './report.ts';
import { publishable, readResults, setNameOf } from './results.ts';
import { SETS } from './sets.ts';

const all = publishable(readResults().map(({ file }) => file));

if (all.length === 0) {
  console.error('There are no finished runs over all tickets yet. Start with: npm run eval');
  process.exitCode = 1;
}
for (const { name, cases } of Object.values(SETS)) {
  const files = all.filter((file) => setNameOf(file) === name);
  if (files.length === 0) continue;
  console.log(
    `\n## The ${name} set, ${cases.length} tickets\n\n${summaryTable(files)}\n\n${ticketTable(files)}`,
  );
  for (const file of files) {
    const misses = missesOf(file).map((miss) => `- ${miss}`);
    if (misses.length > 0) console.log(`\n${file.model}, misses:\n\n${misses.join('\n')}`);
  }
}
