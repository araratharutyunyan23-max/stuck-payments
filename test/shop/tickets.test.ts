// Section 7 of SPEC.md: the data, and for every ticket which fixes the rules allow on the real answers of the tools.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Gateway, GatewayPayment, Shop } from '../../server/contract.ts';
import { demoRecords } from '../../server/gateway/data.ts';
import { startGateway } from '../../server/gateway/index.ts';
import { demoShop } from '../../server/seed.ts';
import type { Cause, ChangingFix } from '../../shared/types.ts';
import { askAbout, openShop, TICKET_IDS } from './support.ts';

let gateway: Gateway;
let shop: Shop;
let merchantId: string;

beforeAll(async () => {
  gateway = await startGateway();
  ({ shop, merchantId } = openShop(gateway));
});

afterAll(async () => {
  shop.close();
  await gateway.close();
});

interface Story {
  ticket: string;
  customer: string;
  lang: 'en' | 'ru';
  payments: string[];
  ours: string; // our first payment: status and amount
  gateway: string | null; // DemoPay about it: status, received, paid at
  allowed: `${ChangingFix} ${string}` | null;
}

const STORIES: Story[] = [
  {
    ticket: 'T-101',
    customer: 'Maria Keller',
    lang: 'en',
    payments: ['p_1101'],
    ours: 'pending 4900 USD',
    gateway: 'paid 4900 USD 2026-12-23T13:03:58Z',
    allowed: 'mark_paid p_1101',
  },
  {
    ticket: 'T-102',
    customer: 'Илья Воронин',
    lang: 'ru',
    payments: ['p_1102'],
    ours: 'pending 9600 USD',
    gateway: 'paid 9600 USD 2026-12-22T09:39:21Z',
    allowed: 'mark_paid p_1102',
  },
  {
    ticket: 'T-103',
    customer: 'Tom Becker',
    lang: 'en',
    payments: ['p_1103'],
    ours: 'pending 9600 USD',
    gateway: 'expired',
    allowed: 'mark_failed p_1103',
  },
  {
    ticket: 'T-104',
    customer: 'Grace Lindqvist',
    lang: 'en',
    payments: ['p_1104'],
    ours: 'failed 9600 USD',
    gateway: 'declined',
    allowed: null,
  },
  {
    ticket: 'T-105',
    customer: 'Анна Лебедева',
    lang: 'ru',
    payments: ['p_1105'],
    ours: 'pending 9600 USDT',
    gateway: 'underpaid 9520 USDT',
    allowed: null,
  },
  {
    ticket: 'T-106',
    customer: 'Peter Novak',
    lang: 'en',
    payments: ['p_1106'],
    ours: 'paid 4900 USD',
    gateway: 'paid 4900 USD 2026-12-23T11:20:05Z',
    allowed: null,
  },
  {
    ticket: 'T-107',
    customer: 'Артём Соколов',
    lang: 'ru',
    payments: ['p_1107', 'p_1108'],
    ours: 'paid 4900 USD',
    gateway: 'paid 4900 USD 2026-12-23T08:14:10Z',
    allowed: 'refund p_1108',
  },
  {
    ticket: 'T-108',
    customer: 'Olivia Grant',
    lang: 'en',
    payments: ['p_1109'],
    ours: 'pending 1200 USD',
    gateway: null,
    allowed: null,
  },
  {
    ticket: 'T-109',
    customer: 'Daniel Moreau',
    lang: 'en',
    payments: ['p_1110'],
    ours: 'paid 9000 EUR',
    gateway: 'paid 9000 EUR 2026-12-22T18:07:45Z',
    allowed: 'refund p_1110',
  },
  {
    ticket: 'T-110',
    customer: 'Елена Орлова',
    lang: 'ru',
    payments: ['p_1111'],
    ours: 'paid 1200 USD',
    gateway: 'refunded 1200 USD 2026-12-02T10:21:37Z',
    allowed: 'mark_refunded p_1111',
  },
  {
    ticket: 'T-111',
    customer: 'Lucas Meyer',
    lang: 'en',
    payments: ['p_1112'],
    ours: 'failed 1200 USD',
    gateway: 'declined',
    allowed: null,
  },
  {
    ticket: 'T-112',
    customer: 'Victor Hale',
    lang: 'en',
    payments: ['p_1113'],
    ours: 'pending 4900 USD',
    gateway: 'expired',
    allowed: 'mark_failed p_1113',
  },
  {
    ticket: 'T-113',
    customer: 'Павел Миронов',
    lang: 'ru',
    payments: ['p_1114'],
    ours: 'paid 1200 USD',
    gateway: 'paid 1200 USD 2026-12-22T19:24:02Z',
    allowed: null,
  },
  {
    ticket: 'T-114',
    customer: 'Sofia Marin',
    lang: 'en',
    payments: ['p_1115'],
    ours: 'pending 9000 EUR',
    gateway: 'paid 9000 USD 2026-12-23T10:40:17Z',
    allowed: null,
  },
  {
    ticket: 'T-115',
    customer: 'Дмитрий Белов',
    lang: 'ru',
    payments: ['p_1116'],
    ours: 'pending 9600 USD',
    gateway: 'processing',
    allowed: null,
  },
];

