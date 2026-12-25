import { createDemoClock, isoTime } from '../clock.ts';
import type { GatewayPayment } from '../contract.ts';
import { demoRecords, type GatewayRecord } from './data.ts';

export interface Refund {
  paymentId: string;
  amount: GatewayPayment['amount'];
  at: string;
}

export interface Merchant {
  find(paymentId: string): GatewayRecord | undefined;
  refundsOf(paymentId: string): Refund[];
  /** False when the money may not be moved: not paid, already refunded, or the key was used for another payment. */
  refund(payment: GatewayPayment, idempotencyKey: string): boolean;
}

/** One merchant's private copy of the data. Nothing is shared with the shop or with other merchants. */
export function createMerchant(data = demoRecords()): Merchant {
  const clock = createDemoClock();
  const records = new Map(data.map((record) => [record.payment.id, record]));
  const refunds = new Map<string, Refund>(); // by idempotency key

  return {
    find: (paymentId) => records.get(paymentId),
    refundsOf: (paymentId) => [...refunds.values()].filter((refund) => refund.paymentId === paymentId),
    refund(payment, idempotencyKey) {
      const earlier = refunds.get(idempotencyKey);
      if (earlier) return earlier.paymentId === payment.id;
      if (payment.status !== 'paid') return false;

      const at = isoTime(clock.now());
      payment.status = 'refunded';
      payment.statusAt = at;
      payment.refundedAt = at;
      refunds.set(idempotencyKey, { paymentId: payment.id, amount: payment.received ?? payment.amount, at });
      return true;
    },
  };
}
