// npm run eval -- --set known --via cli --model claude-opus-5-6 --lang en,ru --only T-101 --runs 1 --parallel 3
//
// Runs a set of tickets with a model and compares every verdict with the expected answer. --set unseen takes the
// second set. --effort is medium by default, as on the server. --via rules runs the rules-only baseline instead.

import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { createRecordedModel } from '../server/agent/models/recorded.ts';
import type { Gateway } from '../server/contract.ts';
import { startGateway } from '../server/gateway/index.ts';
import {
  DEFAULT_EFFORT,
  DEFAULT_MODEL,
  parseCases,
  parseCount,
  parseEffort,
  parseLangs,
  parseSet,
  runCommand,
  UsageError,
} from './args.ts';
import { createLiveModel, RECORDINGS_DIR } from './harness.ts';
import { progressLine, summaryTable, ticketTable } from './report.ts';
import { RESULTS_DIR, type ResultsFile, RULES_ONLY, resultsFileName, writeSummary } from './results.ts';
import { execute, missingAnswers, type Solve, solveByModel, solveByRules } from './runner.ts';

const VIAS = ['cli', 'anthropic', 'recorded', 'rules'] as const;

await runCommand(async (signal) => {
  const { file, parallel } = readOptions();
  const path = join(RESULTS_DIR, resultsFileName(file));
  console.log(`${file.model}, runs to do: ${missingAnswers(file)}`);
  console.log(`Results: ${relative(process.cwd(), path)}`);

  const gateway = await startGateway();
  try {
    const solve = solverFor(file, gateway);
    await execute({
      file,
      path,
      solve,
      parallel,
      signal,
      onRecord: (record) => console.log(progressLine(record)),
    });
  } finally {
    await gateway.close();
  }
  writeSummary();
  console.log(`\n${summaryTable([file])}\n\n${ticketTable([file])}`);

  if (file.via !== 'rules')
    console.log('\nA person has to read the texts. The questions are in the results, in askReader.');

  const missing = missingAnswers(file);
  if (missing > 0) console.log(`\nNot finished, runs without an answer: ${missing}. They do not count.`);
  return missing > 0 ? 1 : 0;
});

function readOptions(): { file: ResultsFile; parallel: number } {
  const { values } = parseArgs({
    options: {
      set: { type: 'string', default: 'known' },
      via: { type: 'string', default: 'cli' },
      model: { type: 'string', default: DEFAULT_MODEL },
      effort: { type: 'string', default: DEFAULT_EFFORT },
      lang: { type: 'string' },
      only: { type: 'string' },
      runs: { type: 'string', default: '1' },
      parallel: { type: 'string', default: '3' },
    },
  });
  const via = VIAS.find((known) => known === values.via);
  if (!via) throw new UsageError(`--via accepts ${VIAS.join(', ')}, not ${values.via}.`);
  const tickets = parseCases(values.only, parseSet(values.set)).map(({ ticketId }) => ticketId);
  const isRules = via === 'rules';
  const isLive = via === 'cli' || via === 'anthropic';

  const file: ResultsFile = {
    model: isRules ? RULES_ONLY : isLive ? values.model : recordedModelName(),
    via,
    effort: isLive ? parseEffort(values.effort) : null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    // The rules always give the same answer and write no texts, so one run in one language says everything.
    plan: {
      tickets,
      langs: isRules ? ['en'] : [...parseLangs(values.lang)],
      runs: isRules ? 1 : parseCount('runs', values.runs),
    },
    runs: [],
  };
  return { file, parallel: parseCount('parallel', values.parallel) };
}

function solverFor({ via, model, effort }: ResultsFile, gateway: Gateway): Solve {
  if (via === 'rules') return solveByRules(gateway);
  if (via === 'recorded') return solveByModel(gateway, createRecordedModel({ dir: RECORDINGS_DIR }));
  return solveByModel(gateway, createLiveModel(via, model, effort ?? DEFAULT_EFFORT));
}

function recordedModelName(): string {
  const { name, recordedAt } = createRecordedModel({ dir: RECORDINGS_DIR });
  if (!recordedAt) throw new UsageError('There are no recordings yet. Make them with: npm run record');
  return name;
}
