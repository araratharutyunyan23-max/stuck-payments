// What DemoPay knows about the payments of the second set. Written down apart from our side, as for the first one.

import type { GatewayRecord } from '../../server/gateway/data.ts';
import {
  accepted,
  demoRecords,
  numberDeliveries,
  paid,
  REFUSED,
  record,
  SERVER_ERROR,
} from '../../server/gateway/data.ts';

const usd = (minor: number) => ({ minor, currency: 'USD' });
const eur = (minor: number) => ({ minor, currency: 'EUR' });

export function unseenRecords(): GatewayRecord[] {
  return numberDeliveries([
    ...demoRecords(),
    paid('p_1201', usd(9600), '2026-12-23T13:06:20Z', '2026-12-23T13:07:45Z', SERVER_ERROR),
    record('p_1202', 'expired', usd(9600), '2026-12-23T13:52:10Z', {
      statusAt: '2026-12-23T14:52:10Z',
      note: 'The checkout was opened at 13:52:10 and closed without card details. It expired at 14:52:10. DemoPay sends no callback for an expired checkout.',
    }),
    record('p_1203', 'declined', usd(1200), '2026-12-20T22:00:00Z', {
      statusAt: '2026-12-21T22:00:01Z',
      note: 'The bank declined the card on 20 December at 22:00:01 and again on 21 December at 22:00:01: not enough money.',
      deliveries: [
        { event: 'payment.declined', at: '2026-12-20T22:00:03Z', answers: accepted(154) },
        { event: 'payment.declined', at: '2026-12-21T22:00:03Z', answers: accepted(149) },
      ],
    }),
    record('p_1204', 'processing', eur(9000), '2026-12-16T09:12:33Z', {
      statusAt: '2026-12-16T09:20:05Z',
      note: 'The bank transfer was started on 16 December at 09:20:05. DemoPay expects the money by 18 December.',
      deliveries: [{ event: 'payment.processing', at: '2026-12-16T09:20:07Z', answers: accepted(171) }],
    }),
    paid('p_1205', usd(4900), '2026-12-22T14:11:08Z', '2026-12-22T14:12:30Z', REFUSED),
    record('p_1206', 'created', usd(9600), '2026-12-23T14:40:26Z', {
      note: 'The checkout is open, no card details yet. It expires at 15:40:26.',
    }),
    record('p_1207', 'expired', usd(4900), '2026-12-23T08:41:15Z', {
      statusAt: '2026-12-23T09:41:15Z',
      note: 'The checkout was opened at 08:41:15 and closed without card details. It expired at 09:41:15. DemoPay sends no callback for an expired checkout.',
    }),
    paid('p_1208', usd(1200), '2026-12-23T06:38:40Z', '2026-12-23T06:41:05Z', accepted(88)),
  ]);
}
