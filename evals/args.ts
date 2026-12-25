// Command line options that the runner and the recorder have in common.

import { EFFORTS, type Effort } from '../server/agent/models/anthropic.ts';
import type { Lang } from '../shared/types.ts';
import type { EvalCase } from './cases.ts';
import { SETS, type SetName, setOf, type TicketSet } from './sets.ts';

/** Shown to the person as it is, without a stack trace. */
export class UsageError extends Error {}

export const DEFAULT_MODEL = 'claude-opus-5-6';
export const DEFAULT_EFFORT = 'medium';

export const LANGS: readonly Lang[] = ['en', 'ru'];

const list = (value: string) => [...new Set(value.split(',').map((item) => item.trim()))].filter(Boolean);

export function parseSet(value: string): TicketSet {
  if (!Object.hasOwn(SETS, value)) {
    throw new UsageError(`--set accepts ${Object.keys(SETS).join(' and ')}, not ${value}.`);
  }
  return SETS[value as SetName];
}

export function parseCases(value: string | undefined, { name, cases }: TicketSet): readonly EvalCase[] {
  if (value === undefined) return cases;
  return list(value).map((id) => {
    const expected = cases.find(({ ticketId }) => ticketId === id);
    if (!expected) throw new UsageError(`There is no ticket ${id} in the set "${name}".`);
    return expected;
  });
}

/** From either set. */
export function caseFor(ticketId: string): EvalCase {
  return setOf(ticketId).cases.find((item) => item.ticketId === ticketId) as EvalCase;
}

export function parseLangs(value: string | undefined): readonly Lang[] {
  if (value === undefined) return LANGS;
  return list(value).map((item) => {
    const lang = LANGS.find((known) => known === item);
    if (!lang) throw new UsageError(`--lang accepts en and ru, not ${item}.`);
    return lang;
  });
}

/** The default is the one of the server, so the numbers are about what a visitor gets. */
export function parseEffort(value: string): Effort {
  const effort = EFFORTS.find((known) => known === value);
  if (!effort) throw new UsageError(`--effort accepts ${EFFORTS.join(', ')}, not ${value}.`);
  return effort;
}

export function parseCount(name: string, value: string): number {
  const count = Number(value);
  if (!Number.isInteger(count) || count < 1) {
    throw new UsageError(`--${name} has to be a whole number from 1.`);
  }
  return count;
}

/** Runs a command line program: a mistake in the options is explained, everything else keeps its stack. */
export async function runCommand(main: (signal: AbortSignal) => Promise<number>): Promise<void> {
  const interrupted = new AbortController();
  process.once('SIGINT', () => interrupted.abort());
  process.once('SIGTERM', () => interrupted.abort());
  try {
    process.exitCode = await main(interrupted.signal);
  } catch (error) {
    if (!isUsageError(error)) throw error;
    console.error(error.message);
    process.exitCode = 2;
  }
}

function isUsageError(error: unknown): error is Error {
  if (error instanceof UsageError) return true;
  return error instanceof Error && 'code' in error && String(error.code).startsWith('ERR_PARSE_ARGS');
}