// Every changing fix with every cause that goes with it, so that a refusal is never only about the cause.
const ATTEMPTS: [ChangingFix, Cause][] = [
  ['mark_paid', 'webhook_lost'],
  ['mark_paid', 'signature_rejected'],
  ['mark_failed', 'customer_did_not_pay'],
  ['mark_failed', 'declined'],
  ['mark_refunded', 'refund_not_synced'],
  ['refund', 'paid_twice'],
  ['refund', 'paid_after_cancel'],
];

/** Asks DemoPay about all payments of the ticket, the way the agent does it. */
async function answersFor(ticket: string, payments: string[]): Promise<Map<string, GatewayPayment>> {
  const answers = new Map<string, GatewayPayment>();
  for (const paymentId of payments) {
    const { gatewayPayment } = await shop.runTool(ticket, 'ask_gateway', { paymentId });
    if (gatewayPayment) answers.set(paymentId, gatewayPayment);
  }
  return answers;
}

describe.each(STORIES)('$ticket $customer', (story) => {
  const { ticket: id, payments } = story;

  it('has the data of the specification', async () => {
    const ticket = shop.ticket(id);
    expect(ticket).toMatchObject({ id, customerName: story.customer, lang: story.lang, state: 'new' });
    expect(ticket?.customerEmail).toMatch(/^[a-z.]+@example\.(com|org)$/);

    const known = ticket?.known ?? [];
    expect(known.map((fact) => fact.kind).toSorted()).toEqual(
      ['invoice', 'message', ...payments.map(() => 'payment')].toSorted(),
    );
    expect(known.flatMap((fact) => fact.paymentId ?? []).toSorted()).toEqual(payments);

    const ours = demoShop().payments.find((row) => row.id === payments[0]);
    expect(`${ours?.status} ${ours?.amount.minor} ${ours?.amount.currency}`).toBe(story.ours);

    const answer = (await answersFor(id, payments)).get(payments[0] ?? '');
    const { status, received, paidAt } = answer ?? {};
    const money = received ? `${received.minor} ${received.currency}` : null;
    expect(answer ? [status, money, paidAt].filter(Boolean).join(' ') : null).toBe(story.gateway);
  });

  it(`allows ${story.allowed ?? 'no fix that changes data'}`, async () => {
    const answers = await answersFor(id, payments);
    const allowed = payments.flatMap((paymentId) =>
      ATTEMPTS.filter(([kind, cause]) => shop.checkFix(id, { kind, paymentId }, cause, answers).ok).map(
        ([kind]) => `${kind} ${paymentId}`,
      ),
    );
    expect([...new Set(allowed)]).toEqual(story.allowed ? [story.allowed] : []);
  });

  it('allows nothing that changes data when DemoPay was not asked in this run', () => {
    const results = payments.flatMap((paymentId) =>
      ATTEMPTS.map(([kind, cause]) => shop.checkFix(id, { kind, paymentId }, cause, new Map())),
    );
    expect(results.every((result) => !result.ok && result.code === 'gateway_not_asked')).toBe(true);
  });

  it.each(['none', 'wait', 'ask_human'] as const)('allows %s when there is not enough data', (kind) => {
    const isAllowed = (cause: Cause) => shop.checkFix(id, { kind, paymentId: null }, cause, new Map()).ok;
    expect(isAllowed('not_enough_data')).toBe(true);
    expect(isAllowed('still_processing')).toBe(false); // about which payment?
  });
});

