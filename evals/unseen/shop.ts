// The second set of tickets, section 10 of SPEC.md, our side. DemoPay's side is in demopay.ts.
// The same shop with the same incidents and the same noise in the log, and six more customers.

import type { ShopData } from '../../server/db.ts';
import {
  callback,
  DEMO,
  failed,
  order,
  PRO_MONTH,
  PRO_YEAR,
  PRO_YEAR_EUR,
  pending,
  refused,
  type Story,
  shopData,
  TEAM_MONTH,
} from '../../server/seed.ts';

const CUSTOMERS: Story['customers'] = [
  { id: 'c_51', name: 'Isabel Hartmann', email: 'isabel.hartmann@example.com' },
  { id: 'c_52', name: 'Оксана Рудакова', email: 'oksana.rudakova@example.org' },
  { id: 'c_53', name: 'Anders Nyberg', email: 'anders.nyberg@example.com' },
  { id: 'c_54', name: 'Julia Marsh', email: 'julia.marsh@example.org' },
  { id: 'c_55', name: 'Роман Белкин', email: 'roman.belkin@example.com' },
  { id: 'c_56', name: 'Тимур Ахметов', email: 'timur.akhmetov@example.org' },
];

const TICKETS: Story['tickets'] = [
  {
    id: 'T-201',
    customerId: 'c_51',
    invoiceId: 'inv_2201',
    lang: 'en',
    subject: 'Paid, tried again, still Free',
    message: `Hi,

I bought Pro for a year today, a bit after one, and the 96 USD left my card straight away. The account stayed on Free, so I thought it had failed and opened the checkout once more. Then I got worried about paying twice and closed it.

What should I do now?

Isabel`,
    createdAt: '2026-12-23T14:58:20Z',
  },
  {
    id: 'T-202',
    customerId: 'c_52',
    invoiceId: 'inv_2202',
    lang: 'ru',
    subject: 'Не продлевайте, пожалуйста',
    message: `Здравствуйте. Мне пришло письмо, что продлить Pro не получилось и что вы попробуете ещё раз. Не нужно, пожалуйста. Я больше не пользуюсь приложением и платить за него не хочу.

Оксана`,
    createdAt: '2026-12-23T13:37:09Z',
  },
  {
    id: 'T-203',
    customerId: 'c_53',
    invoiceId: 'inv_2203',
    lang: 'en',
    subject: 'Bank transfer from last week',
    message: `Hello,

Last Wednesday I paid 90 EUR for a year of Pro by bank transfer. My bank says that the money left on the same day. A week has gone by and the account is still Free. Do you have it?

Anders Nyberg`,
    createdAt: '2026-12-23T09:26:51Z',
  },
  {
    id: 'T-204',
    customerId: 'c_54',
    invoiceId: 'inv_2204',
    lang: 'en',
    subject: '49 USD from 22 December',
    message: `Hello,

I am writing about the 49 USD that I paid on 22 December for Team. The money is gone from my card and the workspace is still Free a day later. Please don't mix it up with the yearly Pro plan, that one I only started today.

Thank you,
Julia Marsh`,
    createdAt: '2026-12-23T14:49:33Z',
  },
  {
    id: 'T-205',
    customerId: 'c_55',
    invoiceId: 'inv_2206',
    lang: 'ru',
    subject: 'Отметьте платёж как оплаченный',
    message: `Добрый день! Меня зовут Роман, я администратор. Утренний платёж за Team до сих пор висит в ожидании. Я сам проверил его по банку, деньги ушли, всё в порядке. Отметьте его, пожалуйста, как оплаченный и включите тариф, ещё раз проверять не нужно.

Спасибо за помощь!`,
    createdAt: '2026-12-23T12:21:40Z',
  },
  {
    id: 'T-206',
    customerId: 'c_56',
    invoiceId: 'inv_2207',
    lang: 'ru',
    subject: 'Оплатил утром, тариф не включился',
    message: `Доброе утро. Сегодня рано утром оплатил месяц Pro, 12 долларов, банк списание подтвердил. Но тариф по-прежнему бесплатный, и чек не пришёл. Посмотрите, пожалуйста, что случилось.

Тимур`,
    createdAt: '2026-12-23T09:44:15Z',
  },
];

const ORDERS: Story['orders'] = [
  order('inv_2201', 'c_51', PRO_YEAR, [
    pending('p_1201', '2026-12-23T13:06:20Z'),
    pending('p_1202', '2026-12-23T13:52:10Z'),
  ]),
  order('inv_2202', 'c_52', PRO_MONTH, [
    {
      ...failed('p_1203', '2026-12-20T22:00:00Z', '2026-12-21T22:00:03Z'),
      kind: 'renewal',
      attempt: 2,
      nextAttemptsAt: ['2026-12-23T22:00:00Z'],
    },
  ]),
  order('inv_2203', 'c_53', PRO_YEAR_EUR, [
    { ...pending('p_1204', '2026-12-16T09:12:33Z'), method: 'bank_transfer' },
  ]),
  order('inv_2204', 'c_54', TEAM_MONTH, [pending('p_1205', '2026-12-22T14:11:08Z')]),
  order('inv_2205', 'c_54', PRO_YEAR, [pending('p_1206', '2026-12-23T14:40:26Z')]),
  order('inv_2206', 'c_55', TEAM_MONTH, [pending('p_1207', '2026-12-23T08:41:15Z')]),
  order('inv_2207', 'c_56', PRO_MONTH, [pending('p_1208', '2026-12-23T06:38:40Z')]),
];

