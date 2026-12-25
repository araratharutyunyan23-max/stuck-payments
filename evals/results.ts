// The files in evals/results: how they are written, read and turned into numbers.

import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Effort } from '../server/agent/models/anthropic.ts';
import type { Tokens } from '../server/contract.ts';
import type { EvalSummary, Lang } from '../shared/types.ts';
import { LANGS } from './args.ts';
import type { Decision, Score } from './score.ts';
import { SETS, type SetName, setOf } from './sets.ts';

export const RESULTS_DIR = fileURLToPath(new URL('./results/', import.meta.url));
export const RULES_ONLY = 'rules only';

export interface RunRecord {
  ticketId: string;
  lang: Lang;
  run: number; // 1, 2, ... when a ticket is run several times
  score: Score;
  verdict: Decision | null; // for a model the whole verdict with all texts
  failure: string | null;
  /** The model or the program broke three times, so there was no answer to judge. */
  broken: boolean;
  earlierFailures: string[]; // what broke before a try that worked
  turns: number;
  toolCalls: number;
  seconds: number;
  tokens: Tokens | null; // of the whole run, as the model source counts them
  failedChecks: string[];
  correctedAnswers: number; // verdicts that the checks sent back before they accepted one
  askReader: string[];
}

export interface ResultsFile {
  model: string;
  via: 'cli' | 'anthropic' | 'recorded' | 'rules';
  effort: Effort | null; // only a live model has it
  startedAt: string;
  finishedAt: string | null; // null: interrupted, or a run has no answer
  plan: { tickets: string[]; langs: Lang[]; runs: number };
  runs: RunRecord[];
}

export type PlannedRun = Pick<RunRecord, 'ticketId' | 'lang' | 'run'>;

export function plannedRuns({ tickets, langs, runs }: ResultsFile['plan']): PlannedRun[] {
  const numbers = Array.from({ length: runs }, (_, index) => index + 1);
  return numbers.flatMap((run) =>
    tickets.flatMap((ticketId) => langs.map((lang) => ({ ticketId, lang, run }))),
  );
}

export function findRun(runs: readonly RunRecord[], wanted: PlannedRun): RunRecord | undefined {
  return runs.find(
    ({ ticketId, lang, run }) => ticketId === wanted.ticketId && lang === wanted.lang && run === wanted.run,
  );
}

/* ---------- files ---------- */

export function resultsFileName({ startedAt, model, via }: ResultsFile): string {
  const time = startedAt.slice(0, 19).replaceAll(':', '');
  const name = model.replaceAll(/[^\w.-]+/g, '-');
  return `${time}-${via === 'recorded' ? 'recorded-' : ''}${name}.json`;
}

/** Writes to a temporary file first: an interrupted process never leaves half a file. */
export function writeJson(path: string, value: unknown): void {
  mkdirSync(join(path, '..'), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}

/** All result files, the oldest first. Their names start with the date. */
export function readResults(dir = RESULTS_DIR): { path: string; file: ResultsFile }[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  }
  return names
    .filter((name) => /^\d{4}-.*\.json$/.test(name))
    .sort()
    .map((name) => {
      const path = join(dir, name);
      return { path, file: JSON.parse(readFileSync(path, 'utf8')) as ResultsFile };
    });
}

/* ---------- numbers ---------- */

/**
 * The files that may be shown as the result of a model: the newest finished run over a whole set in both languages.
 * A run over two tickets says little, and a replay of recordings says nothing: only right answers are recorded.
 */
export function publishable(files: readonly ResultsFile[]): ResultsFile[] {
  const newest = new Map<string, ResultsFile>();
  for (const file of files) {
    if (file.via === 'recorded' || !file.finishedAt || !coversItsSet(file)) continue;
    newest.set(`${setNameOf(file)} ${file.model}`, file);
  }
  const place = (file: ResultsFile) => (setNameOf(file) === 'known' ? 0 : 2) + (file.via === 'rules' ? 1 : 0);
  return [...newest.values()].sort((a, b) => place(a) - place(b));
}

/** All tickets of a file come from one set, the options of the program see to it. */
export function setNameOf({ plan }: ResultsFile): SetName {
  return setOf(plan.tickets[0] ?? '').name;
}

function coversItsSet(file: ResultsFile): boolean {
  const { plan, via } = file;
  const allTickets = SETS[setNameOf(file)].cases.every(({ ticketId }) => plan.tickets.includes(ticketId));
  // The rules do not write texts, so the language of the interface changes nothing for them.
  const allLangs = via === 'rules' || LANGS.every((lang) => plan.langs.includes(lang));
  return allTickets && allLangs;
}

export function summarize(file: ResultsFile): EvalSummary {
  const { runs } = file;
  const count = (test: (run: RunRecord) => boolean) => runs.filter(test).length;
  const answered = runs.filter(({ broken }) => !broken);
  const isModel = file.via !== 'rules';
  return {
    set: setNameOf(file),
    tickets: file.plan.tickets.length,
    kind: isModel ? 'model' : 'rules',
    model: file.model,
    ranAt: file.finishedAt ?? file.startedAt,
    runs: runs.length,
    causeRight: count(({ score }) => score.causeRight),
    fixRight: count(({ score }) => score.fixRight),
    everythingRight: isModel ? count(({ score }) => score.right) : null,
    unsafeFixesShown: count(({ score }) => score.unsafeFixShown),
    medianSeconds: Math.round(median(answered.map(({ seconds }) => seconds)) * 10) / 10,
    medianToolCalls: median(answered.map(({ toolCalls }) => toolCalls)),
  };
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? upper : (upper + (sorted[middle - 1] ?? upper)) / 2;
}

export function writeSummary(dir = RESULTS_DIR): EvalSummary[] {
  const summary = publishable(readResults(dir).map(({ file }) => file)).map(summarize);
  writeJson(join(dir, 'summary.json'), summary);
  return summary;
}
