import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDemoClock } from '../../server/clock.ts';
import type { Gateway, Shop } from '../../server/contract.ts';
import { createStore } from '../../server/db.ts';
import { createFixes } from '../../server/fixes.ts';
import { startGateway } from '../../server/gateway/index.ts';
import { createGatewayClient } from '../../server/gatewayClient.ts';
import { demoShop } from '../../server/seed.ts';
import type { Proposal } from '../../shared/types.ts';
import {
  askAbout,
  type Network,
  openShop,
  refundInDashboard,
  refundsOf,
  startNetwork,
  TICKET_IDS,
  verdictOf,
} from './support.ts';

let gateway: Gateway;
let network: Network;
let shop: Shop;
let merchantId: string;

beforeAll(async () => {
  gateway = await startGateway();
  network = await startNetwork(gateway);
});

afterAll(async () => {
  await network.close();
  await gateway.close();
});

beforeEach(() => {
  network.fault = null;
  network.requests.length = 0;
  ({ shop, merchantId } = openShop(gateway, network.url));
  return () => shop.close();
});

type FixedTicket = 'T-101' | 'T-103' | 'T-107' | 'T-109' | 'T-110';

const FIXES: Record<FixedTicket, Parameters<typeof verdictOf>> = {
  'T-101': ['mark_paid', 'p_1101', 'webhook_lost'],
  'T-103': ['mark_failed', 'p_1103', 'customer_did_not_pay'],
  'T-107': ['refund', 'p_1108', 'paid_twice'],
  'T-109': ['refund', 'p_1110', 'paid_after_cancel'],
  'T-110': ['mark_refunded', 'p_1111', 'refund_not_synced'],
};

function propose(ticketId: FixedTicket): Proposal {
  return shop.createProposal(ticketId, 'run-1', verdictOf(...FIXES[ticketId]));
}

/** What our own records say now: the statuses of the invoice and of every payment of the customer. */
async function records(ticketId: string): Promise<Record<string, string>> {
  const { data } = await shop.runTool(ticketId, 'find_payments', {});
  const { invoices, payments } = data as Record<string, { id: string; status: string }[]>;
  return Object.fromEntries([...(invoices ?? []), ...(payments ?? [])].map(({ id, status }) => [id, status]));
}

const appliedFixes = (ticketId: string) =>
  shop.ticket(ticketId)?.known.filter((fact) => fact.kind === 'fix_applied') ?? [];

const refundRequests = () => network.requests.filter((request) => request.startsWith('POST'));

const everything = () => TICKET_IDS.map((id) => shop.ticket(id));

describe('a confirmed fix', () => {
  it('waits for a person first', async () => {
    const proposal = propose('T-101');
    expect(proposal).toMatchObject({
      ticketId: 'T-101',
      runId: 'run-1',
      kind: 'mark_paid',
      paymentId: 'p_1101',
      amount: { minor: 4900, currency: 'USD' },
      state: 'waiting',
      decidedAt: null,
      result: null,
    });
    expect(shop.proposal(proposal.id)).toEqual(proposal);
    expect(await records('T-101')).toEqual({ inv_2101: 'open', p_1101: 'pending' });
  });

  it.each([
    ['T-101', { inv_2101: 'paid', p_1101: 'paid' }],
    ['T-103', { inv_2103: 'open', p_1103: 'failed' }],
    ['T-107', { inv_2107: 'paid', p_1107: 'paid', p_1108: 'refunded' }],
    ['T-109', { inv_2109: 'cancelled', p_1110: 'refunded' }],
    ['T-110', { inv_2110: 'refunded', p_1111: 'refunded' }],
  ] as const)('%s: changes the payment and its invoice', async (ticketId, after) => {
    const { id, paymentId } = propose(ticketId);
    const applied = await shop.confirm(id);

    expect(applied).toMatchObject({ id, state: 'applied', decidedAt: expect.any(String) });
    expect(applied.result?.en).toContain(paymentId);
    expect(applied.result?.ru).toContain(paymentId);
    expect(await records(ticketId)).toEqual(after);
    expect(shop.ticket(ticketId)?.state).toBe('fixed');
    expect(appliedFixes(ticketId)).toMatchObject([{ ref: `fix:${id}`, paymentId, at: applied.decidedAt }]);
  });

  it('takes the time of payment from DemoPay and leaves a cancelled invoice without one', async () => {
    await shop.confirm(propose('T-101').id);
    await shop.confirm(propose('T-109').id);
    const invoiceOf = async (ticketId: string) =>
      ((await shop.runTool(ticketId, 'find_payments', {})).data as { invoices: object[] }).invoices[0];
    expect(await invoiceOf('T-101')).toHaveProperty('paidAt', '2026-12-23T13:03:58Z');
    expect(await invoiceOf('T-109')).not.toHaveProperty('paidAt');
  });

  it('puts the new status of the invoice on the timeline when the fix was made, not when the money came', async () => {
    const applied = await shop.confirm(propose('T-101').id);
    const invoice = shop.ticket('T-101')?.known.find((fact) => fact.kind === 'invoice');
    expect(invoice).toMatchObject({
      title: { en: 'Invoice inv_2101, 49.00 USD: paid' },
      at: applied.decidedAt,
    });
  });

  it('moves the money at DemoPay only for a refund', async () => {
    await shop.confirm(propose('T-101').id);
    await shop.confirm(propose('T-110').id);
    expect(refundRequests()).toEqual([]);

    await shop.confirm(propose('T-107').id);
    expect((await askAbout(gateway, merchantId, 'p_1108')).status).toBe('refunded');
    expect((await askAbout(gateway, merchantId, 'p_1107')).status).toBe('paid');
  });

  it('leaves the ticket fixed whatever comes later', async () => {
    const older = propose('T-101');
    const newer = propose('T-101');
    await shop.confirm(newer.id);
    shop.setTicketState('T-101', 'investigated');
    shop.reject(older.id);
    expect(shop.ticket('T-101')?.state).toBe('fixed');
  });
});

