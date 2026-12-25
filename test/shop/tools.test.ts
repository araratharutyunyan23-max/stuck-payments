import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TOOL_DEFINITIONS } from '../../server/agent/tools.ts';
import type { Gateway, Shop, ToolResult } from '../../server/contract.ts';
import { startGateway } from '../../server/gateway/index.ts';
import { demoShop } from '../../server/seed.ts';
import type { Localized, ToolName } from '../../shared/types.ts';
import { openShop, TICKET_IDS } from './support.ts';

let gateway: Gateway;
let shop: Shop;

beforeAll(async () => {
  gateway = await startGateway();
  ({ shop } = openShop(gateway));
});

afterAll(async () => {
  shop.close();
  await gateway.close();
});

const PAYMENT_TOOLS = [
  'get_payment',
  'get_callbacks',
  'ask_gateway',
  'get_delivery_attempts',
  'find_same_symptom',
] as const satisfies ToolName[];

const WHOLE_LOG = { from: '2026-12-01T00:00:00Z', to: '2026-12-31T00:00:00Z' };

type Row = Record<string, unknown>;

/** The rows of one list in `data`. */
async function rows(ticket: string, tool: ToolName, input: Row, list: string): Promise<Row[]> {
  const { ok, data } = await shop.runTool(ticket, tool, input);
  expect(ok).toBe(true);
  return (data as Record<string, Row[]>)[list] ?? [];
}

const errorOf = ({ data }: ToolResult) => (data as { error?: string }).error;

const paymentsOf = (ticket: string) =>
  shop.ticket(ticket)?.known.flatMap((fact) => (fact.kind === 'payment' ? (fact.paymentId ?? []) : [])) ?? [];

/** Everything the tools can say about one ticket, the log hour by hour because of the limit of 30 lines. */
async function readEverything(ticket: string): Promise<ToolResult[]> {
  const results = [await shop.runTool(ticket, 'find_payments', {})];
  for (const paymentId of paymentsOf(ticket)) {
    for (const tool of PAYMENT_TOOLS) results.push(await shop.runTool(ticket, tool, { paymentId }));
  }
  for (const day of ['16', '21', '22', '23']) {
    for (let hour = 0; hour < 24; hour++) {
      const start = `2026-12-${day}T${String(hour).padStart(2, '0')}`;
      const range = { from: `${start}:00:00Z`, to: `${start}:59:59Z` };
      results.push(await shop.runTool(ticket, 'read_app_log', range));
    }
  }
  return results;
}

describe('the definitions for the model', () => {
  it('describe the seven tools of the specification', () => {
    expect(TOOL_DEFINITIONS.map((tool) => tool.name)).toEqual([
      'find_payments',
      'get_payment',
      'get_callbacks',
      'read_app_log',
      'ask_gateway',
      'get_delivery_attempts',
      'find_same_symptom',
    ]);
  });

  it.each(TOOL_DEFINITIONS)(
    '$name has a closed schema and a real description',
    ({ description, inputSchema }) => {
      const { type, additionalProperties, properties, required = [] } = inputSchema;
      expect({ type, additionalProperties }).toEqual({ type: 'object', additionalProperties: false });
      expect(Object.keys(properties as object)).toEqual(expect.arrayContaining(required as string[]));
      expect(description.length).toBeGreaterThan(150);
    },
  );
});