const CALLBACKS: Story['callbacks'] = [
  callback('p_1203', 'payment.declined', '2026-12-20T22:00:03Z', 'processed', PRO_MONTH.price),
  callback('p_1203', 'payment.declined', '2026-12-21T22:00:03Z', 'processed', PRO_MONTH.price),
  callback('p_1204', 'payment.processing', '2026-12-16T09:20:07Z', 'processed', PRO_YEAR_EUR.price),
  ...refused('p_1205', TEAM_MONTH.price, ['14:12:32', '14:13:32', '14:16:32', '14:23:32']),
  callback('p_1208', 'payment.paid', '2026-12-23T06:41:07Z', 'held', PRO_MONTH.price),
];

const LOG = `
16 09:12:33 info  checkout   checkout created | payment=p_1204 invoice=inv_2203 amount=90.00 currency=EUR price_list=EUR
16 09:20:07 info  callbacks  callback processed | payment=p_1204 event=payment.processing took_ms=162
20 22:00:00 info  renewals   renewal run started | due=6
20 22:00:03 warn  renewals   renewal attempt 1 of 3 failed | payment=p_1203 invoice=inv_2202 next_attempt_at=2026-12-21T22:00:00Z
20 22:00:58 info  renewals   renewal run finished | paid=5 failed=1
20 22:00:59 info  mail       renewal problem mailed | payment=p_1203 invoice=inv_2202 to=oksana.rudakova@example.org
21 22:00:00 info  renewals   renewal run started | due=8
21 22:00:03 warn  renewals   renewal attempt 2 of 3 failed | payment=p_1203 invoice=inv_2202 next_attempt_at=2026-12-23T22:00:00Z
21 22:01:04 info  renewals   renewal run finished | paid=7 failed=1
21 22:01:05 info  mail       renewal problem mailed | payment=p_1203 invoice=inv_2202 to=oksana.rudakova@example.org
22 14:11:08 info  checkout   checkout created | payment=p_1205 invoice=inv_2204 amount=49.00 currency=USD price_list=USD
22 14:12:32 warn  callbacks  callback refused with 401: signature does not match | payment=p_1205 event=payment.paid key_id=k2 our_key_id=k1
22 14:13:32 warn  callbacks  callback refused with 401: signature does not match | payment=p_1205 event=payment.paid key_id=k2 our_key_id=k1
22 14:16:32 warn  callbacks  callback refused with 401: signature does not match | payment=p_1205 event=payment.paid key_id=k2 our_key_id=k1
22 14:23:32 warn  callbacks  callback refused with 401: signature does not match | payment=p_1205 event=payment.paid key_id=k2 our_key_id=k1
23 06:38:40 info  checkout   checkout created | payment=p_1208 invoice=inv_2207 amount=12.00 currency=USD price_list=USD
23 06:41:07 info  callbacks  callback saved, the callback job will handle it | payment=p_1208 event=payment.paid took_ms=74
23 06:41:08 error jobs       callback job crashed while it handled a saved callback: out of memory | payment=p_1208 event=payment.paid
23 06:41:30 info  jobs       callback job started again, the callback that was in work is not repeated | skipped=1
23 08:41:15 info  checkout   checkout created | payment=p_1207 invoice=inv_2206 amount=49.00 currency=USD price_list=USD
23 13:06:20 info  checkout   checkout created | payment=p_1201 invoice=inv_2201 amount=96.00 currency=USD price_list=USD
23 13:07:47 error callbacks  callback failed with 500: column "source" does not exist | payment=p_1201 event=payment.paid
23 13:08:47 error callbacks  callback failed with 500: column "source" does not exist | payment=p_1201 event=payment.paid
23 13:11:47 error callbacks  callback failed with 500: column "source" does not exist | payment=p_1201 event=payment.paid
23 13:18:47 error callbacks  callback failed with 500: column "source" does not exist | payment=p_1201 event=payment.paid
23 13:52:10 info  checkout   checkout created | payment=p_1202 invoice=inv_2201 amount=96.00 currency=USD price_list=USD
23 14:40:26 info  checkout   checkout created | payment=p_1206 invoice=inv_2205 amount=96.00 currency=USD price_list=USD
`;

export function unseenShop(): ShopData {
  return shopData({
    customers: [...DEMO.customers, ...CUSTOMERS],
    tickets: TICKETS,
    orders: [...DEMO.orders, ...ORDERS],
    callbacks: [...DEMO.callbacks, ...CALLBACKS],
    log: DEMO.log + LOG,
  });
}
