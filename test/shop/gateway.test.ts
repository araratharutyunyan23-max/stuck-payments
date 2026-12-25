import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Gateway, GatewayClient } from '../../server/contract.ts';
import { startGateway } from '../../server/gateway/index.ts';
import { unixSeconds } from '../../server/gateway/signature.ts';
import { createGatewayClient } from '../../server/gatewayClient.ts';
import { askAbout, callGateway, type Network, type RawRequest, refundsOf, startNetwork } from './support.ts';

let gateway: Gateway;
let network: Network;
let client: GatewayClient;

const MERCHANT = 'merchant';
const payment = (id: string): RawRequest => ({
  merchantId: MERCHANT,
  method: 'GET',
  path: `/v1/payments/${id}`,
});
const refund = (id: string, idempotencyKey: string): RawRequest => ({
  merchantId: MERCHANT,
  method: 'POST',
  path: `/v1/payments/${id}/refunds`,
  body: JSON.stringify({ idempotencyKey }),
});

beforeAll(async () => {
  gateway = await startGateway();
  network = await startNetwork(gateway);
  client = createGatewayClient({ url: network.url, secret: gateway.secret, merchantId: MERCHANT });
});

afterAll(async () => {
  await network.close();
  await gateway.close();
});

beforeEach(() => {
  gateway.seedMerchant(MERCHANT);
  network.requests.length = 0;
  network.fault = null;
});

async function statusOf(request: RawRequest): Promise<number> {
  return (await callGateway(gateway, request)).status;
}