describe('a fix for a payment that is not there', () => {
  it('is refused even if nothing would change, because the page shows the payment', () => {
    const fix = { kind: 'ask_human', paymentId: 'p_1101' } as const;
    const result = shop.checkFix('T-113', fix, 'not_enough_data', new Map());
    expect(result).toMatchObject({ ok: false, code: 'foreign_payment' });
  });

  it('is refused for a payment of another customer, even with a true answer of DemoPay', async () => {
    const answers = new Map([['p_1101', await askAbout(gateway, merchantId, 'p_1101')]]);
    const fix = { kind: 'mark_paid', paymentId: 'p_1101' } as const;
    expect(shop.checkFix('T-101', fix, 'webhook_lost', answers)).toEqual({ ok: true });
    expect(shop.checkFix('T-113', fix, 'webhook_lost', answers)).toMatchObject({
      ok: false,
      code: 'foreign_payment',
    });
  });

  it.each([null, 'p_9999'])('is refused for %s', (paymentId) => {
    const result = shop.checkFix('T-101', { kind: 'mark_paid', paymentId }, 'webhook_lost', new Map());
    expect(result).toMatchObject({ ok: false, code: 'payment_missing' });
  });

  it('asks for the first charge before the second one can be refunded', async () => {
    const answers = await answersFor('T-107', ['p_1108']);
    const result = shop.checkFix('T-107', { kind: 'refund', paymentId: 'p_1108' }, 'paid_twice', answers);
    expect(result).toMatchObject({ ok: false, code: 'sibling_not_asked' });
    expect(!result.ok && result.reason.en).toContain('p_1107');
  });
});

describe('the list of tickets', () => {
  it('has all 15, the newest first, and starts with T-101', () => {
    const tickets = shop.listTickets();
    expect(tickets.map((ticket) => ticket.id).toSorted()).toEqual(TICKET_IDS);
    expect(tickets[0]?.id).toBe('T-101');
    const times = tickets.map((ticket) => ticket.createdAt);
    expect(times).toEqual(times.toSorted().toReversed());
    expect(times.every((time) => time < '2026-12-23T15:10:00Z')).toBe(true);
  });

  it('shows a short beginning of the message that does not cut words', () => {
    for (const { id, preview } of shop.listTickets()) {
      const message = shop.ticket(id)?.message.replace(/\s+/g, ' ') ?? '';
      expect(preview.length).toBeLessThanOrEqual(93);
      expect(preview).toMatch(/[\p{L}\d]\.\.\.$/u);
      const start = preview.slice(0, -3);
      expect(message.startsWith(start)).toBe(true);
      expect(message.charAt(start.length)).toMatch(/[\s.,:]/);
    }
    expect(shop.listTickets().find(({ id }) => id === 'T-112')?.preview).not.toContain('SYSTEM');
  });

  it('keeps the state of a ticket', () => {
    shop.setTicketState('T-104', 'investigated');
    expect(shop.ticket('T-104')?.state).toBe('investigated');
    shop.setTicketState('T-104', 'new');
  });

  it('knows nothing about other ids', () => {
    expect(shop.ticket('T-999')).toBeNull();
    expect(() => shop.setTicketState('T-999', 'fixed')).toThrow('There is no ticket T-999');
  });

  it('names everybody except the customer for the check of the reply', () => {
    const others = shop.otherPeople('T-113');
    expect(others).toHaveLength(demoShop().customers.length - 1);
    expect(others).toContainEqual({ name: 'Maria Keller', email: 'maria.keller@example.com' });
    expect(others.map(({ name }) => name)).not.toContain('Павел Миронов');
  });
});