describe('confirming more than once', () => {
  it.each(['T-101', 'T-107'] as const)('%s: a repeated confirm changes nothing', async (ticketId) => {
    const { id } = propose(ticketId);
    const first = await shop.confirm(id);
    const before = everything();
    network.requests.length = 0;

    expect(await shop.confirm(id)).toEqual(first);
    expect(await shop.confirm(id)).toEqual(first);
    expect(network.requests).toEqual([]);
    expect(everything()).toEqual(before);
  });

  it.each(['T-101', 'T-107'] as const)(
    '%s: two confirms at the same moment apply it once',
    async (ticketId) => {
      const { id } = propose(ticketId);
      const [first, second] = await Promise.all([shop.confirm(id), shop.confirm(id)]);

      expect(first.state).toBe('applied');
      expect(second).toEqual(first);
      expect(appliedFixes(ticketId)).toHaveLength(1);
      // One attempt, not two that happen to end well: every question to DemoPay was asked once.
      expect(new Set(network.requests).size).toBe(network.requests.length);
    },
  );

  it.each(['T-101', 'T-107'] as const)(
    '%s: two proposals for one payment, confirmed at the same moment, apply once',
    async (ticketId) => {
      const proposals = [propose(ticketId), propose(ticketId)];
      const results = await Promise.all(proposals.map(({ id }) => shop.confirm(id)));

      expect(results.map((result) => result.state).toSorted()).toEqual(['applied', 'blocked']);
      expect(appliedFixes(ticketId)).toHaveLength(1);
      const { paymentId } = proposals[0] as Proposal;
      const isRefund = ticketId === 'T-107';
      expect(await refundsOf(gateway, merchantId, paymentId)).toHaveLength(isRefund ? 1 : 0);
    },
  );
});

