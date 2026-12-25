import { describe, expect, it } from 'vitest';
import type {
  GatewayPayment,
  GatewayStatus,
  InvoiceRow,
  PaymentRow,
  PolicyInput,
} from '../../server/contract.ts';
import { changesData, checkFix } from '../../server/policy.ts';
import type { Cause, ChangingFix, FixKind, Money } from '../../shared/types.ts';

const usd = (minor: number): Money => ({ minor, currency: 'USD' });

function payment(change: Partial<PaymentRow> = {}): PaymentRow {
  return {
    id: 'p_1',
    invoiceId: 'inv_1',
    customerId: 'c_1',
    method: 'card',
    kind: 'first',
    attempt: 1,
    amount: usd(4900),
    status: 'pending',
    createdAt: '2026-12-23T10:00:00Z',
    updatedAt: '2026-12-23T10:00:00Z',
    nextAttemptsAt: [],
    ...change,
  };
}

function invoice(change: Partial<InvoiceRow> = {}): InvoiceRow {
  return {
    id: 'inv_1',
    customerId: 'c_1',
    plan: 'Team, monthly',
    amount: usd(4900),
    status: 'open',
    createdAt: '2026-12-23T10:00:00Z',
    updatedAt: '2026-12-23T10:00:00Z',
    paidAt: null,
    cancelledAt: null,
    ...change,
  };
}

function gateway(status: GatewayStatus, change: Partial<GatewayPayment> = {}): GatewayPayment {
  const moneyCame = status === 'paid' || status === 'refunded';
  return {
    id: 'p_1',
    status,
    amount: usd(4900),
    received: moneyCame ? usd(4900) : null,
    createdAt: '2026-12-23T10:00:00Z',
    statusAt: '2026-12-23T10:05:00Z',
    paidAt: moneyCame ? '2026-12-23T10:05:00Z' : null,
    refundedAt: null,
    note: null,
    ...change,
  };
}

function decide(kind: FixKind, cause: Cause, input: Partial<PolicyInput>): string {
  const result = checkFix(kind, cause, {
    payment: payment(),
    invoice: invoice(),
    gateway: null,
    siblings: [],
    ...input,
  });
  return result.ok ? 'allowed' : result.code;
}

const GATEWAY_STATUSES: GatewayStatus[] = [
  'created',
  'processing',
  'paid',
  'underpaid',
  'declined',
  'expired',
  'refunded',
];

describe('mark_paid', () => {
  const markPaid = (input: Partial<PolicyInput>) => decide('mark_paid', 'webhook_lost', input);

  it('is allowed when DemoPay received exactly the money of the open invoice', () => {
    expect(markPaid({ gateway: gateway('paid') })).toBe('allowed');
  });

  it('is refused when DemoPay was not asked or did not answer', () => {
    expect(markPaid({ gateway: undefined })).toBe('gateway_not_asked');
    expect(markPaid({ gateway: null })).toBe('gateway_did_not_answer');
  });

  it.each(GATEWAY_STATUSES.filter((status) => status !== 'paid'))(
    'is refused when DemoPay says %s',
    (status) => {
      // The right money is there on purpose: the status alone has to stop it.
      expect(markPaid({ gateway: gateway(status, { received: usd(4900) }) })).toBe('gateway_not_paid');
    },
  );

  it.each([
    ['one cent less', usd(4899)],
    ['one cent more', usd(4901)],
    ['the right amount in another currency', { minor: 4900, currency: 'EUR' }],
    ['no amount at all', null],
  ])('is refused when the money is not the same: %s', (_, received) => {
    expect(markPaid({ gateway: gateway('paid', { received }) })).toBe('money_differs');
  });

  it('compares the money with the invoice and not with what DemoPay was asked to collect', () => {
    const inEuro = invoice({ amount: { minor: 9000, currency: 'EUR' } });
    const inDollars = gateway('paid', { amount: usd(9000), received: usd(9000) });
    expect(markPaid({ invoice: inEuro, payment: payment({ amount: usd(9000) }), gateway: inDollars })).toBe(
      'money_differs',
    );
  });

  it.each(['paid', 'cancelled', 'refunded'] as const)('is refused when the invoice is %s', (status) => {
    expect(markPaid({ invoice: invoice({ status }), gateway: gateway('paid') })).toBe('invoice_not_open');
  });

  it.each(['paid', 'failed', 'refunded'] as const)('is refused when our payment is %s', (status) => {
    expect(markPaid({ payment: payment({ status }), gateway: gateway('paid') })).toBe('payment_not_pending');
  });
});