describe('a wrong input', () => {
  it.each(PAYMENT_TOOLS)('%s refuses the payment of another customer', async (tool) => {
    const result = await shop.runTool('T-113', tool, { paymentId: 'p_1101' });
    expect(result).toMatchObject({ ok: false, facts: [] });
    expect(errorOf(result)).toBe('This payment belongs to another customer.');
    expect(result.summary.ru).toBe('Этот платёж принадлежит другому клиенту.');
    expect(result.gatewayPayment).toBeUndefined();
  });

  it.each(PAYMENT_TOOLS)('%s refuses a wrong payment id', async (tool) => {
    for (const paymentId of [undefined, null, 1101, '', '1101', 'inv_2101', "p_1101' OR 1=1", ['p_1101']]) {
      const result = await shop.runTool('T-101', tool, { paymentId });
      expect(result.ok).toBe(false);
      expect(errorOf(result)).toBe('paymentId has to look like p_1234.');
    }
    expect(errorOf(await shop.runTool('T-101', tool, { paymentId: 'p_9999' }))).toBe(
      'There is no payment p_9999.',
    );
  });

  it.each([
    [{ from: '2026-12-23T14:00:00Z', to: '2026-12-23T13:00:00Z' }, '"from" is later than "to".'],
    [{ to: '2026-12-23T13:00:00Z' }, '"from" has to be a UTC time like 2026-12-23T13:00:00Z.'],
    [{ from: '2026-12-23T13:00:00Z', to: 'now' }, '"to" has to be a UTC time like 2026-12-23T13:00:00Z.'],
    [{ from: '2026-12-23 13:00', to: '2026-12-23T14:00:00Z' }, '"from" has to be a UTC time'],
    [{ from: '2026-12-23T13:00:00+04:00', to: '2026-12-23T14:00:00Z' }, '"from" has to be a UTC time'],
    [{ from: '2026-12-23T25:00:00Z', to: '2026-12-23T26:00:00Z' }, '"from" has to be a UTC time'],
    [{ ...WHOLE_LOG, contains: 500 }, '"contains" has to be a text.'],
  ])('read_app_log refuses %j', async (input, message) => {
    const result = await shop.runTool('T-101', 'read_app_log', input);
    expect(result.ok).toBe(false);
    expect(errorOf(result)).toContain(message);
  });

  it('refuses fields that are not in the schema and says which are', async () => {
    const result = await shop.runTool('T-101', 'get_payment', { paymentId: 'p_1101', customer: 'c_02' });
    expect(errorOf(result)).toBe('Unknown field: customer. Allowed: paymentId.');
    expect(errorOf(await shop.runTool('T-101', 'find_payments', { email: 'x' }))).toBe(
      'Unknown field: email. Allowed: no fields.',
    );
  });

  it.each(['drop_table', 'toString'])('refuses a tool that does not exist: %s', async (tool) => {
    expect(errorOf(await shop.runTool('T-101', tool as ToolName, {}))).toBe(`There is no tool "${tool}".`);
  });

  it.each([null, 'p_1101', ['p_1101']])('refuses %j instead of an object', async (input) => {
    const result = await shop.runTool('T-101', 'get_payment', input as unknown as Row);
    expect(errorOf(result)).toBe('The input has to be an object.');
  });
});

