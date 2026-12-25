import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModelSource } from '../../server/agent/models/index.ts';
import type { RunEvent } from '../../shared/types.ts';
import { finish, readEverything, scriptedModel, TOOL_RESULTS, typesOf } from '../agent/fakes.ts';
import { type Api, type ApiOptions, startApi } from './api.ts';

let api: Api;
const start = async (options?: ApiOptions) => {
  api = await startApi(options);
  return api.visitor();
};
afterEach(async () => {
  vi.restoreAllMocks();
  await api.close();
});

const eventsOf = (seen: { event: RunEvent }[]) => seen.map(({ event }) => event);
const codeOf = async (response: Response) => (await response.json()).error.code;

/** Tools wait until the test lets them go. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    open,
    opened,
    runTool: async (_id: string, tool: keyof typeof TOOL_RESULTS) => {
      await opened;
      return TOOL_RESULTS[tool];
    },
  };
}

describe('a run', () => {
  it('streams its events with their index and ends after the verdict', async () => {
    const visitor = await start();
    const response = await visitor.get(`/api/runs/${await visitor.startRun()}/events`);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(response.headers.get('x-accel-buffering')).toBe('no');
    await response.text();

    const seen = await visitor.watch(await visitor.startRun());
    expect(seen.map(({ id }) => id)).toEqual(seen.map((_, index) => index));
    expect(typesOf(eventsOf(seen))).toEqual([
      'started',
      'step',
      'step',
      'step',
      'step',
      'check',
      'check',
      'check',
      'verdict',
    ]);
  });

  it('goes on without a browser and is there after a reload', async () => {
    const visitor = await start();
    await visitor.startRun();
    await vi.waitFor(async () => {
      const ticket = await (await visitor.get('/api/tickets/T-1')).json();
      expect(ticket.state).toBe('investigated');
      expect(ticket.run.at(-1).type).toBe('verdict');
    });
  });

  it('continues after a lost connection from the last event that arrived', async () => {
    const { open, runTool } = gate();
    const visitor = await start({ runTool });
    const runId = await visitor.startRun();

    const lost = new AbortController();
    const first = await fetch(`${api.url}/api/runs/${runId}/events`, {
      headers: { cookie: visitor.cookie },
      signal: lost.signal,
    });
    const chunk = await first.body?.getReader().read();
    expect(new TextDecoder().decode(chunk?.value)).toContain('id: 0\n');
    lost.abort();
    open();

    const rest = await visitor.watch(runId, { 'last-event-id': '0' });
    expect(rest.map(({ id }) => id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('answers 204 when there is nothing more to send, so that the browser stops reconnecting', async () => {
    const visitor = await start();
    const runId = await visitor.startRun();
    const last = (await visitor.watch(runId)).at(-1)?.id;
    const again = await visitor.get(`/api/runs/${runId}/events`, { 'last-event-id': String(last) });
    expect(again.status).toBe(204);
    expect(await visitor.watch(runId, { 'last-event-id': 'nonsense' })).toHaveLength(9);
  });

  it('sends a heartbeat while nothing happens', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const visitor = await start({ runTool: () => new Promise(() => {}) });
    const response = await visitor.get(`/api/runs/${await visitor.startRun()}/events`);
    const reader = response.body?.getReader();
    await reader?.read();
    vi.advanceTimersByTime(15_000);
    expect(new TextDecoder().decode((await reader?.read())?.value)).toBe(': still here\n\n');
    await reader?.cancel();
    vi.useRealTimers();
  });

  it('cannot be started twice at the same time', async () => {
    const { open, runTool } = gate();
    const visitor = await start({ runTool });
    const runId = await visitor.startRun();
    const second = await visitor.post('/api/tickets/T-1/runs', { lang: 'en' });
    expect(second.status).toBe(409);
    expect(await codeOf(second)).toBe('run_is_active');

    open();
    expect(eventsOf(await visitor.watch(runId)).at(-1)?.type).toBe('verdict');
    await visitor.startRun();
  });

  it('is named in /api/meta while it goes on, so that a reloaded page finds it', async () => {
    const { open, runTool } = gate();
    const visitor = await start({ runTool });
    const activeRun = async () => (await (await visitor.get('/api/meta')).json()).activeRun;
    const runId = await visitor.startRun();
    expect(await activeRun()).toEqual({ runId, ticketId: 'T-1', lang: 'en' });

    open();
    await visitor.watch(runId);
    await vi.waitFor(async () => expect(await activeRun()).toBeNull());
  });

  it('does not start without a recording, and the answer names the tickets that have one', async () => {
    const onlyEnglish: ModelSource = {
      source: 'recorded',
      name: 'some model',
      recordedAt: null,
      forTicket: (_ticketId, lang) => (lang === 'en' ? scriptedModel([]) : null),
    };
    const visitor = await start({ models: onlyEnglish });
    const response = await visitor.post('/api/tickets/T-1/runs', { lang: 'ru' });
    expect(response.status).toBe(503);
    expect((await response.json()).error).toMatchObject({
      code: 'no_recording',
      message: { en: expect.stringContaining('T-1.'), ru: expect.stringContaining('Других записей') },
    });
  });

  it('tells the visitor nothing about an error inside, only the server log', async () => {
    const visitor = await start({ runTool: () => Promise.reject(new Error('password=hunter2')) });
    const seen = await visitor.watch(await visitor.startRun());
    expect(seen.at(-1)?.event).toMatchObject({ type: 'failed', reason: 'internal_error' });
    expect(JSON.stringify(seen)).not.toContain('hunter2');
    expect(api.errors).toEqual([expect.objectContaining({ message: 'password=hunter2' })]);
  });
});

describe('start over', () => {
  it('cancels the active run, closes the shop and gives a fresh one', async () => {
    const visitor = await start({ runTool: () => new Promise(() => {}) });
    const watching = visitor.watch(await visitor.startRun());
    await vi.waitFor(() => expect(api.shops[0]?.toolCalls.length).toBeGreaterThan(0));
    const [oldMerchant] = api.merchants;

    expect((await visitor.post('/api/reset')).status).toBe(200);
    expect(eventsOf(await watching).at(-1)).toMatchObject({ type: 'failed', reason: 'cancelled' });
    expect(api.shops.map((shop) => shop.closed)).toEqual([true, false]);
    expect([...api.merchants]).toEqual([expect.not.stringMatching(oldMerchant ?? '')]);
    expect(await (await visitor.get('/api/tickets/T-1')).json()).toMatchObject({ state: 'new', run: null });
    expect(api.errors).toEqual([]);
    await visitor.startRun();
  });
});

describe('a decision', () => {
  async function investigated(options?: ApiOptions) {
    const visitor = await start(options);
    const events = eventsOf(await visitor.watch(await visitor.startRun()));
    const last = events.at(-1);
    if (last?.type !== 'verdict' || !last.proposal) throw new Error('There has to be a proposal');
    return { visitor, id: last.proposal.id };
  }

  it('is applied once, however often it is confirmed', async () => {
    const { visitor, id } = await investigated();
    const answers = await Promise.all([1, 2].map(() => visitor.post(`/api/proposals/${id}/confirm`)));
    for (const answer of answers) expect(await answer.json()).toMatchObject({ id, state: 'applied' });

    const ticket = await (await visitor.get('/api/tickets/T-1')).json();
    expect(ticket).toMatchObject({ state: 'fixed' });
    expect(ticket.run.at(-1).proposal.state).toBe('applied');
  });

  it('closes the ticket for new investigations until the visitor starts over', async () => {
    const { visitor, id } = await investigated();
    await visitor.post(`/api/proposals/${id}/confirm`);
    const again = await visitor.post('/api/tickets/T-1/runs', { lang: 'en' });
    expect(again.status).toBe(409);
    expect(await codeOf(again)).toBe('ticket_is_fixed');
    await visitor.post('/api/reset');
    expect(await (await visitor.get('/api/tickets/T-1')).json()).toMatchObject({ state: 'new', run: null });
    await visitor.startRun();
  });

  it('comes too late when a new investigation has started', async () => {
    const { visitor, id } = await investigated();
    await visitor.startRun();
    const late = await visitor.post(`/api/proposals/${id}/confirm`);
    expect(await late.json()).toMatchObject({ id, state: 'blocked' });
  });

  it('is still possible when the new investigation was not allowed to start', async () => {
    const { visitor, id } = await investigated({ liveRunsPerDay: 1 });
    expect((await visitor.post('/api/tickets/T-1/runs', { lang: 'en' })).status).toBe(429);
    const confirmed = await visitor.post(`/api/proposals/${id}/confirm`);
    expect(await confirmed.json()).toMatchObject({ state: 'applied' });
  });

  it('that nobody knows the result of keeps the ticket from a new investigation', async () => {
    const { visitor } = await investigated();
    const why = { en: 'We do not know yet.', ru: 'Пока неизвестно.' };
    for (const shop of api.shops) shop.replaceProposals = () => why;
    const response = await visitor.post('/api/tickets/T-1/runs', { lang: 'en' });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: { code: 'refund_not_known', message: why } });
    expect((await (await visitor.get('/api/meta')).json()).activeRun).toBeNull();
  });

  it('is gone with the old copy when the visitor starts over in the middle of it', async () => {
    const { visitor, id } = await investigated();
    const { open, opened } = gate();
    const [shop] = api.shops;
    if (!shop) throw new Error('There has to be a shop');
    const asked = new Promise<void>((resolve) => {
      shop.confirm = async () => {
        resolve();
        await opened;
        throw new TypeError('The database connection is not open');
      };
    });
    const confirming = visitor.post(`/api/proposals/${id}/confirm`);
    await asked;
    await visitor.post('/api/reset');
    open();
    expect((await confirming).status).toBe(404);
    expect(api.errors).toEqual([]);
  });

  it('can be a rejection', async () => {
    const { visitor, id } = await investigated();
    expect(await (await visitor.post(`/api/proposals/${id}/reject`)).json()).toMatchObject({
      state: 'rejected',
    });
  });

  it('does not work from another sandbox, and neither does the stream', async () => {
    const { visitor, id } = await investigated();
    const runId = await visitor.startRun();
    const stranger = api.visitor();
    await stranger.get('/api/tickets');

    expect((await stranger.post(`/api/proposals/${id}/confirm`)).status).toBe(404);
    expect((await stranger.post(`/api/proposals/${id}/reject`)).status).toBe(404);
    expect((await stranger.get(`/api/runs/${runId}/events`)).status).toBe(404);
    expect(await (await stranger.get('/api/tickets/T-1')).json()).toMatchObject({ state: 'new', run: null });
  });
});

describe('limits', () => {
  const failing: ModelSource = {
    source: 'live',
    name: 'scripted',
    recordedAt: null,
    forTicket: () => scriptedModel([readEverything, finish({ paymentId: 'p_1' })]),
  };

  async function runAndWait(visitor: Awaited<ReturnType<typeof start>>, headers = {}) {
    const response = await visitor.post('/api/tickets/T-1/runs', { lang: 'en' }, headers);
    if (response.ok) await visitor.watch((await response.clone().json()).runId);
    return response;
  }

  it('30 runs an hour for a sandbox, also after starting over', async () => {
    const visitor = await start({ models: failing });
    for (let run = 1; run <= 30; run++) expect((await runAndWait(visitor)).status).toBe(201);
    await visitor.post('/api/reset');

    const refused = await runAndWait(visitor);
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(3500);
    const { error } = await refused.json();
    expect(error).toMatchObject({ code: 'too_many_runs', message: { ru: expect.stringMatching(/\d+ мин/) } });
  });

  /** Two runs for each visitor: an address may not open 60 sandboxes in an hour. */
  async function runTwiceFrom(address: (visitor: number) => string, visitors: number) {
    const statuses: number[] = [];
    for (let count = 1; count <= visitors; count++) {
      const visitor = api.visitor();
      const headers = { 'x-forwarded-for': address(count) };
      statuses.push((await runAndWait(visitor, headers)).status, (await runAndWait(visitor, headers)).status);
    }
    return statuses;
  }

  it('60 runs an hour for an address, however many sandboxes it opens', async () => {
    await start();
    expect(await runTwiceFrom(() => '', 30)).toEqual(Array.from({ length: 60 }, () => 201));
    expect((await runAndWait(api.visitor())).status).toBe(429);
  });

  it('a visitor cannot choose their address, a known proxy can', async () => {
    const from = (ip: string) => ({ 'x-forwarded-for': ip });
    await start();
    await runTwiceFrom((visitor) => `10.0.0.${visitor}`, 30);
    expect((await runAndWait(api.visitor(), from('10.0.0.99'))).status).toBe(429);
    await api.close();

    await start({ config: { production: false, trustProxy: 1, repoUrl: null } });
    await runTwiceFrom(() => '10.0.0.1', 30);
    expect((await runAndWait(api.visitor(), from('10.0.0.1'))).status).toBe(429);
    expect((await runAndWait(api.visitor(), from('10.0.0.2'))).status).toBe(201);
  });

  it('a live model has a limit for the whole server', async () => {
    await start({ liveRunsPerDay: 2 });
    expect((await runAndWait(api.visitor())).status).toBe(201);
    expect((await runAndWait(api.visitor())).status).toBe(201);
    expect((await runAndWait(api.visitor())).status).toBe(429);
  });
});
