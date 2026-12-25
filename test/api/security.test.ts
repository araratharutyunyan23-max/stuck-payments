import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { builtWebApp } from '../../server/app.ts';
import { SANDBOX_LIFE_MS } from '../../server/sandbox.ts';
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

const codeOf = async (response: Response) => (await response.json()).error.code;

describe('a request that changes something', () => {
  it.each([
    ['from another site', { origin: 'https://evil.example' }],
    ['from the same host on another port', { origin: 'http://127.0.0.1:1' }],
    ['from a sandboxed frame', { origin: 'null' }],
    [
      'from another site with a friendly header',
      { origin: 'https://evil.example', 'sec-fetch-site': 'same-origin' },
    ],
  ])('is refused %s', async (_name, headers) => {
    const visitor = await start();
    const response = await visitor.post('/api/reset', {}, headers);
    expect(response.status).toBe(403);
    expect(await codeOf(response)).toBe('foreign_origin');
    expect(api.sandboxes.size).toBe(0);
  });

  it('without Origin needs the word of the browser that it is the same site', async () => {
    await start();
    const post = (headers: Record<string, string>) =>
      fetch(`${api.url}/api/reset`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: '{}',
      });
    expect((await post({})).status).toBe(403);
    expect((await post({ 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await post({ 'sec-fetch-site': 'same-origin' })).status).toBe(200);
  });

  it.each(['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', ''])(
    'is refused with the content type "%s"',
    async (type) => {
      const visitor = await start();
      const response = await visitor.post('/api/reset', '{}', { 'content-type': type });
      expect(response.status).toBe(415);
    },
  );

  it('is refused when it is larger than 10 KB or is not JSON', async () => {
    const visitor = await start();
    const large = await visitor.post('/api/tickets/T-1/runs', { lang: 'en', more: 'x'.repeat(10_300) });
    expect(large.status).toBe(413);
    const broken = await visitor.post('/api/tickets/T-1/runs', '{"lang":');
    expect(broken.status).toBe(400);
    expect(JSON.stringify(await broken.json())).not.toContain('SyntaxError');
    expect(api.errors).toEqual([]);
  });

  it.each([{}, { lang: 'de' }, { lang: ['en'] }, []])('needs a known language, not %j', async (body) => {
    const visitor = await start();
    const response = await visitor.post('/api/tickets/T-1/runs', body);
    expect(response.status).toBe(400);
  });
});

describe('a sandbox', () => {
  it('belongs to a cookie that scripts cannot read', async () => {
    const visitor = await start();
    const cookie = (await visitor.get('/api/tickets')).headers.get('set-cookie');
    expect(cookie).toMatch(/^sandbox=[\w-]{32}; Max-Age=3600; Path=\/;.* HttpOnly; SameSite=Lax$/);
  });

  it('has a cookie for https only in production', async () => {
    const visitor = await start({ config: { production: true, trustProxy: false, repoUrl: null } });
    expect((await visitor.get('/api/tickets')).headers.get('set-cookie')).toContain('Secure');
  });

  it('is kept between requests, and its id cannot be chosen by a visitor', async () => {
    const visitor = await start();
    await visitor.get('/api/tickets');
    const { cookie } = visitor;
    await visitor.get('/api/tickets/T-1');
    expect(visitor.cookie).toBe(cookie);
    expect(api.sandboxes.size).toBe(1);

    const attacker = api.visitor();
    attacker.cookie = 'sandbox=chosen';
    await attacker.get('/api/tickets');
    expect(attacker.cookie).not.toBe('sandbox=chosen');
  });

  it('is not opened by /api/meta', async () => {
    const visitor = await start();
    expect(await (await visitor.get('/api/meta')).json()).toEqual({
      source: 'live',
      model: 'scripted',
      recordedAt: null,
      evals: [],
      repoUrl: null,
      activeRun: null,
      demoNow: '2026-12-23T15:10:00.000Z',
    });
    expect(api.sandboxes.size).toBe(0);
  });

  it('lives for an hour after the last request', async () => {
    const visitor = await start();
    await visitor.get('/api/tickets');
    const now = vi.spyOn(Date, 'now');
    const openedAt = Date.now();

    now.mockReturnValue(openedAt + SANDBOX_LIFE_MS - 1000);
    await visitor.get('/api/tickets');
    now.mockReturnValue(openedAt + 2 * SANDBOX_LIFE_MS - 2000);
    await visitor.get('/api/tickets');
    expect(api.shops).toHaveLength(1);

    now.mockReturnValue(openedAt + 4 * SANDBOX_LIFE_MS);
    await visitor.get('/api/tickets');
    expect(api.shops.map((shop) => shop.closed)).toEqual([true, false]);
    expect(api.merchants.size).toBe(1);
  });

  it('gives its place to a new one when there are 200, the one used longest ago goes first', async () => {
    const first = await start({ config: { production: false, trustProxy: 1, repoUrl: null } });
    const openFrom = (address: number) =>
      api.visitor().get('/api/tickets', { 'x-forwarded-for': `10.0.0.${address}` });
    await first.get('/api/tickets');
    for (let count = 2; count <= 200; count++) await openFrom(count);
    await first.get('/api/tickets');
    await openFrom(201);

    expect(api.sandboxes.size).toBe(200);
    expect(api.merchants.size).toBe(200);
    expect(api.shops.flatMap((shop, index) => (shop.closed ? [index] : []))).toEqual([1]);
  });
});

describe('a script without cookies', () => {
  it('cannot open more than 60 sandboxes an hour, a visitor who has one goes on', async () => {
    const visitor = await start();
    await visitor.get('/api/tickets');
    for (let count = 2; count <= 60; count++) await api.visitor().get('/api/tickets');

    const refused = await api.visitor().get('/api/tickets');
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(3500);
    expect(await codeOf(refused)).toBe('too_many_sandboxes');
    expect(api.sandboxes.size).toBe(60);
    expect((await visitor.get('/api/tickets')).status).toBe(200);
  });

  it('cannot go around it by starting over again and again', async () => {
    const visitor = await start();
    await visitor.get('/api/tickets');
    for (let count = 2; count <= 60; count++) {
      expect((await visitor.post('/api/reset')).status).toBe(200);
    }
    const refused = await visitor.post('/api/reset');
    expect(refused.status).toBe(429);
    expect(await codeOf(refused)).toBe('too_many_sandboxes');
    expect(api.shops).toHaveLength(60);
    expect(api.shops.at(-1)?.closed).toBe(false); // the copy that the visitor has stays
  });

  it.each([
    ['the addresses of one /64 network of IPv6', '2001:db8:0:7::1', '2001:db8::7:a:b:c:d', 429],
    ['the next network', '2001:db8:0:7::1', '2001:db8:0:8::1', 200],
    ['two addresses of IPv4', '::ffff:203.0.113.7', '::ffff:203.0.113.8', 200],
  ])('counts %s', async (_, first, second, status) => {
    await start({ config: { production: false, trustProxy: 1, repoUrl: null } });
    const openFrom = (address: string) => api.visitor().get('/api/tickets', { 'x-forwarded-for': address });
    for (let count = 1; count <= 60; count++) await openFrom(first);
    expect((await openFrom(first)).status).toBe(429);
    expect((await openFrom(second)).status).toBe(status);
  });
});

describe('answers', () => {
  it('have headers that allow nothing from outside', async () => {
    const visitor = await start();
    const { headers } = await visitor.get('/healthz');
    const policy = headers.get('content-security-policy') ?? '';
    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toMatch(/unsafe|https?:|\*/);
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.has('x-powered-by')).toBe(false);
  });

  it.each(['/api/nothing', '/api/tickets/T-999', '/api/runs/x/events', '/nothing'])(
    '%s is 404',
    async (path) => {
      const visitor = await start();
      const response = await visitor.get(path);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        error: { code: 'not_found', message: { en: expect.any(String), ru: expect.any(String) } },
      });
    },
  );

  it('to an unexpected error have no details', async () => {
    const visitor = await start();
    await visitor.get('/api/tickets');
    const [shop] = api.shops;
    if (shop)
      shop.listTickets = () => {
        throw new Error('SELECT * FROM secrets');
      };
    const response = await visitor.get('/api/tickets');
    expect(response.status).toBe(500);
    expect(await response.text()).not.toMatch(/SELECT|\.ts/);
    expect(api.errors).toHaveLength(1);
  });
});

describe('the built page', () => {
  it('is always asked for again, its hashed files never', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stuck-payments-test-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Page</title>');
    writeFileSync(join(dir, 'assets/index-1a2b3c.js'), 'export {};');
    const visitor = await start({ web: builtWebApp(dir) });

    const page = await visitor.get('/');
    expect(await page.text()).toContain('<title>Page</title>');
    expect(page.headers.get('cache-control')).toBe('no-cache');
    const script = await visitor.get('/assets/index-1a2b3c.js');
    expect(script.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect((await visitor.get('/assets/old.js')).status).toBe(404);
    expect((await visitor.get('/..%2f..%2fetc%2fpasswd')).status).toBe(404);
    rmSync(dir, { recursive: true });
  });
});