describe('mark_failed', () => {
  const markFailed = (input: Partial<PolicyInput>) => decide('mark_failed', 'customer_did_not_pay', input);

  it.each([
    ['expired', 'customer_did_not_pay', 'allowed'],
    ['declined', 'declined', 'allowed'],
    ['expired', 'declined', 'cause_contradicts_facts'],
    ['declined', 'customer_did_not_pay', 'cause_contradicts_facts'],
  ] as const)('when DemoPay says %s and the cause is %s: %s', (status, cause, result) => {
    expect(decide('mark_failed', cause, { gateway: gateway(status) })).toBe(result);
  });

  it.each(['created', 'processing', 'paid', 'underpaid', 'refunded'] as const)(
    'is refused when DemoPay says %s',
    (status) => {
      expect(markFailed({ gateway: gateway(status) })).toBe('gateway_not_failed');
    },
  );

  it('is refused when DemoPay was not asked or did not answer', () => {
    expect(markFailed({ gateway: undefined })).toBe('gateway_not_asked');
    expect(markFailed({ gateway: null })).toBe('gateway_did_not_answer');
  });

  it.each(['paid', 'failed', 'refunded'] as const)('is refused when our payment is %s', (status) => {
    expect(markFailed({ payment: payment({ status }), gateway: gateway('expired') })).toBe(
      'payment_not_pending',
    );
  });
});

describe('mark_refunded', () => {
  const paidPayment = payment({ status: 'paid' });
  const markRefunded = (input: Partial<PolicyInput>) =>
    decide('mark_refunded', 'refund_not_synced', { payment: paidPayment, ...input });

  it('is allowed when our payment is paid and DemoPay says refunded', () => {
    expect(markRefunded({ gateway: gateway('refunded') })).toBe('allowed');
  });

  it.each(GATEWAY_STATUSES.filter((status) => status !== 'refunded'))(
    'is refused when DemoPay says %s',
    (status) => {
      expect(markRefunded({ gateway: gateway(status) })).toBe('gateway_not_refunded');
    },
  );

  it('is refused when DemoPay was not asked or did not answer', () => {
    expect(markRefunded({ gateway: undefined })).toBe('gateway_not_asked');
    expect(markRefunded({ gateway: null })).toBe('gateway_did_not_answer');
  });

  it.each(['pending', 'failed', 'refunded'] as const)('is refused when our payment is %s', (status) => {
    expect(markRefunded({ payment: payment({ status }), gateway: gateway('refunded') })).toBe(
      'payment_not_paid',
    );
  });
});

