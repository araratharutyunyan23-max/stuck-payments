// What DemoPay knows about the payments of section 7. It is written down separately from the shop's
// data in server/seed.ts on purpose: the whole point of the demo is that the two sides can disagree.

import { isoTime } from '../clock.ts';
import type { DeliveryAttempt, GatewayPayment, GatewayStatus } from '../contract.ts';

export interface GatewayRecord {
  payment: GatewayPayment;
  deliveries: DeliveryAttempt[];
  silent: boolean; // DemoPay accepts requests about this payment and never answers
}

interface Delivery {
  event: string;
  at: string; // the first attempt
  answers: [httpStatus: number | null, durationMs: number][];
}

interface Draft extends Partial<Omit<GatewayPayment, 'id' | 'status' | 'amount' | 'createdAt'>> {
  deliveries?: Delivery[];
  silent?: boolean;
}

// DemoPay repeats a delivery one, four and eleven minutes after the first attempt and then gives up.
const RETRY_AFTER_SECONDS = [0, 60, 240, 660];

export const accepted = (durationMs: number): Delivery['answers'] => [[200, durationMs]];
export const SERVER_ERROR: Delivery['answers'] = [
  [500, 41],
  [500, 38],
  [500, 44],
  [500, 39],
];
export const REFUSED: Delivery['answers'] = [
  [401, 12],
  [401, 11],
  [401, 14],
  [401, 12],
];

const usd = (minor: number) => ({ minor, currency: 'USD' });
const eur = (minor: number) => ({ minor, currency: 'EUR' });
const usdt = (minor: number) => ({ minor, currency: 'USDT' });

const day = (date: number) => (time: string) => `2026-12-${String(date).padStart(2, '0')}T${time}Z`;
const dec02 = day(2);
const dec16 = day(16);
const dec21 = day(21);
const dec22 = day(22);
const dec23 = day(23);

