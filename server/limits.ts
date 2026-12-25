// How many investigations and copies of the demo may start. Counted in memory: a restart of the server forgets everything.

import type { Localized } from '../shared/types.ts';

const HOUR = 60 * 60 * 1000;

const RUNS_PER_SANDBOX = { max: 30, windowMs: HOUR };
const RUNS_PER_IP = { max: 60, windowMs: HOUR };
const SANDBOXES_PER_IP = { max: 60, windowMs: HOUR };

/** Counts events of the last `windowMs` for every key. */
class SlidingWindow {
  readonly #max: number;
  readonly #windowMs: number;
  readonly #times = new Map<string, number[]>();

  constructor({ max, windowMs }: { max: number; windowMs: number }) {
    this.#max = max;
    this.#windowMs = windowMs;
  }

  /** 0 if one more is allowed now, otherwise how long to wait. */
  waitMs(key: string, now: number): number {
    const recent = this.#recent(key, now);
    if (recent.length < this.#max) return 0;
    return (recent.at(-this.#max) ?? now) + this.#windowMs - now;
  }

  add(key: string, now: number): void {
    for (const other of this.#times.keys()) this.#recent(other, now);
    this.#times.set(key, [...this.#recent(key, now), now]);
  }

  #recent(key: string, now: number): number[] {
    const recent = (this.#times.get(key) ?? []).filter((time) => time > now - this.#windowMs);
    if (recent.length > 0) this.#times.set(key, recent);
    else this.#times.delete(key);
    return recent;
  }
}

export type Permission = { ok: true } | { ok: false; retryAfterSeconds: number; message: Localized };

export class Limits {
  readonly #bySandbox = new SlidingWindow(RUNS_PER_SANDBOX);
  readonly #byIp = new SlidingWindow(RUNS_PER_IP);
  readonly #sandboxesByIp = new SlidingWindow(SANDBOXES_PER_IP);
  readonly #live: SlidingWindow | null;

  /** @param liveRunsPerDay for the whole server, null when nothing is paid for because runs are recorded */
  constructor(liveRunsPerDay: number | null) {
    this.#live =
      liveRunsPerDay === null ? null : new SlidingWindow({ max: liveRunsPerDay, windowMs: 24 * HOUR });
  }

  /** A script without cookies gets a new sandbox with every request, and there is room only for 200. */
  takeSandbox(ip: string, now = Date.now()): Permission {
    const network = networkOf(ip);
    const wait = this.#sandboxesByIp.waitMs(network, now);
    if (wait > 0) return refuse(wait, tooManySandboxes(wait));
    this.#sandboxesByIp.add(network, now);
    return { ok: true };
  }

  /** Counts the run only if every limit allows it. */
  takeRun(sandboxId: string, ip: string, now = Date.now()): Permission {
    const live = this.#live?.waitMs('all', now) ?? 0;
    if (live > 0) return refuse(live, LIVE_LIMIT_REACHED);

    const network = networkOf(ip);
    const own = Math.max(this.#bySandbox.waitMs(sandboxId, now), this.#byIp.waitMs(network, now));
    if (own > 0) return refuse(own, tooManyRuns(own));

    this.#live?.add('all', now);
    this.#bySandbox.add(sandboxId, now);
    this.#byIp.add(network, now);
    return { ok: true };
  }
}

/** One home gets a whole /64 of IPv6 addresses, so only the first four of the eight groups count. */
function networkOf(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip; // IPv4, also when it is written as ::ffff:203.0.113.7
  const [start = '', end] = ip.split('::');
  const first = start.split(':').filter(Boolean);
  const last = end?.split(':').filter(Boolean) ?? [];
  const zeros = Array.from({ length: Math.max(0, 8 - first.length - last.length) }, () => '0');
  return [...first, ...zeros, ...last].slice(0, 4).join(':');
}

function refuse(waitMs: number, message: Localized): Permission {
  return { ok: false, retryAfterSeconds: Math.ceil(waitMs / 1000), message };
}

const LIVE_LIMIT_REACHED: Localized = {
  en: 'The daily limit of runs with a live model is used up. Please try again later.',
  ru: 'Дневной лимит запусков с живой моделью исчерпан. Попробуйте, пожалуйста, позже.',
};

function tooManyRuns(waitMs: number): Localized {
  const minutes = Math.ceil(waitMs / 60_000);
  return {
    en: `Too many investigations in the last hour. The next one can start in ${minutes} min.`,
    ru: `За последний час было слишком много проверок. Следующую можно начать через ${minutes} мин.`,
  };
}

function tooManySandboxes(waitMs: number): Localized {
  const minutes = Math.ceil(waitMs / 60_000);
  return {
    en: `Too many copies of the demo were opened from your network in the last hour. Please come back in ${minutes} min.`,
    ru: `За последний час из вашей сети открыли слишком много копий демо. Вернитесь, пожалуйста, через ${minutes} мин.`,
  };
}