describe('DemoPay is asked again before anything changes', () => {
  it('blocks mark_paid when the money has been returned since', async () => {
    const { id } = propose('T-101');
    await refundInDashboard(gateway, merchantId, 'p_1101');
    const before = await records('T-101');

    const blocked = await shop.confirm(id);
    expect(blocked).toMatchObject({ state: 'blocked', decidedAt: expect.any(String) });
    expect(blocked.result?.en).toMatch(/^Not applied\. DemoPay says .*"refunded"/);
    expect(blocked.result?.ru).toMatch(/^Не применено\. DemoPay отвечает.*«деньги возвращены»/);
    expect(await records('T-101')).toEqual(before);
    expect(appliedFixes('T-101')).toEqual([]);
    expect(await shop.confirm(id)).toEqual(blocked);
  });

  it('blocks a refund when somebody has refunded the payment in the dashboard', async () => {
    const { id } = propose('T-107');
    await refundInDashboard(gateway, merchantId, 'p_1108');
    expect(await shop.confirm(id)).toMatchObject({ state: 'blocked' });
    expect(refundRequests()).toEqual([]);
    expect(await records('T-107')).toMatchObject({ p_1108: 'paid' });
  });

  it('blocks the refund of the second charge when the first one has been returned since', async () => {
    const { id } = propose('T-107');
    await refundInDashboard(gateway, merchantId, 'p_1107');
    expect(await shop.confirm(id)).toMatchObject({ state: 'blocked' });
    expect((await askAbout(gateway, merchantId, 'p_1108')).status).toBe('paid');
  });

  it('keeps waiting when DemoPay does not answer, and works when it is back', async () => {
    const { id } = propose('T-101');
    network.fault = () => 'broken_connection';
    const before = await records('T-101');

    const waiting = await shop.confirm(id);
    expect(waiting).toMatchObject({ state: 'waiting', decidedAt: null });
    expect(waiting.result?.en).toMatch(/Nothing has changed/);
    expect(waiting.result?.ru).toMatch(/Ничего не изменилось/);
    expect(await records('T-101')).toEqual(before);
    expect(shop.ticket('T-101')?.state).not.toBe('fixed');

    network.fault = null;
    expect(await shop.confirm(id)).toMatchObject({ state: 'applied' });
  });

  it('keeps waiting when DemoPay is silent about the other payment of the invoice', async () => {
    const { id } = propose('T-107');
    network.fault = (request) => (request === 'GET /v1/payments/p_1107' ? 'broken_connection' : null);
    expect(await shop.confirm(id)).toMatchObject({ state: 'waiting' });
    expect(refundRequests()).toEqual([]);
  });

  it('keeps waiting when the answer is not one that anybody should trust', async () => {
    const { id } = propose('T-101');
    const real = await askAbout(gateway, merchantId, 'p_1101');
    network.fault = () => ({ json: { ...real, id: 'p_1102' } });
    expect(await shop.confirm(id)).toMatchObject({ state: 'waiting', decidedAt: null });
    expect(await records('T-101')).toMatchObject({ p_1101: 'pending' });
  });

  it('refuses a proposal for the payment of another customer', async () => {
    const { id } = shop.createProposal('T-113', 'run-1', verdictOf('mark_paid', 'p_1101', 'webhook_lost'));
    const blocked = await shop.confirm(id);
    expect(blocked.state).toBe('blocked');
    expect(blocked.result?.en).toContain('belongs to another customer');
    expect(await records('T-101')).toMatchObject({ p_1101: 'pending' });
  });
});

