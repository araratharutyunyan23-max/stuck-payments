// Starts the real app on a free local port. Only the shop, DemoPay and the model are replaced.

import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ModelSource } from '../../server/agent/models/index.ts';
import { type AppParts, createApp } from '../../server/app.ts';
import type { ShopOptions } from '../../server/contract.ts';
import { Limits } from '../../server/limits.ts';
import { Sandboxes } from '../../server/sandbox.ts';
import type { RunEvent } from '../../shared/types.ts';
import {
  type FakeShop,
  fakeShop,
  finish,
  type RunTool,
  readEverything,
  scriptedModel,
} from '../agent/fakes.ts';

export interface ApiOptions extends Partial<Pick<AppParts, 'web' | 'config' | 'evals'>> {
  runTool?: RunTool;
  models?: ModelSource;
  liveRunsPerDay?: number | null;
}

const happyModel: ModelSource = {
  source: 'live',
  name: 'scripted',
  recordedAt: null,
  forTicket: () => scriptedModel([readEverything, finish()]),
};
const config = { production: false, trustProxy: false, repoUrl: null } as const;
const DEMO_NOW = new Date('2026-12-23T15:10:00Z');

export async function startApi(options: ApiOptions = {}) {
  const shops: FakeShop[] = [];
  const merchants = new Set<string>();
  const errors: unknown[] = [];
  const onError = (error: unknown) => void errors.push(error);
  const createClock = () => ({ now: () => DEMO_NOW });

  const sandboxes = new Sandboxes({
    gateway: {
      url: 'http://127.0.0.1:1',
      secret: 'secret',
      seedMerchant: (id) => void merchants.add(id),
      dropMerchant: (id) => void merchants.delete(id),
    },
    createShop: ({ merchantId }: ShopOptions) => {
      if (!merchants.has(merchantId)) throw new Error('The merchant has to exist before the shop');
      const shop = fakeShop(options.runTool && { runTool: options.runTool });
      shops.push(shop);
      return shop;
    },
    createClock,
    onError,
  });
  const app = createApp({
    config,
    evals: [],
    web: (_req, _res, next) => next(),
    models: happyModel,
    ...options,
    sandboxes,
    createClock,
    onError,
    contentSecurityPolicy: true,
    limits: new Limits(options.liveRunsPerDay ?? null),
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    url,
    shops,
    merchants,
    errors,
    sandboxes,
    visitor: () => new Visitor(url),
    async close() {
      sandboxes.closeAll();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
export type Api = Awaited<ReturnType<typeof startApi>>;

/** A browser with a cookie. */
export class Visitor {
  cookie = '';
  readonly #url: string;

  constructor(url: string) {
    this.#url = url;
  }

  async get(path: string, headers: Record<string, string> = {}): Promise<Response> {
    return this.#keepCookie(await fetch(this.#url + path, { headers: { cookie: this.cookie, ...headers } }));
  }

  async post(path: string, body: unknown = {}, headers: Record<string, string> = {}): Promise<Response> {
    const response = await fetch(this.#url + path, {
      method: 'POST',
      headers: { cookie: this.cookie, origin: this.#url, 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return this.#keepCookie(response);
  }

  async startRun(): Promise<string> {
    const response = await this.post('/api/tickets/T-1/runs', { lang: 'en' });
    if (response.status !== 201) throw new Error(`The run did not start: ${await response.text()}`);
    return (await response.json()).runId;
  }

  /** Reads the stream until the server ends it. */
  async watch(
    runId: string,
    headers: Record<string, string> = {},
  ): Promise<{ id: number; event: RunEvent }[]> {
    return parseEvents(await (await this.get(`/api/runs/${runId}/events`, headers)).text());
  }

  #keepCookie(response: Response): Response {
    this.cookie = response.headers.get('set-cookie')?.split(';')[0] ?? this.cookie;
    return response;
  }
}

function parseEvents(stream: string): { id: number; event: RunEvent }[] {
  return [...stream.matchAll(/^id: (\d+)\ndata: (.+)\n\n/gm)].map(([, id, data]) => ({
    id: Number(id),
    event: JSON.parse(data ?? ''),
  }));
}
