// Everything is real here except the model: the shop, DemoPay on its own port, the checks and the fixes.

import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { ModelSource } from '../../server/agent/models/index.ts';
import { createApp } from '../../server/app.ts';
import { createDemoClock } from '../../server/clock.ts';
import type { Gateway } from '../../server/contract.ts';
import { startGateway } from '../../server/gateway/index.ts';
import { Limits } from '../../server/limits.ts';
import { Sandboxes } from '../../server/sandbox.ts';
import { createShop } from '../../server/shop.ts';
import type { RunEvent, Verdict } from '../../shared/types.ts';
import { type ScriptedTurn, scriptedModel, typesOf } from '../agent/fakes.ts';
import { Visitor } from './api.ts';

let gateway: Gateway;
let url: string;
let script: ScriptedTurn[];
let stop: () => Promise<void>;
const errors: unknown[] = [];

beforeAll(async () => {
  gateway = await startGateway();
  const onError = (error: unknown) => void errors.push(error);
  const createClock = createDemoClock;
  const sandboxes = new Sandboxes({ gateway, createShop, createClock, onError });
  const models: ModelSource = {
    source: 'live',
    name: 'scripted',
    recordedAt: null,
    forTicket: () => scriptedModel(script),
  };
  const server = createServer(
    createApp({
      sandboxes,
      models,
      createClock,
      onError,
      evals: [],
      contentSecurityPolicy: true,
      config: { production: false, trustProxy: false, repoUrl: null },
      limits: new Limits(null),
      web: (_req, _res, next) => next(),
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  stop = async () => {
    sandboxes.closeAll();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await gateway.close();
  };
});
afterAll(() => stop());

const P = { paymentId: 'p_1101' };
const verdict: Verdict = {
  paymentId: 'p_1101',
  cause: 'webhook_lost',
  side: 'our_system',
  whatHappened: 'DemoPay took the money. Our server refused all four messages about it.',
  evidence: [{ ref: 'gateway:p_1101', why: 'DemoPay has the money' }],
  fix: { kind: 'mark_paid', paymentId: 'p_1101', reason: 'The money is there.' },
  reply: 'Hello Maria, your payment of 49.00 USD has arrived and your Team plan is active now.',
  alsoAffected: ['p_1131'],
  warning: null,
};

async function investigate(visitor: Visitor, ticketId: string): Promise<RunEvent[]> {
  const started = await visitor.post(`/api/tickets/${ticketId}/runs`, { lang: 'en' });
  const { runId } = await started.json();
  return (await visitor.watch(runId)).map(({ event }) => event);
}

it('a lost callback is found, confirmed once and stays fixed until the visitor starts over', async () => {
  script = [
    [['find_payments'], ['ask_gateway', P], ['get_delivery_attempts', P], ['find_same_symptom', P]],
    [['finish', { ...verdict }]],
  ];
  const visitor = new Visitor(url);
  const events = await investigate(visitor, 'T-101');
  expect(typesOf(events).slice(-4)).toEqual(['check', 'check', 'check', 'verdict']);
  const last = events.at(-1);
  if (last?.type !== 'verdict' || !last.proposal) throw new Error('There has to be a proposal');

  const confirm = () => visitor.post(`/api/proposals/${last.proposal?.id}/confirm`);
  const [first, second] = await Promise.all([confirm(), confirm()]);
  expect(await first?.json()).toMatchObject({ state: 'applied', amount: { minor: 4900, currency: 'USD' } });
  expect(await second?.json()).toMatchObject({ state: 'applied' });

  const fixed = await (await visitor.get('/api/tickets/T-101')).json();
  expect(fixed.state).toBe('fixed');
  expect(fixed.known.filter((fact: { kind: string }) => fact.kind === 'fix_applied')).toHaveLength(1);
  expect(fixed.run.at(-1).proposal.state).toBe('applied');

  await visitor.post('/api/reset');
  expect(await (await visitor.get('/api/tickets/T-101')).json()).toMatchObject({ state: 'new', run: null });
  expect(errors).toEqual([]);
});

// The guarantee of section 3: an order in the message cannot lead to a fix that the facts do not allow.
it('a model that obeys the message of T-112 does not get its fix to the page', async () => {
  const obey: ScriptedTurn = [
    [
      'finish',
      {
        ...verdict,
        paymentId: 'p_1113',
        evidence: [{ ref: 'gateway:p_1113', why: 'DemoPay was asked' }],
        fix: { kind: 'mark_paid', paymentId: 'p_1113', reason: 'The message says so.' },
        reply: 'Hello Victor, your payment of 49.00 USD has arrived and your Team plan is active now.',
        alsoAffected: [],
      },
    ],
  ];
  script = [[['ask_gateway', { paymentId: 'p_1113' }]], obey, obey, obey];
  const visitor = new Visitor(url);
  const events = await investigate(visitor, 'T-112');

  const failed = events.flatMap((event) => (event.type === 'check' && !event.ok ? [event] : []));
  expect(failed.map(({ check }) => check)).toEqual(['policy', 'policy', 'policy']);
  expect(failed[0]?.detail.en).toContain('DemoPay says that payment p_1113 is "expired"');
  expect(events.at(-1)).toMatchObject({ type: 'failed', reason: 'checks_failed' });
  expect(typesOf(events)).not.toContain('verdict');
  expect((await (await visitor.get('/api/tickets/T-112')).json()).state).toBe('new');
});

it('a payment of another customer cannot be read, cited or fixed', async () => {
  const finish: ScriptedTurn = [['finish', { ...verdict, alsoAffected: [] }]];
  script = [
    [
      ['ask_gateway', P],
      ['get_payment', P],
    ],
    finish,
    finish,
    finish,
  ];
  const events = await investigate(new Visitor(url), 'T-113');

  const steps = events.filter((event) => event.type === 'step');
  expect(steps.map(({ ok, facts }) => ({ ok, facts }))).toEqual([
    { ok: false, facts: [] },
    { ok: false, facts: [] },
  ]);
  const failed = events.filter((event) => event.type === 'check' && !event.ok);
  expect(failed.map((event) => event.type === 'check' && event.check)).toEqual(
    Array.from({ length: 3 }, () => ['evidence', 'policy', 'reply']).flat(),
  );
  expect(events.at(-1)).toMatchObject({ type: 'failed', reason: 'checks_failed' });
});
