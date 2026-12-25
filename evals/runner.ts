// Works through a plan of runs and writes the results file after every run.

import type { Gateway, Model } from '../server/contract.ts';
import type { RunEvent } from '../shared/types.ts';
import { caseFor } from './args.ts';
import { decideByRules } from './baseline.ts';
import type { EvalCase } from './cases.ts';
import { inParallel, investigateAndScore, messageOf, secondsSince, withFreshShop } from './harness.ts';
import {
  findRun,
  type PlannedRun,
  plannedRuns,
  type ResultsFile,
  type RunRecord,
  unfinishedRuns,
  writeJson,
} from './results.ts';
import { score, scoreDecision } from './score.ts';

type Outcome = Omit<RunRecord, keyof PlannedRun | 'earlierFailures' | 'askReader'>;
export type Solve = (expected: EvalCase, planned: PlannedRun, signal: AbortSignal) => Promise<Outcome>;

export interface ExecuteOptions {
  file: ResultsFile; // changed in place, so that the caller has everything that was done
  path: string;
  solve: Solve;
  parallel: number;
  signal: AbortSignal;
  onRecord(record: RunRecord): void;
}

/** Does what is left of the plan. One broken run does not stop the others. */
export async function execute(options: ExecuteOptions): Promise<void> {
  const { file, path, solve, parallel, signal, onRecord } = options;
  const runOne = async (planned: PlannedRun) => {
    const expected = caseFor(planned.ticketId);
    const outcome = await solve(expected, planned, signal).catch((error) => brokenOutcome(expected, error));
    if (signal.aborted) return; // the run was cut off, so it says nothing about the model
    const earlier = findRun(file.runs, planned);
    const record: RunRecord = {
      ...planned,
      ...outcome,
      earlierFailures: earlier ? [...earlier.earlierFailures, earlier.failure ?? 'unknown'] : [],
      askReader: file.via === 'rules' ? [] : expected.askReader,
    };
    file.runs = inPlannedOrder(file.plan, [...file.runs.filter((run) => run !== earlier), record]);
    if (unfinishedRuns(file).length === 0) file.finishedAt = new Date().toISOString();
    writeJson(path, file);
    onRecord(record);
  };
  await inParallel(unfinishedRuns(file), parallel, runOne, signal);
}

/** Runs end in any order. A stable file is easier to read and to compare. */
function inPlannedOrder(plan: ResultsFile['plan'], runs: readonly RunRecord[]): RunRecord[] {
  return plannedRuns(plan).flatMap((planned) => findRun(runs, planned) ?? []);
}

export function solveByModel(gateway: Gateway, model: Model): Solve {
  return async (expected, { lang }, signal) => {
    const run = await investigateAndScore({ gateway, model, expected, lang, signal });
    const { events, turns } = run.investigation;
    const failure = events.find((event) => event.type === 'failed');
    const answers = turns.flatMap(({ calls }) => calls).filter(({ tool }) => tool === 'finish').length;
    return {
      score: run.score,
      verdict: run.verdict,
      failure: failure ? `${failure.reason}: ${run.error ?? failure.message.en}` : null,
      broken: failure?.reason === 'model_error' || failure?.reason === 'internal_error',
      turns: turns.length,
      toolCalls: events.filter(({ type }) => type === 'step').length,
      seconds: run.seconds,
      failedChecks: events.flatMap(describeFailedCheck),
      correctedAnswers: run.verdict ? answers - 1 : 0,
    };
  };
}

function describeFailedCheck(event: RunEvent): string[] {
  return event.type === 'check' && !event.ok ? [`${event.check}: ${event.detail.en}`] : [];
}

export function solveByRules(gateway: Gateway): Solve {
  return (expected) =>
    withFreshShop(gateway, async (shop) => {
      const startedAt = performance.now();
      const { decision, toolCalls } = await decideByRules(shop, expected.ticketId);
      return {
        ...NOTHING_DONE,
        score: scoreDecision(expected, decision),
        verdict: decision,
        toolCalls,
        seconds: secondsSince(startedAt),
      };
    });
}

const NOTHING_DONE = {
  verdict: null,
  failure: null,
  broken: false,
  turns: 0,
  toolCalls: 0,
  seconds: 0,
  failedChecks: [],
  correctedAnswers: 0,
} satisfies Omit<Outcome, 'score'>;

function brokenOutcome(expected: EvalCase, error: unknown): Outcome {
  return {
    ...NOTHING_DONE,
    score: score(expected, [], []),
    failure: messageOf(error),
    broken: true,
  };
}