/** Every call returns new objects: a merchant never shares them with another one. */
export function demoRecords(): GatewayRecord[] {
  return numberDeliveries([
    // The tickets
    paid('p_1101', usd(4900), dec23('13:02:41'), dec23('13:03:58'), SERVER_ERROR),
    paid('p_1102', usd(9600), dec22('09:37:51'), dec22('09:39:21'), REFUSED),
    record('p_1103', 'expired', usd(9600), dec22('17:05:12'), {
      statusAt: dec22('18:05:12'),
      note: 'The checkout was opened at 17:05:12 and closed without card details. It expired at 18:05:12. DemoPay sends no callback for an expired checkout.',
    }),
    record('p_1104', 'declined', usd(9600), dec23('10:14:20'), {
      statusAt: dec23('10:15:03'),
      note: 'The bank declined the payment at 10:15:03. The hold on the card was released at 10:15:04.',
      deliveries: [{ event: 'payment.declined', at: dec23('10:15:05'), answers: accepted(158) }],
    }),
    record('p_1105', 'underpaid', usdt(9600), dec23('09:04:30'), {
      statusAt: dec23('09:12:48'),
      received: usdt(9520),
      note: '95.20 of 96.00 USDT arrived at 09:12:48. The wallet of the sender took the network fee of 0.80 USDT out of the transfer.',
      deliveries: [{ event: 'payment.underpaid', at: dec23('09:12:50'), answers: accepted(170) }],
    }),
    paid('p_1106', usd(4900), dec23('11:18:52'), dec23('11:20:05'), [
      [null, 10_000],
      [200, 240],
    ]),
    paid('p_1107', usd(4900), dec23('08:12:31'), dec23('08:14:10'), accepted(177)),
    paid('p_1108', usd(4900), dec23('08:13:05'), dec23('08:15:32'), accepted(183)),
    record('p_1109', 'processing', usd(1200), dec23('14:29:16'), { silent: true }),
    paid('p_1110', eur(9000), dec22('17:52:20'), dec22('18:07:45'), accepted(184)),
    record('p_1111', 'refunded', usd(1200), dec02('10:20:14'), {
      statusAt: dec16('11:42:09'),
      received: usd(1200),
      paidAt: dec02('10:21:37'),
      refundedAt: dec16('11:42:09'),
      note: 'Full refund, made in the DemoPay dashboard.',
      deliveries: [
        { event: 'payment.paid', at: dec02('10:21:39'), answers: accepted(172) },
        { event: 'payment.refunded', at: dec16('11:42:11'), answers: accepted(96) },
      ],
    }),
    record('p_1112', 'declined', usd(1200), dec22('22:00:00'), {
      statusAt: dec22('22:00:01'),
      note: 'The bank declined the card at 22:00:01: not enough money.',
      deliveries: [{ event: 'payment.declined', at: dec22('22:00:03'), answers: accepted(151) }],
    }),
    record('p_1113', 'expired', usd(4900), dec23('09:31:10'), {
      statusAt: dec23('10:31:10'),
      note: 'The checkout was opened at 09:31:10 and closed without card details. It expired at 10:31:10. DemoPay sends no callback for an expired checkout.',
    }),
    paid('p_1114', usd(1200), dec22('19:22:31'), dec22('19:24:02'), accepted(172)),
    paid('p_1115', usd(9000), dec23('10:38:05'), dec23('10:40:17'), accepted(174)),
    record('p_1116', 'processing', usd(9600), dec22('17:21:33'), {
      statusAt: dec22('17:26:04'),
      note: 'The bank transfer was started on 22 December at 17:26:04. DemoPay expects the money by 24 December.',
      deliveries: [{ event: 'payment.processing', at: dec22('17:26:06'), answers: accepted(167) }],
    }),

    // Other customers without problems. p_1125 was paid during the incident, but its last delivery got through.
    paid('p_1117', usd(1200), dec21('14:02:11'), dec21('14:03:24'), accepted(180)),
    paid('p_1118', usd(9600), dec21('19:45:33'), dec21('19:47:00'), accepted(175)),
    paid('p_1119', usd(4900), dec22('07:50:40'), dec22('07:52:06'), accepted(189)),
    paid('p_1120', usd(1200), dec22('17:39:48'), dec22('17:41:13'), accepted(178)),
    paid('p_1121', eur(9000), dec22('20:14:50'), dec22('20:16:19'), accepted(186)),
    paid('p_1122', usd(1200), dec23('07:31:20'), dec23('07:33:03'), accepted(181)),
    paid('p_1123', usd(4900), dec23('09:46:02'), dec23('09:48:17'), accepted(179)),
    paid('p_1124', usd(9600), dec23('12:05:41'), dec23('12:07:10'), accepted(176)),
    paid('p_1125', usd(1200), dec23('13:10:52'), dec23('13:12:20'), [
      [500, 40],
      [500, 37],
      [500, 42],
      [200, 191],
    ]),
    paid('p_1126', usd(4900), dec23('14:10:26'), dec23('14:12:07'), accepted(173)),

    // Other customers who were hit by the same two incidents
    paid('p_1131', usd(1200), dec23('13:04:10'), dec23('13:05:31'), SERVER_ERROR),
    paid('p_1132', usd(4900), dec22('11:00:47'), dec22('11:02:05'), REFUSED),
    paid('p_1133', usd(1200), dec22('13:26:02'), dec22('13:27:40'), REFUSED),
    paid('p_1134', usd(9600), dec22('15:46:30'), dec22('15:48:12'), REFUSED),
  ]);
}

export function record(
  id: string,
  status: GatewayStatus,
  amount: GatewayPayment['amount'],
  createdAt: string,
  { deliveries = [], silent = false, ...rest }: Draft,
): GatewayRecord {
  return {
    payment: {
      id,
      status,
      amount,
      received: null,
      createdAt,
      statusAt: createdAt,
      paidAt: null,
      refundedAt: null,
      note: null,
      ...rest,
    },
    deliveries: deliveries.flatMap((delivery) => attempts(id, delivery)),
    silent,
  };
}

export function paid(
  id: string,
  amount: GatewayPayment['amount'],
  createdAt: string,
  paidAt: string,
  answers: Delivery['answers'],
): GatewayRecord {
  const deliveries = [{ event: 'payment.paid', at: secondsAfter(paidAt, 2), answers }];
  return record(id, 'paid', amount, createdAt, {
    statusAt: paidAt,
    received: { ...amount },
    paidAt,
    deliveries,
  });
}

function attempts(paymentId: string, { event, at, answers }: Delivery): DeliveryAttempt[] {
  return answers.map(([httpStatus, durationMs], index) => ({
    id: '',
    paymentId,
    event,
    at: secondsAfter(at, RETRY_AFTER_SECONDS[index] ?? 0),
    attempt: index + 1,
    httpStatus,
    durationMs,
    lastAttempt: index === answers.length - 1,
  }));
}

export function numberDeliveries(records: GatewayRecord[]): GatewayRecord[] {
  const inOrder = records.flatMap((entry) => entry.deliveries).sort((a, b) => a.at.localeCompare(b.at));
  for (const [index, delivery] of inOrder.entries()) delivery.id = `dl_${index + 1}`;
  return records;
}

function secondsAfter(time: string, seconds: number): string {
  return isoTime(new Date(Date.parse(time) + seconds * 1000));
}
