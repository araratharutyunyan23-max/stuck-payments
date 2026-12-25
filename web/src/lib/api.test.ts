import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, type Problem } from './api.ts';

const answer = (status: number, body: unknown) =>
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status }));

const problemOf = async (request: Promise<unknown>) =>
  request.then(
    () => null,
    (error: Problem) => error,
  );

afterEach(() => vi.unstubAllGlobals());

describe('failed requests', () => {
  it('keeps the text of the server', async () => {
    const message = { en: 'Too many', ru: 'Слишком много' };
    answer(429, { error: { code: 'too_many_runs', message } });
    expect(await problemOf(api.startRun('T-101', 'en'))).toMatchObject({ kind: 'refused', text: message });
  });

  it('takes an unknown id for an expired copy of the demo', async () => {
    answer(404, { error: { code: 'not_found', message: { en: 'Nothing', ru: 'Ничего' } } });
    expect(await problemOf(api.confirm('fix_1'))).toMatchObject({ kind: 'expired' });
  });

  it('knows a ticket without a recording from a broken server', async () => {
    const message = { en: 'No recording', ru: 'Записи нет' };
    answer(503, { error: { code: 'no_recording', message } });
    expect(await problemOf(api.startRun('T-101', 'en'))).toMatchObject({
      kind: 'not_recorded',
      text: message,
    });
  });

  it('survives an answer that is not JSON', async () => {
    vi.stubGlobal('fetch', async () => new Response('<h1>Bad gateway</h1>', { status: 502 }));
    expect(await problemOf(api.tickets())).toMatchObject({ kind: 'server', text: null });
  });

  it('knows that nobody answered', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    expect(await problemOf(api.meta())).toMatchObject({ kind: 'network' });
  });
});