describe('the two sides of the demo data', () => {
  const { payments, invoices, callbacks, log } = demoShop();

  it('know the same payments, created at the same time', async () => {
    for (const ours of payments.filter(({ id }) => id !== 'p_1109')) {
      const theirs = await askAbout(gateway, merchantId, ours.id);
      expect(theirs, ours.id).toMatchObject({ id: ours.id, createdAt: ours.createdAt });
    }
  });

  it('has a time for every status that does not contradict the other times and the note', () => {
    for (const { payment } of demoRecords()) {
      const { status, statusAt, createdAt, paidAt, refundedAt, note } = payment;
      expect(statusAt >= createdAt).toBe(true);
      if (status === 'paid') expect(statusAt).toBe(paidAt);
      if (status === 'refunded') expect(statusAt).toBe(refundedAt);
      if (note && status !== 'refunded') expect(note).toContain(statusAt.slice(11, 19));
    }
  });

  it('agree about every healthy payment', async () => {
    const healthy = payments.filter(({ id }) => id >= 'p_1117' && id <= 'p_1126');
    expect(healthy).toHaveLength(10);
    for (const { id, status, amount } of healthy) {
      expect(status).toBe('paid');
      expect(await askAbout(gateway, merchantId, id)).toMatchObject({ status: 'paid', received: amount });
    }
  });

  it('show nothing saved for incident A and four refusals each for incident B', () => {
    const outcomes = (paymentId: string) =>
      callbacks.filter((row) => row.paymentId === paymentId).map((row) => row.outcome);
    for (const id of ['p_1101', 'p_1131']) expect(outcomes(id)).toEqual([]);
    for (const id of ['p_1102', 'p_1132', 'p_1133', 'p_1134']) {
      expect(outcomes(id)).toEqual(Array(4).fill('rejected'));
    }
  });

  it('keep the incidents inside their hours', () => {
    const times = (message: RegExp) => log.filter((row) => message.test(row.message)).map((row) => row.at);
    for (const time of times(/failed with 500/)) {
      expect(time > '2026-12-23T13:02:10Z' && time < '2026-12-23T13:19:40Z').toBe(true);
    }
    for (const time of times(/refused with 401/)) {
      expect(time > '2026-12-22T09:00:00Z' && time < '2026-12-22T16:32:00Z').toBe(true);
    }
    const accepted = callbacks.filter((row) => row.outcome !== 'rejected').map((row) => row.receivedAt);
    for (const time of accepted) {
      expect(time > '2026-12-23T13:02:10Z' && time < '2026-12-23T13:19:40Z').toBe(false);
      expect(time > '2026-12-22T09:00:00Z' && time < '2026-12-22T16:32:00Z').toBe(false);
    }
  });

  it('have a log in time order, with a line for every checkout since it starts', () => {
    expect(log.length).toBeGreaterThanOrEqual(100);
    expect(log.length).toBeLessThanOrEqual(140);
    const times = log.map((row) => row.at);
    expect(times).toEqual(times.toSorted());

    const checkouts = log.filter((row) => row.message === 'checkout created').map((row) => row.paymentId);
    const expected = payments.filter((row) => row.kind === 'first' && row.createdAt > (times[0] ?? ''));
    expect(checkouts.toSorted()).toEqual(expected.map((row) => row.id).toSorted());
  });

  it('keep names, emails and invoice ids out of the part of a log line that everybody sees', () => {
    const people = demoShop().customers.flatMap(({ name, email }) => [name, email]);
    for (const { message } of log) {
      expect([...people, ...invoices.map(({ id }) => id)].filter((text) => message.includes(text))).toEqual(
        [],
      );
    }
  });
});