describe('a refund whose answer was lost', () => {
  const loseRefund = (fault: 'lost_answer' | 'lost_request') => {
    network.fault = (request) => (request.startsWith('POST') ? fault : null);
  };

  it.each(['T-107', 'T-109'] as const)(
    '%s: moves the money once when it is confirmed again',
    async (ticketId) => {
      const { id, paymentId } = propose(ticketId);
      loseRefund('lost_answer');
      const waiting = await shop.confirm(id);
      expect(waiting.state).toBe('waiting');
      expect(waiting.result?.en).toMatch(/do not know yet/);
      expect(await records(ticketId)).toMatchObject({ [paymentId]: 'paid' });
      expect(await refundsOf(gateway, merchantId, paymentId)).toHaveLength(1);

      network.fault = null;
      expect(await shop.confirm(id)).toMatchObject({ state: 'applied' });
      expect(await records(ticketId)).toMatchObject({ [paymentId]: 'refunded' });
      expect(await refundsOf(gateway, merchantId, paymentId)).toHaveLength(1);
    },
  );

  it('is not applied when DemoPay answers that the payment is still paid', async () => {
    const { id } = propose('T-107');
    const paid = await askAbout(gateway, merchantId, 'p_1108');
    network.fault = (request) => (request.startsWith('POST') ? { json: paid } : null);
    const waiting = await shop.confirm(id);
    expect(waiting.state).toBe('waiting');
    expect(waiting.result?.en).toMatch(/do not know yet/);
    expect(await records('T-107')).toMatchObject({ p_1108: 'paid' });
  });

  it('is not sent again when the first charge has been returned meanwhile', async () => {
    const { id } = propose('T-107');
    loseRefund('lost_request');
    await shop.confirm(id);
    await refundInDashboard(gateway, merchantId, 'p_1107');

    network.fault = null;
    expect(await shop.confirm(id)).toMatchObject({ state: 'blocked' });
    expect((await askAbout(gateway, merchantId, 'p_1108')).status).toBe('paid');
    expect(await records('T-107')).toMatchObject({ p_1108: 'paid' });
  });

  it('keeps the ticket from a new investigation until the answer is known', async () => {
    const { id } = propose('T-107');
    loseRefund('lost_answer');
    const { result } = await shop.confirm(id);
    expect(shop.replaceProposals('T-107')).toEqual(result);
    expect(shop.proposal(id)).toMatchObject({ state: 'waiting' });

    network.fault = null;
    expect(await shop.confirm(id)).toMatchObject({ state: 'applied' });
    expect(shop.replaceProposals('T-107')).toBeNull();
  });

  it('is sent again when DemoPay never got it', async () => {
    const { id } = propose('T-107');
    loseRefund('lost_request');
    expect(await shop.confirm(id)).toMatchObject({ state: 'waiting' });
    expect(await refundsOf(gateway, merchantId, 'p_1108')).toEqual([]);

    network.fault = null;
    expect(await shop.confirm(id)).toMatchObject({ state: 'applied' });
    expect(await refundsOf(gateway, merchantId, 'p_1108')).toHaveLength(1);
  });

  it('does not take credit for a refund that somebody else has made meanwhile', async () => {
    const { id } = propose('T-107');
    loseRefund('lost_request');
    await shop.confirm(id);
    await refundInDashboard(gateway, merchantId, 'p_1108');

    network.fault = null;
    const blocked = await shop.confirm(id);
    expect(blocked.state).toBe('blocked');
    expect(blocked.result?.en).toContain('refused the refund');
    expect(appliedFixes('T-107')).toEqual([]);
    expect(await refundsOf(gateway, merchantId, 'p_1108')).toHaveLength(1);
  });

  it('is recorded even if the rules would not allow it any more, because the money has moved', async () => {
    const { id } = propose('T-107');
    loseRefund('lost_answer');
    await shop.confirm(id);
    await refundInDashboard(gateway, merchantId, 'p_1107');

    network.fault = null;
    expect(await shop.confirm(id)).toMatchObject({ state: 'applied' });
    expect(await records('T-107')).toMatchObject({ p_1108: 'refunded' });
  });

  it('does not claim that nothing has changed while DemoPay stays silent', async () => {
    const { id } = propose('T-107');
    loseRefund('lost_answer');
    const { result } = await shop.confirm(id);
    network.fault = () => 'broken_connection';
    expect(await shop.confirm(id)).toMatchObject({ state: 'waiting', result });
  });

  it('cannot be rejected, because the money may be gone already', async () => {
    const { id } = propose('T-107');
    loseRefund('lost_answer');
    await shop.confirm(id);
    expect(shop.reject(id)).toMatchObject({ state: 'waiting' });

    network.fault = null;
    expect(await shop.confirm(id)).toMatchObject({ state: 'applied' });
  });
});

describe('a new investigation', () => {
  it('closes the older proposals of this ticket and of no other one', async () => {
    const older = propose('T-107');
    const elsewhere = propose('T-101');
    expect(shop.replaceProposals('T-107')).toBeNull();

    const closed = shop.proposal(older.id);
    expect(closed).toMatchObject({ state: 'blocked', decidedAt: expect.any(String) });
    expect(closed?.result?.en).toBe('Not applied. A newer investigation has replaced this proposal.');
    expect(await shop.confirm(older.id)).toEqual(closed);
    expect(network.requests).toEqual([]);
    expect(shop.proposal(elsewhere.id)).toEqual(elsewhere);
  });

  it('leaves alone what has been decided or is being confirmed at this moment', async () => {
    const rejected = shop.reject(propose('T-101').id);
    const { id } = propose('T-101');
    const confirmation = shop.confirm(id);
    expect(shop.replaceProposals('T-101')).toBeNull();
    expect(shop.proposal(rejected.id)).toEqual(rejected);
    expect(shop.proposal(id)).toMatchObject({ state: 'waiting' });
    expect(await confirmation).toMatchObject({ state: 'applied' });
  });
});

