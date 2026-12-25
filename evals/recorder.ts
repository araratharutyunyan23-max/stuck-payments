// Makes one recording: investigates with a live model, scores the verdict, replays it and only then saves it.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createRecordedModel } from '../server/agent/models/recorded.ts';
import type { Gateway, Model } from '../server/contract.ts';
import type { Lang, Recording, RunEvent } from '../shared/types.ts';
import type { EvalCase } from './cases.ts';
import { investigateAndScore, messageOf, type ScoredRun } from './harness.ts';
import { writeJson } from './results.ts';
import { verdictOf } from './score.ts';

const MAX_ATTEMPTS = 3;

export interface Attempt {
  right: boolean;
  seconds: number;
  misses: string[];
}

export interface RecordOptions {
  gateway: Gateway;
  model: Model;
  effort: Recording['effort'];
  source: Recording['source'];
  expected: EvalCase;
  lang: Lang;
  /** Where the finished recordings live. */
  dir: string;
  signal: AbortSignal;
  onAttempt(attempt: Attempt, number: number): void;
}

export interface RecordResult {
  saved: boolean;
  /** Every attempt, the wrong ones too. The last one is right if the recording was saved. */
  attempts: Attempt[];
}

export async function recordTicket(options: RecordOptions): Promise<RecordResult> {
  const attempts: Attempt[] = [];
  while (attempts.length < MAX_ATTEMPTS) {
    const attempt = await attemptOnce(options);
    if (options.signal.aborted) break; // the run was cut off, so it says nothing about the model
    attempts.push(attempt);
    options.onAttempt(attempt, attempts.length);
    if (attempt.right) return { saved: true, attempts };
  }
  return { saved: false, attempts };
}

async function attemptOnce(options: RecordOptions): Promise<Attempt> {
  const { gateway, model, expected, lang, signal } = options;
  let run: ScoredRun;
  try {
    run = await investigateAndScore({ gateway, model, expected, lang, signal });
  } catch (error) {
    return { right: false, seconds: 0, misses: [`the run broke: ${messageOf(error)}`] };
  }
  const misses = run.error ? [`the run broke: ${run.error}`] : run.score.misses.map(({ why }) => why);
  if (misses.length === 0 && !signal.aborted) misses.push(...(await saveIfItReplays(run, options)));
  return { right: misses.length === 0, seconds: run.seconds, misses };
}

/** An old recording is replaced only by a new one that really plays. Returns what is wrong with the replay. */
async function saveIfItReplays(run: ScoredRun, options: RecordOptions): Promise<string[]> {
  const { gateway, model, effort, source, expected, lang, dir } = options;
  const recording: Recording = {
    ticketId: expected.ticketId,
    lang,
    model: model.name,
    effort,
    source,
    recordedAt: new Date().toISOString(),
    turns: run.investigation.turns,
  };
  const fileName = `${recording.ticketId}.${lang}.json`;
  const trialDir = mkdtempSync(join(tmpdir(), 'stuck-payments-'));
  try {
    writeJson(join(trialDir, fileName), recording);
    const replay = await investigateAndScore({
      gateway,
      model: createRecordedModel({ dir: trialDir }),
      expected,
      lang,
    });
    if (!sameResult(run.investigation.events, replay.investigation.events)) {
      const why = replay.score.misses.map((miss) => miss.why).join('; ') || 'the steps or the checks differ';
      return [`the recording does not replay to the same result: ${why}`];
    }
  } finally {
    rmSync(trialDir, { recursive: true });
  }
  writeJson(join(dir, fileName), recording);
  return [];
}

/** The same steps, the same checks and the same verdict. Times and random ids may differ. */
export function sameResult(a: readonly RunEvent[], b: readonly RunEvent[]): boolean {
  return isDeepStrictEqual(outline(a), outline(b));
}

function outline(events: readonly RunEvent[]) {
  return {
    steps: events.flatMap((event) =>
      event.type === 'step' ? [{ tool: event.tool, input: event.input, ok: event.ok }] : [],
    ),
    checks: events.flatMap((event) => (event.type === 'check' ? [{ check: event.check, ok: event.ok }] : [])),
    verdict: verdictOf(events),
  };
}