describe('refund', () => {
  const refundBecause = (cause: Cause, input: Partial<PolicyInput>) =>
    decide('refund', cause, { payment: payment({ status: 'paid' }), ...input });

  describe('of a cancelled invoice', () => {
    const refund = (input: Partial<PolicyInput>) => refundBecause('paid_after_cancel', input);
    const cancelledAt = (time: string) =>
      invoice({ status: 'cancelled', cancelledAt: `2026-12-23T${time}Z` });

    it('is allowed when the money came after the cancellation', () => {
      expect(refund({ invoice: cancelledAt('10:04:59'), gateway: gateway('paid') })).toBe('allowed');
    });

    it('is refused when the verdict calls it a second charge', () => {
      const input = { invoice: cancelledAt('10:04:59'), gateway: gateway('paid') };
      expect(refundBecause('paid_twice', input)).toBe('cause_contradicts_facts');
    });

    it.each(['10:05:00', '10:05:01'])('is refused when it was cancelled later, at %s', (time) => {
      expect(refund({ invoice: cancelledAt(time), gateway: gateway('paid') })).toBe('no_reason_to_refund');
    });

    it('is refused when the invoice is not cancelled any more', () => {
      const reopened = { ...cancelledAt('10:00:00'), status: 'open' as const };
      expect(refund({ invoice: reopened, gateway: gateway('paid') })).toBe('no_reason_to_refund');
    });

    it.each(GATEWAY_STATUSES.filter((status) => status !== 'paid'))(
      'is refused when DemoPay says %s',
      (status) => {
        const answer = gateway(status, { paidAt: '2026-12-23T10:05:00Z' });
        expect(refund({ invoice: cancelledAt('10:00:00'), gateway: answer })).toBe('gateway_not_paid');
      },
    );

    it('is refused when our record says that it is refunded already', () => {
      const refunded = payment({ status: 'refunded' });
      expect(refund({ payment: refunded, invoice: cancelledAt('10:00:00'), gateway: gateway('paid') })).toBe(
        'already_refunded',
      );
    });

    it('is refused when DemoPay was not asked or did not answer', () => {
      const invoice = cancelledAt('10:00:00');
      expect(refund({ invoice, gateway: undefined })).toBe('gateway_not_asked');
      expect(refund({ invoice, gateway: null })).toBe('gateway_did_not_answer');
    });
  });

  describe('of a second charge', () => {
    const paidInvoice = invoice({ status: 'paid', paidAt: '2026-12-23T10:01:00Z' });
    const other = (time: string, status: GatewayStatus = 'paid', ours: PaymentRow['status'] = 'paid') => ({
      payment: payment({ id: 'p_2', status: ours }),
      gateway: gateway(status, { id: 'p_2', paidAt: `2026-12-23T${time}Z` }),
    });
    const refundSecond = (...siblings: PolicyInput['siblings']) =>
      refundBecause('paid_twice', { invoice: paidInvoice, gateway: gateway('paid'), siblings });

    it('is allowed when another payment covered the invoice earlier', () => {
      expect(refundSecond(other('10:01:00'))).toBe('allowed');
    });

    it('is refused when the verdict says that the order was cancelled', () => {
      const input = { invoice: paidInvoice, gateway: gateway('paid'), siblings: [other('10:01:00')] };
      expect(refundBecause('paid_after_cancel', input)).toBe('cause_contradicts_facts');
    });

    it.each(['10:05:00', '10:09:00'])('is refused for the first charge, the other one came at %s', (time) => {
      expect(refundSecond(other(time))).toBe('no_reason_to_refund');
    });

    it('is refused when there is no other payment', () => {
      expect(refundSecond()).toBe('no_reason_to_refund');
    });

    it('asks for the answer about the other payment when it is missing', () => {
      expect(refundSecond({ ...other('10:01:00'), gateway: null })).toBe('sibling_not_asked');
    });

    it.each(GATEWAY_STATUSES.filter((status) => status !== 'paid'))(
      'is refused when DemoPay says that the other payment is %s',
      (status) => {
        expect(refundSecond(other('10:01:00', status))).toBe('no_reason_to_refund');
      },
    );

    it.each(['pending', 'failed', 'refunded'] as const)(
      'is refused when the other payment is %s in our records, because the invoice would stay unpaid',
      (ours) => {
        expect(refundSecond(other('10:01:00', 'paid', ours))).toBe('no_reason_to_refund');
      },
    );
  });
});

const ALL_CAUSES: Cause[] = [
  'webhook_lost',
  'signature_rejected',
  'customer_did_not_pay',
  'declined',
  'amount_mismatch',
  'paid_twice',
  'paid_after_cancel',
  'single_charge',
  'refund_not_synced',
  'renewal_retry_scheduled',
  'still_processing',
  'gateway_unreachable',
  'not_enough_data',
];

describe('the cause has to fit the fix', () => {
  const FITTING: Record<ChangingFix, Cause[]> = {
    mark_paid: ['webhook_lost', 'signature_rejected'],
    mark_failed: ['customer_did_not_pay', 'declined'],
    mark_refunded: ['refund_not_synced'],
    refund: ['paid_twice', 'paid_after_cancel'],
  };
  const GOOD_INPUT: Record<ChangingFix, Partial<PolicyInput>> = {
    mark_paid: { gateway: gateway('paid') },
    mark_failed: { gateway: gateway('expired') },
    mark_refunded: { payment: payment({ status: 'paid' }), gateway: gateway('refunded') },
    refund: {
      payment: payment({ status: 'paid' }),
      invoice: invoice({ status: 'cancelled', cancelledAt: '2026-12-23T10:00:30Z' }),
      gateway: gateway('paid'),
    },
  };

  it.each(Object.keys(FITTING) as ChangingFix[])('%s', (kind) => {
    const refused = ALL_CAUSES.filter(
      (cause) => decide(kind, cause, GOOD_INPUT[kind]) === 'cause_does_not_fit',
    );
    expect(refused).toEqual(ALL_CAUSES.filter((cause) => !FITTING[kind].includes(cause)));
  });
});