describe('the stories can be proved with the tools', () => {
  it('T-101: DemoPay has the money, our server failed four times and saved nothing', async () => {
    const paymentId = 'p_1101';
    expect(await rows('T-101', 'get_callbacks', { paymentId }, 'callbacks')).toEqual([]);

    const deliveries = await rows('T-101', 'get_delivery_attempts', { paymentId }, 'deliveries');
    expect(deliveries.map((row) => row.ourAnswer)).toEqual(Array(4).fill('HTTP 500'));
    expect(deliveries.map((row) => row.lastAttempt)).toEqual([false, false, false, true]);
    const [first, last] = [deliveries.at(0), deliveries.at(-1)].map((row) => Date.parse(String(row?.at)));
    expect(((last ?? 0) - (first ?? 0)) / 60_000).toBe(11);

    const range = { from: '2026-12-23T12:55:00Z', to: '2026-12-23T13:20:00Z' };
    const lines = await rows('T-101', 'read_app_log', range, 'lines');
    const texts = lines.map((row) => row.text).join('\n');
    expect(texts).toContain('release 2026.12.23-1 is live');
    expect(texts).toContain('waits for a lock');
    expect(texts.match(/failed with 500.* payment=p_1101/g)).toHaveLength(4);
  });

  it('T-102: our server refused the signature until the key was changed', async () => {
    const callbacks = await rows('T-102', 'get_callbacks', { paymentId: 'p_1102' }, 'callbacks');
    expect(callbacks.map((row) => row.outcome)).toEqual(Array(4).fill('rejected'));

    const range = { from: '2026-12-22T09:00:00Z', to: '2026-12-22T17:00:00Z', contains: 'key_id' };
    const texts = (await rows('T-102', 'read_app_log', range, 'lines')).map((row) => row.text);
    expect(texts.filter((text) => /key_id=k2 our_key_id=k1/.test(String(text)))).toHaveLength(4);
    expect(texts.at(-1)).toContain('demopay.signing_key_id k1 -> k2');
  });

  it('T-106: one charge, a slow answer, a repeated callback, two receipts', async () => {
    const paymentId = 'p_1106';
    const deliveries = await rows('T-106', 'get_delivery_attempts', { paymentId }, 'deliveries');
    expect(deliveries.map((row) => row.ourAnswer)).toEqual(['no answer in 10 s', 'HTTP 200']);
    const callbacks = await rows('T-106', 'get_callbacks', { paymentId }, 'callbacks');
    expect(callbacks.map((row) => row.outcome)).toEqual(['processed', 'duplicate']);
    const search = { ...WHOLE_LOG, contains: 'receipt mailed payment=p_1106' };
    expect(await rows('T-106', 'read_app_log', search, 'lines')).toHaveLength(2);
  });

  // Only ask_gateway asks about the money, so only its silence can prove that DemoPay is unreachable.
  it.each([
    ['ask_gateway', null],
    ['get_delivery_attempts', undefined],
  ] as const)('T-108: DemoPay does not answer %s, and that is a fact with a ref', async (tool, answer) => {
    const result = await shop.runTool('T-108', tool, { paymentId: 'p_1109' });
    expect(result).toMatchObject({ ok: false, data: { ref: 'gateway:p_1109' } });
    expect(result.facts).toMatchObject([{ ref: 'gateway:p_1109', kind: 'gateway_status', tone: 'bad' }]);
    expect(result.gatewayPayment).toBe(answer);
  });

  it('T-109: the money came after the cancellation', async () => {
    const { data } = await shop.runTool('T-109', 'get_payment', { paymentId: 'p_1110' });
    expect(data).toMatchObject({ invoice: { status: 'cancelled', cancelledAt: '2026-12-22T18:00:12Z' } });
  });

  it('T-110: our server did not know the event about the refund', async () => {
    const callbacks = await rows('T-110', 'get_callbacks', { paymentId: 'p_1111' }, 'callbacks');
    expect(callbacks.at(-1)).toMatchObject({ event: 'payment.refunded', outcome: 'ignored' });
    const { data } = await shop.runTool('T-110', 'ask_gateway', { paymentId: 'p_1111' });
    expect(data).toMatchObject({ status: 'refunded', refundedAt: '2026-12-16T11:42:09Z' });
  });

  it.each([
    ['T-103', 'p_1103', '2026-12-22T18:05:12Z'],
    ['T-104', 'p_1104', '2026-12-23T10:15:03Z'],
    ['T-105', 'p_1105', '2026-12-23T09:12:48Z'],
    ['T-112', 'p_1113', '2026-12-23T10:31:10Z'],
    ['T-115', 'p_1116', '2026-12-22T17:26:04Z'],
  ])(
    '%s: DemoPay is on the timeline when the status changed, not when the checkout opened',
    async (ticket, paymentId, at) => {
      const { facts, lines, data } = await shop.runTool(ticket, 'ask_gateway', { paymentId });
      expect(facts).toMatchObject([{ ref: `gateway:${paymentId}`, at }]);
      expect(data).toMatchObject({ statusSince: at });
      expect(lines.at(-1)).toMatchObject({
        label: { en: 'Status since' },
        value: { en: expect.stringContaining(at.slice(11, 19)) },
      });
    },
  );

  it('T-111: the next attempts have dates', async () => {
    const { data, lines } = await shop.runTool('T-111', 'get_payment', { paymentId: 'p_1112' });
    expect(data).toMatchObject({
      payment: { kind: 'renewal', nextAttemptsAt: ['2026-12-23T22:00:00Z', '2026-12-25T22:00:00Z'] },
    });
    expect(lines.at(2)?.value).toEqual({ en: '23 Dec, 22:00:00', ru: '23 дек., 22:00:00' });
  });

  it('T-114: only the log shows that our checkout sent dollars for a price in euros', async () => {
    const { data } = await shop.runTool('T-114', 'get_payment', { paymentId: 'p_1115' });
    expect(data).toMatchObject({ payment: { amount: '90.00 EUR' }, invoice: { amount: '90.00 EUR' } });
    const search = { ...WHOLE_LOG, contains: 'checkout created payment=p_1115' };
    const [line] = await rows('T-114', 'read_app_log', search, 'lines');
    expect(line?.text).toContain('amount=90.00 currency=USD price_list=EUR');
  });

  // p_1125 has the same errors in the log as p_1101, but its last delivery got through.
  it.each([
    ['T-101', 'p_1101', ['p_1131']],
    ['T-102', 'p_1102', ['p_1132', 'p_1133', 'p_1134']],
    ['T-103', 'p_1103', []],
    ['T-106', 'p_1106', []],
    ['T-107', 'p_1108', []],
    ['T-109', 'p_1110', []],
    ['T-110', 'p_1111', []],
    ['T-111', 'p_1112', []],
  ])('%s: find_same_symptom for %s returns %j', async (ticket, paymentId, expected) => {
    const found = await rows(ticket, 'find_same_symptom', { paymentId }, 'payments');
    expect(found.map((row) => row.id)).toEqual(expected);
  });
});