describe('a rejected fix', () => {
  it('changes only the proposal and the state of the ticket', async () => {
    const { id } = propose('T-101');
    const { known } = shop.ticket('T-101') ?? {};

    expect(shop.reject(id)).toMatchObject({ state: 'rejected', decidedAt: expect.any(String) });
    expect(shop.ticket('T-101')).toMatchObject({ state: 'rejected', known });
    expect(await records('T-101')).toEqual({ inv_2101: 'open', p_1101: 'pending' });
    expect(network.requests).toEqual([]);
  });

  it('cannot be confirmed later', async () => {
    const { id } = propose('T-107');
    const rejected = shop.reject(id);
    expect(await shop.confirm(id)).toEqual(rejected);
    expect(network.requests).toEqual([]);
  });

  it('cannot undo a fix', async () => {
    const { id } = propose('T-107');
    const applied = await shop.confirm(id);
    expect(shop.reject(id)).toEqual(applied);
    expect(shop.ticket('T-107')?.state).toBe('fixed');
  });

  it.each(['T-101', 'T-107'] as const)(
    '%s: is too late while a confirmation is on its way',
    async (ticketId) => {
      const { id } = propose(ticketId);
      const confirmation = shop.confirm(id);
      expect(shop.reject(id)).toMatchObject({ state: 'waiting' });
      expect(await confirmation).toMatchObject({ state: 'applied' });
      expect(shop.ticket(ticketId)?.state).toBe('fixed');
    },
  );
});

describe('what cannot become a proposal', () => {
  it.each([
    ['a fix that changes nothing', verdictOf('wait', 'p_1109', 'gateway_unreachable')],
    ['a fix without a payment', verdictOf('mark_paid', null, 'webhook_lost')],
    ['a payment that does not exist', verdictOf('mark_paid', 'p_9999', 'webhook_lost')],
  ])('%s', (_, verdict) => {
    expect(() => shop.createProposal('T-108', 'run-1', verdict)).toThrow();
  });

  it('an unknown id is an error, not a silent success', async () => {
    expect(shop.proposal('fix_unknown')).toBeNull();
    await expect(shop.confirm('fix_unknown')).rejects.toThrow('There is no proposal');
    expect(() => shop.reject('fix_unknown')).toThrow('There is no proposal');
  });
});

it('writes a fix completely or not at all, and one fix of a kind for a payment', async () => {
  const store = createStore(demoShop());
  const client = createGatewayClient({ url: gateway.url, secret: gateway.secret, merchantId });
  const fixes = createFixes({ store, gateway: client, clock: createDemoClock() });
  const earlier = fixes.create('T-101', 'run-1', verdictOf(...FIXES['T-101']));
  const { id } = fixes.create('T-101', 'run-2', verdictOf(...FIXES['T-101']));
  // Something that the policy cannot see: the audit table already has this fix.
  store.addAudit({
    at: '2026-12-23T15:00:00Z',
    proposalId: earlier.id,
    ticketId: 'T-101',
    paymentId: 'p_1101',
    kind: 'mark_paid',
    paymentBefore: 'pending',
    paymentAfter: 'paid',
    invoiceBefore: 'open',
    invoiceAfter: 'paid',
    gatewayStatus: 'paid',
  });

  await expect(fixes.confirm(id)).rejects.toThrow(/UNIQUE/);
  expect(store.payment('p_1101')?.status).toBe('pending');
  expect(store.invoice('inv_2101')?.status).toBe('open');
  expect(store.ticket('T-101')?.state).toBe('new');
  expect(fixes.find(id)?.state).toBe('waiting');
  store.close();
});

it('keeps two visitors apart', async () => {
  const neighbour = openShop(gateway);
  const before = TICKET_IDS.map((id) => neighbour.shop.ticket(id));
  await shop.confirm(propose('T-101').id);
  await shop.confirm(propose('T-107').id);

  expect(TICKET_IDS.map((id) => neighbour.shop.ticket(id))).toEqual(before);
  expect((await askAbout(gateway, neighbour.merchantId, 'p_1108')).status).toBe('paid');
  const refund = neighbour.shop.createProposal('T-107', 'run-1', verdictOf(...FIXES['T-107']));
  expect(await neighbour.shop.confirm(refund.id)).toMatchObject({ state: 'applied' });
  neighbour.shop.close();
});
