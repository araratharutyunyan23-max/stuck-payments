// npm run record -- --model claude-opus-5-6 --lang en,ru --only T-101,T-102 --parallel 3
//
// Runs investigations with a live model and saves the decisions of the model as recordings/<ticket>.<lang>.json.
// Only a run where everything expected is right is saved. A wrong one is reported and tried again, up to three
// times, and every attempt goes to evals/results/recording-log.json: the page plays a right answer,
// but nobody should think because of it that the model is right every time.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { startGateway } from '../server/gateway/index.ts';
import type { Lang } from '../shared/types.ts';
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
import { createLiveModel, inParallel, RECORDINGS_DIR } from './harness.ts';
import { type RecordResult, recordTicket } from './recorder.ts';
import { markdownTable } from './report.ts';
import { RESULTS_DIR, writeJson } from './results.ts';
import { SETS } from './sets.ts';

const LOG_PATH = join(RESULTS_DIR, 'recording-log.json');
const SOURCES = { cli: 'claude-cli', anthropic: 'anthropic' } as const;

interface LogEntry extends RecordResult {
  ticketId: string;
  lang: Lang;
  model: string;
  at: string;
}

await runCommand(async (signal) => {
  const { values } = parseArgs({
    options: {
      via: { type: 'string', default: 'cli' },
      model: { type: 'string', default: DEFAULT_MODEL },
      effort: { type: 'string', default: DEFAULT_EFFORT },
      lang: { type: 'string' },
      only: { type: 'string' },
      parallel: { type: 'string', default: '3' },
    },
  });
  const { via } = values;
  if (via !== 'cli' && via !== 'anthropic') {
    throw new UsageError(`--via accepts cli and anthropic, not ${via}.`);
  }
  const langs = parseLangs(values.lang);
  const jobs = parseCases(values.only, SETS.known).flatMap((expected) =>
    langs.map((lang) => ({ expected, lang })),
  );
  const parallel = parseCount('parallel', values.parallel);
  const effort = parseEffort(values.effort);
  const model = createLiveModel(via, values.model, effort);

  const gateway = await startGateway();
  const done: LogEntry[] = [];
  const recordOne = async ({ expected, lang }: (typeof jobs)[number]) => {
    const { ticketId } = expected;
    const result = await recordTicket({
      gateway,
      model,
      effort,
      source: SOURCES[via],
      expected,
      lang,
      dir: RECORDINGS_DIR,
      signal,
      onAttempt: ({ right, seconds, misses }, number) => {
        const outcome = right ? 'saved' : `not saved\n      ${misses.join('\n      ')}`;
        console.log(`${ticketId} ${lang}  attempt ${number}  ${seconds.toFixed(1)} s  ${outcome}`);
      },
    });
    if (result.attempts.length === 0) return; // interrupted before the first answer
    const entry = { ticketId, lang, model: model.name, at: new Date().toISOString(), ...result };
    writeJson(LOG_PATH, [...readLog(), entry]);
    done.push(entry);
  };
  try {
    await inParallel(jobs, parallel, recordOne, signal);
  } finally {
    await gateway.close();
  }
  console.log(`\n${attemptsTable(done)}`);
  return done.length === jobs.length && done.every(({ saved }) => saved) ? 0 : 1;
});

function readLog(): LogEntry[] {
  return existsSync(LOG_PATH) ? (JSON.parse(readFileSync(LOG_PATH, 'utf8')) as LogEntry[]) : [];
}

/** Attempts from earlier starts of this program count too: starting it again must not hide them. */
function attemptsTable(done: readonly LogEntry[]): string {
  const log = readLog();
  const rows = done
    .map(({ ticketId, lang, model, saved, attempts }) => {
      const total = log
        .filter((entry) => entry.ticketId === ticketId && entry.lang === lang && entry.model === model)
        .reduce((sum, entry) => sum + entry.attempts.length, 0);
      return [ticketId, lang, saved ? 'saved' : 'not saved', String(attempts.length), String(total)];
    })
    .sort((a, b) => a.join().localeCompare(b.join()));
  return markdownTable(['Ticket', 'Language', 'Recording', 'Attempts now', 'Attempts in the log'], rows);
}