describe('DemoPay checks who is asking', () => {
  it('listens on this computer only', () => {
    expect(gateway.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it('answers a signed request', async () => {
    expect(await statusOf(payment('p_1101'))).toBe(200);
  });

  it('refuses a wrong secret', async () => {
    expect(await statusOf({ ...payment('p_1101'), secret: 'guessed' })).toBe(401);
  });

  it('refuses a request without a signature', async () => {
    const response = await fetch(`${gateway.url}/v1/payments/p_1101`, {
      headers: { 'demopay-merchant': MERCHANT, 'demopay-timestamp': String(unixSeconds()) },
    });
    expect(response.status).toBe(401);
  });

  it.each([-310, 310])('refuses a timestamp %i seconds away from now', async (seconds) => {
    expect(await statusOf({ ...payment('p_1101'), timestamp: unixSeconds() + seconds })).toBe(401);
  });

  it.each([-290, 290])('accepts a timestamp %i seconds away from now', async (seconds) => {
    expect(await statusOf({ ...payment('p_1101'), timestamp: unixSeconds() + seconds })).toBe(200);
  });

  it('refuses a body that was changed after signing, and moves no money', async () => {
    const sentBody = JSON.stringify({ idempotencyKey: 'another' });
    expect(await statusOf({ ...refund('p_1108', 'key'), sentBody })).toBe(401);
    expect(await refundsOf(gateway, MERCHANT, 'p_1108')).toEqual([]);
  });

  it('refuses a path that was changed after signing', async () => {
    expect(await statusOf({ ...payment('p_1101'), sentPath: '/v1/payments/p_1102' })).toBe(401);
  });

  it('refuses a request that was signed for another merchant', async () => {
    gateway.seedMerchant('other');
    expect(await statusOf({ ...payment('p_1101'), sentMerchantId: 'other' })).toBe(401);
  });

  it('does not know a merchant that was dropped', async () => {
    gateway.seedMerchant('leaving');
    expect(await statusOf({ ...payment('p_1101'), merchantId: 'leaving' })).toBe(200);
    gateway.dropMerchant('leaving');
    expect(await statusOf({ ...payment('p_1101'), merchantId: 'leaving' })).toBe(403);
  });

  it('refuses a body over 10 KB', async () => {
    expect(await statusOf({ ...refund('p_1108', 'key'), body: 'x'.repeat(10_001) })).toBe(413);
  });
});

describe('refunds at DemoPay', () => {
  it('gives the same answer for the same key and moves the money once', async () => {
    const first = await callGateway(gateway, refund('p_1108', 'key'));
    const second = await callGateway(gateway, refund('p_1108', 'key'));
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual(await first.json());
    expect(await refundsOf(gateway, MERCHANT, 'p_1108')).toMatchObject([
      { paymentId: 'p_1108', amount: { minor: 4900, currency: 'USD' } },
    ]);
  });

  it('gives the payment its new status and the time of the refund', async () => {
    await callGateway(gateway, refund('p_1108', 'key'));
    const payment = await askAbout(gateway, MERCHANT, 'p_1108');
    expect(payment).toMatchObject({
      status: 'refunded',
      refundedAt: expect.stringMatching(/^2026-12-23T15:1/),
    });
    expect(payment.statusAt).toBe(payment.refundedAt);
  });

  it('moves the money once when the same request comes ten times at the same moment', async () => {
    const answers = await Promise.all(
      Array.from({ length: 10 }, () => callGateway(gateway, refund('p_1108', 'key'))),
    );
    expect(answers.map((answer) => answer.status)).toEqual(Array(10).fill(200));
    expect(await refundsOf(gateway, MERCHANT, 'p_1108')).toHaveLength(1);
  });

  it('refuses another key for a payment that is refunded already', async () => {
    expect(await statusOf(refund('p_1108', 'key'))).toBe(200);
    expect(await statusOf(refund('p_1108', 'another'))).toBe(409);
    expect(await refundsOf(gateway, MERCHANT, 'p_1108')).toHaveLength(1);
  });

  it('refuses to use one key for two payments', async () => {
    expect(await statusOf(refund('p_1108', 'key'))).toBe(200);
    expect(await statusOf(refund('p_1107', 'key'))).toBe(409);
    expect((await askAbout(gateway, MERCHANT, 'p_1107')).status).toBe('paid');
  });

  it.each(['p_1103', 'p_1104', 'p_1105', 'p_1116'])('refuses %s, which is not paid', async (id) => {
    expect(await statusOf(refund(id, 'key'))).toBe(409);
  });

  it.each(['', '{}', '{"idempotencyKey":""}', '{"idempotencyKey":7}', 'null', 'not json'])(
    'needs a key, the body %j is not enough',
    async (body) => {
      expect(await statusOf({ ...refund('p_1108', 'key'), body })).toBe(400);
    },
  );
});

describe('the client', () => {
  it('returns the payment and its deliveries', async () => {
    expect(await client.getPayment('p_1115')).toMatchObject({
      ok: true,
      value: { id: 'p_1115', status: 'paid', received: { minor: 9000, currency: 'USD' } },
    });
    const deliveries = await client.getDeliveries('p_1101');
    expect(deliveries.ok && deliveries.value.map((attempt) => attempt.httpStatus)).toEqual([
      500, 500, 500, 500,
    ]);
  });

  it('reports a payment that DemoPay does not know, without asking twice', async () => {
    expect(await client.getPayment('p_9999')).toEqual({ ok: false, error: 'not_found' });
    expect(network.requests).toHaveLength(1);
  });

  it('reports a refusal, without asking twice', async () => {
    const stranger = createGatewayClient({ url: network.url, secret: 'guessed', merchantId: MERCHANT });
    expect(await stranger.getPayment('p_1101')).toEqual({ ok: false, error: 'refused' });
    expect(network.requests).toHaveLength(1);
  });

  it('gives up on the silent payment after two attempts of 1.2 seconds', async () => {
    const startedAt = performance.now();
    expect(await client.getPayment('p_1109')).toEqual({ ok: false, error: 'timeout' });
    const seconds = (performance.now() - startedAt) / 1000;
    expect(seconds).toBeGreaterThan(2.3);
    expect(seconds).toBeLessThan(4);
    expect(network.requests).toEqual(Array(2).fill('GET /v1/payments/p_1109'));
  });

  it.each(['broken_connection', 'server_error', 'not_json'] as const)(
    'repeats a read once after %s',
    async (fault) => {
      network.fault = () => (network.requests.length === 1 ? fault : null);
      expect(await client.getPayment('p_1101')).toMatchObject({ ok: true });
      expect(network.requests).toHaveLength(2);

      network.fault = () => fault;
      expect(await client.getPayment('p_1101')).toEqual({ ok: false, error: 'unavailable' });
      expect(network.requests).toHaveLength(4);
    },
  );

  it.each([
    ['about another payment', { id: 'p_1102' }],
    ['with a status we do not know', { status: 'settled' }],
    ['with a status from the prototype', { status: 'toString' }],
    ['with an amount that is a text', { received: { minor: '4900', currency: 'USD' } }],
    ['with half a cent', { received: { minor: 4900.5, currency: 'USD' } }],
    ['with less than nothing', { amount: { minor: -4900, currency: 'USD' } }],
    ['without a currency', { received: { minor: 4900 } }],
    ['without a time', { statusAt: undefined }],
    ['with a time that is not one', { paidAt: 'yesterday' }],
  ])('takes an answer %s for no answer and asks once more', async (_, change) => {
    const good = await askAbout(gateway, MERCHANT, 'p_1101');
    network.fault = () => ({ json: { ...good, ...change } });
    expect(await client.getPayment('p_1101')).toEqual({ ok: false, error: 'bad_answer' });
    expect(network.requests).toHaveLength(2);

    network.fault = () => ({ json: good });
    expect(await client.getPayment('p_1101')).toEqual({ ok: true, value: good });
  });

  it.each([
    null,
    [null],
    [
      {
        id: 'dl_1',
        paymentId: 'p_1102',
        event: 'payment.paid',
        at: '2026-12-23T13:04:00Z',
        httpStatus: 200,
        durationMs: 1,
      },
    ],
  ])('takes %j for no list of deliveries', async (json) => {
    network.fault = () => ({ json });
    expect(await client.getDeliveries('p_1101')).toEqual({ ok: false, error: 'bad_answer' });
  });

  it.each([
    ['lost_answer', 'timeout'],
    ['broken_connection', 'unavailable'],
  ] as const)('never repeats a refund by itself after %s', async (fault, error) => {
    network.fault = () => fault;
    expect(await client.refund('p_1108', 'key')).toEqual({ ok: false, error });
    expect(network.requests).toEqual(['POST /v1/payments/p_1108/refunds']);
  });

  it('does not throw when nobody listens at the address', async () => {
    const lost = createGatewayClient({ url: 'http://127.0.0.1:1', secret: 'any', merchantId: MERCHANT });
    expect(await lost.getPayment('p_1101')).toEqual({ ok: false, error: 'unavailable' });
    expect(await lost.refund('p_1101', 'key')).toEqual({ ok: false, error: 'unavailable' });
  });
});

it('keeps the data of merchants apart', async () => {
  gateway.seedMerchant('neighbour');
  expect(await statusOf(refund('p_1108', 'key'))).toBe(200);
  expect((await askAbout(gateway, 'neighbour', 'p_1108')).status).toBe('paid');
  expect(await refundsOf(gateway, 'neighbour', 'p_1108')).toEqual([]);
});
