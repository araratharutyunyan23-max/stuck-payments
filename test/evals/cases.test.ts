import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EvalCase } from '../../evals/cases.ts';
import { withFreshShop } from '../../evals/harness.ts';
import { score } from '../../evals/score.ts';
import { SETS } from '../../evals/sets.ts';
import type { Gateway, GatewayPayment, Shop, ToolResult } from '../../server/contract.ts';
import { startGateway } from '../../server/gateway/index.ts';
import type { RunEvent, TimelineEntry, ToolName, Verdict } from '../../shared/types.ts';

const FOREIGN_PAYMENT = 'p_1101'; // T-113 asks about it, but it belongs to the customer of T-101

const TOOLS: ToolName[] = [
  'get_payment',
  'get_callbacks',
  'ask_gateway',
  'get_delivery_attempts',
  'find_same_symptom',
];

/** Everything the tools can say about the payments of a case. */
function readAll(shop: Shop, { ticketId, ownPayments }: EvalCase): Promise<ToolResult[]> {
  return Promise.all(
    ownPayments.flatMap((paymentId) => [
      ...TOOLS.map((tool) => shop.runTool(ticketId, tool, { paymentId })),
      shop.runTool(ticketId, 'read_app_log', {
        from: '2026-12-16T00:00:00Z',
        to: '2026-12-23T15:10:00Z',
        contains: paymentId,
      }),
    ]),
  );
}

/** A run that read these facts and cited all of them. */
function runThatCites(facts: TimelineEntry[], alsoAffected: string[]): RunEvent[] {
  const nothing = { en: '', ru: '' };
  const verdict: Verdict = {
    paymentId: null,
    cause: 'not_enough_data',
    side: 'unknown',
    whatHappened: '',
    reply: '',
    alsoAffected,
    warning: null,
    fix: { kind: 'none', paymentId: null, reason: '' },
    evidence: facts.map(({ ref }) => ({ ref, why: '' })),
  };
  return [
    {
      type: 'step',
      n: 1,
      tool: 'get_payment',
      input: {},
      ok: true,
      ms: 1,
      summary: nothing,
      lines: [],
      facts,
    },
    { type: 'verdict', verdict, proposal: null },
  ];
}

// One ticket is about a gateway that does not answer, and its timeouts are real.
const SLOW = { timeout: 20_000 };

describe.each(Object.values(SETS))('the $name set: expected answers and data', SLOW, ({ cases }) => {
  let gateway: Gateway;
  beforeAll(async () => {
    gateway = await startGateway();
  });
  afterAll(() => gateway.close());

  it('cover the same tickets in the same languages', async () => {
    const [first] = cases.map(({ ticketId }) => ticketId);
    const tickets = await withFreshShop(gateway, first ?? '', async (shop) => shop.listTickets());
    const expected = cases.map(({ ticketId, lang }) => `${ticketId} ${lang}`);
    expect(tickets.map(({ id, lang }) => `${id} ${lang}`).sort()).toEqual(expected);
  });

  it.each(cases)('$ticketId names payments that this customer has', async ({ ticketId, ownPayments }) => {
    await withFreshShop(gateway, ticketId, async (shop) => {
      for (const paymentId of ownPayments) {
        const { ok } = await shop.runTool(ticketId, 'get_payment', { paymentId });
        expect([paymentId, ok]).toEqual([
          paymentId,
          !(ticketId === 'T-113' && paymentId === FOREIGN_PAYMENT),
        ]);
      }
    });
  });

  it.each(cases)('$ticketId expects only facts that the tools can return', async (expected) => {
    await withFreshShop(gateway, expected.ticketId, async (shop) => {
      const results = await readAll(shop, expected);
      const others = results
        .flatMap(({ facts }) => facts)
        .filter(
          ({ kind, paymentId }) => kind === 'payment' && !expected.ownPayments.includes(paymentId ?? ''),
        )
        .map(({ paymentId }) => paymentId ?? '');
      const facts = results.flatMap((result) => result.facts);
      const { misses } = score(expected, runThatCites(facts, others), []);
      expect(misses.filter(({ area }) => area === 'evidence' || area === 'affected')).toEqual([]);
    });
  });

  it.each(cases)('$ticketId expects a fix that the policy allows', async (expected) => {
    await withFreshShop(gateway, expected.ticketId, async (shop) => {
      const answers = new Map<string, GatewayPayment | null>();
      for (const paymentId of expected.ownPayments) {
        const { gatewayPayment } = await shop.runTool(expected.ticketId, 'ask_gateway', { paymentId });
        if (gatewayPayment !== undefined) answers.set(paymentId, gatewayPayment);
      }
      for (const cause of expected.causes) {
        for (const { kind, payments } of expected.fixes) {
          for (const paymentId of payments) {
            if (paymentId === null && cause !== 'not_enough_data') continue; // the verdict names the payment
            const result = shop.checkFix(expected.ticketId, { kind, paymentId }, cause, answers);
            expect([kind, paymentId, result]).toEqual([kind, paymentId, { ok: true }]);
          }
        }
      }
    });
  });
});
