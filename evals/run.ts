// npm run eval -- --via cli --model claude-opus-5-6 --lang en,ru --only T-101,T-102 --runs 1 --parallel 3
//
// Runs the tickets with a model and compares every verdict with evals/cases.ts. The rules-only baseline gets
// the same tickets. After an interruption or a failure of the model's API continue with --resume.
// --effort is medium by default, as on the server. --via rules runs only the baseline.

import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { createRecordedModel } from '../server/agent/models/recorded.ts';
import type { Model } from '../server/contract.ts';
import { startGateway } from '../server/gateway/index.ts';
import {
  DEFAULT_EFFORT,
  DEFAULT_MODEL,
  parseCases,
  parseCount,
  parseEffort,
  parseLangs,
  runCommand,
  UsageError,
} from './args.ts';
import { createLiveModel, RECORDINGS_DIR } from './harness.ts';
import { progressLine, summaryTable, ticketTable } from './report.ts';
import {
  RESULTS_DIR,
  type ResultsFile,
  RULES_ONLY,
  readResults,
  resultsFileName,
  unfinishedRuns,
  writeSummary,
} from './results.ts';
import { execute, type Solve, solveByModel, solveByRules } from './runner.ts';

const VIAS = ['cli', 'anthropic', 'recorded', 'rules'] as const;

await runCommand(async (signal) => {
  const { modelFile, tickets, parallel } = readOptions();
  const files: ResultsFile[] = [];
  const work = async (file: ResultsFile, solve: Solve) => {
    files.push(file);
    const path = join(RESULTS_DIR, resultsFileName(file));
    console.log(`\n${file.model}, runs to do: ${unfinishedRuns(file).length}`);
    console.log(`Results: ${relative(process.cwd(), path)}`);
    await execute({
      ...{ file, path, solve, parallel, signal },
      onRecord: (record) => console.log(progressLine(record)),
    });
  };

  const gateway = await startGateway();
  try {
    if (modelFile) await work(modelFile, solveByModel(gateway, modelFor(modelFile)));
    if (!signal.aborted) await work(rulesFile(tickets), solveByRules(gateway));
  } finally {
    await gateway.close();
  }
  writeSummary();
  console.log(`\n${summaryTable(files)}\n\n${ticketTable(files)}`);

  if (modelFile)
    console.log('\nA person has to read the texts. The questions are in the results, in askReader.');

  const left = files.flatMap(unfinishedRuns).length;
  if (left > 0) console.log(`\nNot finished, runs left: ${left}. Continue with --resume.`);
  return left > 0 ? 1 : 0;
});

/** `modelFile` is null when only the baseline has to run. */
function readOptions(): { modelFile: ResultsFile | null; tickets: string[]; parallel: number } {
  const { values } = parseArgs({
    options: {
      via: { type: 'string', default: 'cli' },
      model: { type: 'string', default: DEFAULT_MODEL },
      effort: { type: 'string', default: DEFAULT_EFFORT },
      lang: { type: 'string' },
      only: { type: 'string' },
      runs: { type: 'string', default: '1' },
      parallel: { type: 'string', default: '3' },
      resume: { type: 'boolean', default: false },
    },
  });
  const via = VIAS.find((known) => known === values.via);
  if (!via) throw new UsageError(`--via accepts ${VIAS.join(', ')}, not ${values.via}.`);
  const parallel = parseCount('parallel', values.parallel);
  const tickets = parseCases(values.only).map(({ ticketId }) => ticketId);

  if (values.resume) {
    const modelFile = newestUnfinished(values.model, via);
    return { modelFile, tickets: modelFile.plan.tickets, parallel };
  }
  if (via === 'rules') return { modelFile: null, tickets, parallel };

  const plan = { tickets, langs: [...parseLangs(values.lang)], runs: parseCount('runs', values.runs) };
  const modelFile =
    via === 'recorded'
      ? newResults(recordedModelName(), via, null, plan)
      : newResults(values.model, via, parseEffort(values.effort), plan);
  return { modelFile, tickets, parallel };
}

function newResults(
  model: string,
  via: ResultsFile['via'],
  effort: ResultsFile['effort'],
  plan: ResultsFile['plan'],
): ResultsFile {
  return { model, via, effort, startedAt: new Date().toISOString(), finishedAt: null, plan, runs: [] };
}

/** The rules always give the same answer and write no texts, so one run in one language says everything. */
function rulesFile(tickets: string[]): ResultsFile {
  return newResults(RULES_ONLY, 'rules', null, { tickets, langs: ['en'], runs: 1 });
}

function newestUnfinished(model: string, via: ResultsFile['via']): ResultsFile {
  if (via !== 'cli' && via !== 'anthropic') throw new UsageError('Only runs of a live model can be resumed.');
  const newest = readResults().findLast(({ file }) => file.model === model && file.via === via)?.file;
  if (!newest) throw new UsageError(`There is no earlier run of ${model} to resume.`);
  if (newest.finishedAt) throw new UsageError(`The last run of ${model} is finished. Start a new one.`);
  return newest;
}

function modelFor({ via, model, effort }: ResultsFile): Model {
  return via === 'cli' || via === 'anthropic'
    ? createLiveModel(via, model, effort ?? DEFAULT_EFFORT)
    : createRecordedModel({ dir: RECORDINGS_DIR });
}

function recordedModelName(): string {
  const { name, recordedAt } = createRecordedModel({ dir: RECORDINGS_DIR });
  if (!recordedAt) throw new UsageError('There are no recordings yet. Make them with: npm run record');
  return name;
}
