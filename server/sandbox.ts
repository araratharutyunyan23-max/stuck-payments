// One private copy of the demo per visitor, together with the investigations that run in it.

import { randomBytes, randomUUID } from 'node:crypto';
import type { ActiveRun, Lang, RunEvent } from '../shared/types.ts';
import { investigate } from './agent/loop.ts';
import type { Clock, Gateway, Model, Shop, ShopOptions } from './contract.ts';

export const SANDBOX_LIFE_MS = 60 * 60 * 1000;
const MAX_SANDBOXES = 200;

export interface SandboxParts {
  gateway: Pick<Gateway, 'url' | 'secret' | 'seedMerchant' | 'dropMerchant'>;
  createShop(options: ShopOptions): Shop;
  createClock(): Clock;
  onError(error: unknown): void;
}

/** An investigation that goes on even if nobody is watching. */
export class Run {
  readonly id = randomUUID();
  readonly ticketId: string;
  readonly lang: Lang;
  readonly events: RunEvent[] = [];
  readonly #controller = new AbortController();
  readonly #watchers = new Set<() => void>();

  constructor(ticketId: string, lang: Lang) {
    this.ticketId = ticketId;
    this.lang = lang;
  }

  get signal(): AbortSignal {
    return this.#controller.signal;
  }

  get finished(): boolean {
    const last = this.events.at(-1)?.type;
    return last === 'verdict' || last === 'failed';
  }

  add(event: RunEvent): void {
    this.events.push(event);
    for (const watcher of this.#watchers) watcher();
  }

  /** Calls the watcher after every new event. Returns how to stop. */
  watch(watcher: () => void): () => void {
    this.#watchers.add(watcher);
    return () => this.#watchers.delete(watcher);
  }

  cancel(): void {
    this.#controller.abort(new Error('The run was cancelled'));
  }
}

export class Sandbox {
  readonly id = randomBytes(24).toString('base64url');
  lastRequestAt = Date.now();

  readonly #parts: SandboxParts;
  #copy: { merchantId: string; shop: Shop };
  #activeRun: Run | null = null;
  readonly #lastRuns = new Map<string, Run>(); // by ticket

  constructor(parts: SandboxParts) {
    this.#parts = parts;
    this.#copy = this.#openCopy();
  }

  get shop(): Shop {
    return this.#copy.shop;
  }

  get activeRun(): ActiveRun | null {
    const run = this.#activeRun;
    return run && { runId: run.id, ticketId: run.ticketId, lang: run.lang };
  }

  startRun(ticketId: string, lang: Lang, model: Model): Run {
    const run = new Run(ticketId, lang);
    const { shop } = this;
    this.#activeRun = run;

    investigate({
      ...{ shop, model, ticketId, lang, runId: run.id, signal: run.signal },
      pace: model.source === 'recorded',
      onError: this.#parts.onError,
      onEvent: (event) => {
        // An older proposal can be confirmed while the ticket is investigated again. A fixed ticket stays fixed.
        if (event.type === 'verdict' && shop.ticket(ticketId)?.state !== 'fixed') {
          shop.setTicketState(ticketId, 'investigated');
        }
        run.add(event);
      },
    })
      .catch(this.#parts.onError)
      .finally(() => {
        if (this.#activeRun !== run) return; // the visitor has started over
        this.#activeRun = null;
        this.#lastRuns.set(ticketId, run);
      });
    return run;
  }

  findRun(id: string): Run | null {
    if (this.#activeRun?.id === id) return this.#activeRun;
    return [...this.#lastRuns.values()].find((run) => run.id === id) ?? null;
  }

  lastRun(ticketId: string): Run | null {
    return this.#lastRuns.get(ticketId) ?? null;
  }

  /** A saved verdict holds the proposal as it was then. The visitor may have decided since. */
  withCurrentProposal(event: RunEvent): RunEvent {
    if (event.type !== 'verdict' || !event.proposal) return event;
    return { ...event, proposal: this.shop.proposal(event.proposal.id) ?? event.proposal };
  }

  reset(): void {
    this.close();
    this.#lastRuns.clear();
    this.#copy = this.#openCopy();
  }

  close(): void {
    this.#activeRun?.cancel();
    this.#activeRun = null;
    this.#copy.shop.close();
    this.#parts.gateway.dropMerchant(this.#copy.merchantId);
  }

  /** Every copy is a new merchant for DemoPay: a late request of the old copy cannot touch the new one. */
  #openCopy(): { merchantId: string; shop: Shop } {
    const { gateway, createShop, createClock } = this.#parts;
    const merchantId = randomUUID();
    gateway.seedMerchant(merchantId);
    return { merchantId, shop: createShop({ merchantId, clock: createClock(), gateway }) };
  }
}

export class Sandboxes {
  readonly #parts: SandboxParts;
  /** The one that was used longest ago comes first. */
  readonly #byId = new Map<string, Sandbox>();
  readonly #sweeper: NodeJS.Timeout;

  constructor(parts: SandboxParts) {
    this.#parts = parts;
    this.#sweeper = setInterval(() => this.#closeExpired(), 60_000).unref();
  }

  get size(): number {
    return this.#byId.size;
  }

  /** An unknown id gives nothing: a visitor cannot choose the id of a sandbox. */
  find(id: string | undefined): Sandbox | null {
    this.#closeExpired();
    const sandbox = id === undefined ? undefined : this.#byId.get(id);
    if (!sandbox) return null;
    sandbox.lastRequestAt = Date.now();
    this.#byId.delete(sandbox.id);
    this.#byId.set(sandbox.id, sandbox);
    return sandbox;
  }

  create(): Sandbox {
    const [oldest] = this.#byId.values();
    if (oldest && this.#byId.size >= MAX_SANDBOXES) this.#close(oldest);
    const sandbox = new Sandbox(this.#parts);
    this.#byId.set(sandbox.id, sandbox);
    return sandbox;
  }

  closeAll(): void {
    clearInterval(this.#sweeper);
    for (const sandbox of this.#byId.values()) this.#close(sandbox);
  }

  #closeExpired(): void {
    const oldestAllowed = Date.now() - SANDBOX_LIFE_MS;
    for (const sandbox of this.#byId.values()) {
      if (sandbox.lastRequestAt > oldestAllowed) return;
      this.#close(sandbox);
    }
  }

  #close(sandbox: Sandbox): void {
    this.#byId.delete(sandbox.id);
    sandbox.close();
  }
}
