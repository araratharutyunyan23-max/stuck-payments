// What the runner, the recorder and the tests share: a private shop for one run, the choice of a model
// and a small pool for parallel work.

import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { investigate } from '../server/agent/loop.ts';
import { createAnthropicModel, type Effort } from '../server/agent/models/anthropic.ts';
import { createClaudeCliModel } from '../server/agent/models/claudeCli.ts';
import { createDemoClock } from '../server/clock.ts';
import type { Gateway, Investigation, Model, Shop } from '../server/contract.ts';
import { createShop } from '../server/shop.ts';
import type { Lang, Verdict } from '../shared/types.ts';
import type { EvalCase } from './cases.ts';
import { type Score, score, verdictOf } from './score.ts';
import { setOf } from './sets.ts';

export type LiveVia = 'cli' | 'anthropic';

export const RECORDINGS_DIR = fileURLToPath(new URL('../recordings/', import.meta.url));

export function createLiveModel(via: LiveVia, model: string, effort: Effort): Model {
  return via === 'cli' ? createClaudeCliModel({ model, effort }) : createAnthropicModel({ model, effort });
}

/** One run gets its own copy of the data that the ticket belongs to, so runs cannot disturb each other. */
export async function withFreshShop<T>(
  gateway: Gateway,
  ticketId: string,
  use: (shop: Shop) => Promise<T>,
): Promise<T> {
  const { ourSide, demoPay } = setOf(ticketId);
  const merchantId = randomUUID();
  gateway.seedMerchant(merchantId, demoPay());
  const shop = createShop({ merchantId, clock: createDemoClock(), gateway, data: ourSide() });
  try {
    return await use(shop);
  } finally {
    shop.close();
    gateway.dropMerchant(merchantId);
  }
}

export interface ScoredRun {
  investigation: Investigation;
  verdict: Verdict | null;
  score: Score;
  seconds: number;
  /** What the model's API or our own code said when it broke. The run itself shows only a general message. */
  error: string | null;
}

export async function investigateAndScore(options: {
  gateway: Gateway;
  model: Model;
  expected: EvalCase;
  lang: Lang;
  signal?: AbortSignal;
}): Promise<ScoredRun> {
  const { gateway, model, expected, lang, signal } = options;
  return withFreshShop(gateway, expected.ticketId, async (shop) => {
    const startedAt = performance.now();
    let error: string | null = null;
    const investigation = await investigate({
      shop,
      model,
      ticketId: expected.ticketId,
      lang,
      runId: randomUUID(),
      onEvent: () => {},
      onError: (cause) => {
        error = messageOf(cause);
      },
      ...(signal && { signal }),
    });
    return {
      investigation,
      verdict: verdictOf(investigation.events),
      score: score(expected, investigation.events, shop.otherPeople(expected.ticketId)),
      seconds: secondsSince(startedAt),
      error,
    };
  });
}

/** @param startedAt from performance.now() */
export function secondsSince(startedAt: number): number {
  return Math.round((performance.now() - startedAt) / 10) / 100;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Runs `work` for every item, at most `limit` at a time. Stops taking new items after an abort. */
export async function inParallel<T>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  const queue = [...items];
  const worker = async () => {
    while (!signal?.aborted) {
      const item = queue.shift();
      if (item === undefined) return;
      await work(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