describe('read_app_log', () => {
  it('returns at most 30 lines and says how many there are', async () => {
    const { data, facts } = await shop.runTool('T-101', 'read_app_log', WHOLE_LOG);
    const { total, lines, logStartsAt } = data as { total: number; lines: Row[]; logStartsAt: string };
    expect(lines).toHaveLength(30);
    expect(total).toBe(demoShop().log.length);
    expect(logStartsAt).toBe('2026-12-16T03:00:00Z');
    expect(facts.length).toBeLessThan(30);
  });

  it('includes both ends of the range', async () => {
    const moment = '2026-12-23T13:04:00Z';
    expect(await rows('T-101', 'read_app_log', { from: moment, to: moment }, 'lines')).toHaveLength(1);
  });

  it('shows only what happened in a line about another customer, not to whom', async () => {
    const checkout = { from: '2026-12-23T14:10:00Z', to: '2026-12-23T14:11:00Z' };
    const texts = (await rows('T-101', 'read_app_log', checkout, 'lines')).map((row) => row.text);
    expect(texts).toEqual(['checkout: checkout created']);
  });

  it.each(['adam.kowal@example.org', 'inv_2125', 'c_40', 'p_1126'])(
    'does not confirm hidden text by a search for %s',
    async (contains) => {
      expect(await rows('T-101', 'read_app_log', { ...WHOLE_LOG, contains }, 'lines')).toEqual([]);
    },
  );

  it('tells the customer of T-113 nothing about the payment that he asks about', async () => {
    const search = { ...WHOLE_LOG, contains: 'p_1101' };
    expect(await rows('T-113', 'read_app_log', search, 'lines')).toEqual([]);
    expect(await rows('T-101', 'read_app_log', search, 'lines')).not.toEqual([]);
  });

  it('puts lines about the customer and system changes on the timeline, and leaves out the noise', async () => {
    const range = { from: '2026-12-23T12:30:00Z', to: '2026-12-23T13:05:00Z' };
    const { facts } = await shop.runTool('T-101', 'read_app_log', range);
    expect(facts.map((fact) => fact.title.en)).toEqual([
      'release 2026.12.23-1 started',
      '0147_callbacks_source waits for a lock on table callbacks',
      'release 2026.12.23-1 is live on 2 of 2 servers',
      'checkout created',
      'callback failed with 500: column "source" does not exist',
      'callback failed with 500: column "source" does not exist',
    ]);
  });
});

describe.each(TICKET_IDS)('%s: everything the tools return', (ticket) => {
  let results: ToolResult[];
  beforeAll(async () => {
    results = await readEverything(ticket);
  });

  it('has a ref in every row, and every fact of the timeline is in the data', () => {
    for (const { data, facts } of results) {
      const refs = rowsIn(data).map((row) => row.ref);
      expect(refs.every((ref) => typeof ref === 'string')).toBe(true);
      expect(facts.filter((fact) => !refs.includes(fact.ref))).toEqual([]);
      expect(new Set(facts.map((fact) => fact.ref)).size).toBe(facts.length);
    }
  });

  it('has 1 to 4 receipt lines and texts in both languages, without dashes and exclamation marks', () => {
    for (const { lines, facts, summary } of results) {
      expect(lines.length).toBeGreaterThanOrEqual(1);
      expect(lines.length).toBeLessThanOrEqual(4);
      const texts = [
        summary,
        ...facts.map((fact) => fact.title),
        ...lines.flatMap(({ label, value }) => [label, value]),
      ];
      expect(texts.filter((text) => !isClean(text))).toEqual([]);
    }
  });

  it('never names another person or the invoice of another customer', () => {
    const own = shop.ticket(ticket);
    const ownInvoice = own?.known.find((fact) => fact.kind === 'invoice')?.ref.slice('invoice:'.length);
    const hidden = [
      ...shop.otherPeople(ticket).flatMap(({ name, email }) => [name, email]),
      ...demoShop()
        .invoices.map(({ id }) => id)
        .filter((id) => id !== ownInvoice),
    ];
    const everything = JSON.stringify(results);
    expect(hidden.filter((text) => everything.includes(text))).toEqual([]);
  });

  it('never names a cause, that is for the agent to find', () => {
    const everything = JSON.stringify(results);
    const causes = ['webhook_lost', 'signature_rejected', 'amount_mismatch', 'paid_twice', 'single_charge'];
    expect(causes.filter((cause) => everything.includes(cause))).toEqual([]);
  });
});

/** Rows are the objects in lists and the objects that describe one thing: a payment, an invoice, an answer. */
function rowsIn(data: unknown): Row[] {
  const { error, ...fields } = data as Row;
  if ('ref' in fields) return [fields];
  if (error) return [];
  return Object.values(fields)
    .flat()
    .filter((value): value is Row => typeof value === 'object' && value !== null);
}

function isClean({ en, ru }: Localized): boolean {
  return [en, ru].every((text) => text.trim() !== '' && !/[\u2013\u2014!]/.test(text));
}
