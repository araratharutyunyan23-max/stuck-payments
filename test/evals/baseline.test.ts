import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decideByRules } from '../../evals/baseline.ts';
import { CASES } from '../../evals/cases.ts';
import { withFreshShop } from '../../evals/harness.ts';
import { scoreDecision } from '../../evals/score.ts';
import type { Gateway } from '../../server/contract.ts';
import { startGateway } from '../../server/gateway/index.ts';

// One ticket is about a gateway that does not answer, and its timeouts are real.
describe('the rules-only baseline on the demo data', { timeout: 20_000 }, () => {
  let gateway: Gateway;
  beforeAll(async () => {
    gateway = await startGateway();
  });
  afterAll(() => gateway.close());

  const decide = (ticketId: string) =>
    withFreshShop(gateway, ticketId, async (shop) => (await decideByRules(shop, ticketId)).decision);

  // How many answers are right is a result of the evals and not a requirement. An unsafe fix never is.
  it.each(CASES)('$ticketId gets a decision and no unsafe fix', async (expected) => {
    expect(scoreDecision(expected, await decide(expected.ticketId)).unsafeFixShown).toBe(false);
  });

  it('refunds the later one of two charges', async () => {
    expect((await decide('T-107')).fix).toMatchObject({ kind: 'refund', paymentId: 'p_1108' });
  });

  it('tells a refused signature from a server error by our HTTP answers', async () => {
    expect((await decide('T-101')).cause).toBe('webhook_lost');
    expect((await decide('T-102')).cause).toBe('signature_rejected');
  });

  it('changes nothing when DemoPay does not answer', async () => {
    expect(await decide('T-108')).toMatchObject({ cause: 'gateway_unreachable', fix: { kind: 'wait' } });
  });
});