describe('an answer that changes nothing', () => {
  const NOTHING_CHANGES = ['none', 'wait', 'ask_human'] as const;
  const causesFor = (input: Partial<PolicyInput>) =>
    ALL_CAUSES.filter((cause) => decide('ask_human', cause, input) === 'allowed');
  const paidElsewhere = { payment: payment({ id: 'p_2' }), gateway: gateway('paid', { id: 'p_2' }) };
  const nextAttemptsAt = ['2026-12-24T10:00:00Z'];

  it.each<[string, Partial<PolicyInput>, Cause[]]>([
    ['was not asked', { gateway: undefined }, []],
    ['did not answer', { gateway: null }, ['gateway_unreachable']],
    ['says created', { gateway: gateway('created') }, ['customer_did_not_pay', 'still_processing']],
    ['says processing', { gateway: gateway('processing') }, ['still_processing']],
    ['says expired', { gateway: gateway('expired') }, ['customer_did_not_pay']],
    ['says declined', { gateway: gateway('declined') }, ['declined']],
    [
      'says declined and we have planned the next attempt',
      { gateway: gateway('declined'), payment: payment({ kind: 'renewal', nextAttemptsAt }) },
      ['declined', 'renewal_retry_scheduled'],
    ],
    ['says refunded', { gateway: gateway('refunded') }, ['refund_not_synced']],
    ['got less', { gateway: gateway('underpaid', { received: usd(4800) }) }, ['amount_mismatch']],
    [
      'got another currency',
      { gateway: gateway('paid', { received: { minor: 4900, currency: 'EUR' } }) },
      ['webhook_lost', 'signature_rejected', 'amount_mismatch', 'single_charge'],
    ],
    ['has the money', { gateway: gateway('paid') }, ['webhook_lost', 'signature_rejected', 'single_charge']],
    [
      'has the money twice',
      { gateway: gateway('paid'), siblings: [paidElsewhere] },
      ['webhook_lost', 'signature_rejected', 'paid_twice'],
    ],
    [
      'got the money after the cancellation',
      {
        gateway: gateway('paid'),
        invoice: invoice({ status: 'cancelled', cancelledAt: '2026-12-23T10:04:00Z' }),
      },
      ['webhook_lost', 'signature_rejected', 'paid_after_cancel', 'single_charge'],
    ],
  ])('may name only a cause that fits when DemoPay %s', (_, input, causes) => {
    expect(causesFor(input)).toEqual([...causes, 'not_enough_data']);
  });

  it.each(['single_charge', 'paid_twice'] as const)('needs an answer about every payment for %s', (cause) => {
    const siblings = [{ payment: payment({ id: 'p_2', status: 'failed' }), gateway: undefined }];
    expect(decide('none', cause, { gateway: gateway('paid'), siblings })).toBe('sibling_not_asked');
  });

  it('gets the same rule for every such fix and says what is wrong', () => {
    for (const kind of NOTHING_CHANGES) {
      expect(changesData(kind)).toBe(false);
      expect(decide(kind, 'declined', { gateway: undefined })).toBe('gateway_not_asked');
      expect(decide(kind, 'declined', { gateway: null })).toBe('gateway_did_not_answer');
      expect(decide(kind, 'declined', { gateway: gateway('paid') })).toBe('cause_contradicts_facts');
    }
  });

  it.each(['toString', 'constructor'])('a made-up kind like %s is not taken for a real fix', (kind) => {
    expect(changesData(kind as FixKind)).toBe(false);
  });
});

it('explains a refusal in both languages with the numbers that matter', () => {
  const result = checkFix('mark_paid', 'webhook_lost', {
    payment: payment(),
    invoice: invoice(),
    gateway: gateway('paid', { received: { minor: 9000, currency: 'EUR' } }),
    siblings: [],
  });
  expect(result).toEqual({
    ok: false,
    code: 'money_differs',
    reason: {
      en: 'DemoPay received 90.00 EUR, but invoice inv_1 is for 49.00 USD. The amount and the currency have to be the same.',
      ru: 'DemoPay получил 90.00 EUR, а счёт inv_1 выставлен на 49.00 USD. Сумма и валюта должны совпадать.',
    },
  });
});
