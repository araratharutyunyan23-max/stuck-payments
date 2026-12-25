// npm run eval:table: the Markdown tables for the README, from the files in evals/results.

import { missesOf, summaryTable, ticketTable } from './report.ts';
import { publishable, readResults } from './results.ts';

const files = publishable(readResults().map(({ file }) => file));

if (files.length === 0) {
  console.error('There are no finished runs over all tickets yet. Start with: npm run eval');
  process.exitCode = 1;
} else {
  console.log(summaryTable(files));
  console.log(`\n${ticketTable(files)}`);
  for (const file of files) {
    const misses = missesOf(file).map((miss) => `- ${miss}`);
    if (misses.length > 0) console.log(`\n${file.model}, misses:\n\n${misses.join('\n')}`);
  }
}
