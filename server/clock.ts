import type { Clock } from './contract.ts';

const DEMO_START = Date.parse('2026-12-23T15:10:00.000Z');

/** Starts at DEMO_START and then runs at normal speed, whatever happens to the clock of the computer. */
export function createDemoClock(): Clock {
  const startedAt = performance.now();
  return { now: () => new Date(DEMO_START + performance.now() - startedAt) };
}

/** The one format of all stored times: UTC without milliseconds, so that they can be compared as text. */
export function isoTime(date: Date): string {
  return `${date.toISOString().slice(0, 19)}Z`;
}
