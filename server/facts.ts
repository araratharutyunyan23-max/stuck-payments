// Turns rows into what a person sees: timeline entries and receipt lines, in both languages.
// An entry stands on the timeline at the moment when the thing got its present status.

import { formatAmount, formatMoney } from '../shared/money.ts';
import type { ChangingFix, FactKind, Localized, ReceiptLine, TimelineEntry } from '../shared/types.ts';
import type {
  DeliveryAttempt,
  GatewayPayment,
  GatewayStatus,
  InvoiceRow,
  InvoiceStatus,
  PaymentRow,
  PaymentStatus,
} from './contract.ts';
import type {
  AuditRow,
  CallbackOutcome,
  CallbackRow,
  CustomerRow,
  LogRow,
  SameSymptomRow,
  TicketRow,
} from './db.ts';

type Tone = TimelineEntry['tone'];

/* ---------- words ---------- */

export const PAYMENT_STATUS: Record<PaymentStatus, Localized> = {
  pending: { en: 'pending', ru: 'ждёт оплаты' },
  paid: { en: 'paid', ru: 'оплачен' },
  failed: { en: 'failed', ru: 'не прошёл' },
  refunded: { en: 'refunded', ru: 'деньги возвращены' },
};

export const INVOICE_STATUS: Record<InvoiceStatus, Localized> = {
  open: { en: 'open', ru: 'открыт' },
  paid: { en: 'paid', ru: 'оплачен' },
  cancelled: { en: 'cancelled', ru: 'отменён' },
  refunded: { en: 'refunded', ru: 'деньги возвращены' },
};

export const GATEWAY_STATUS: Record<GatewayStatus, Localized> = {
  created: { en: 'created', ru: 'создан' },
  processing: { en: 'processing', ru: 'в обработке' },
  paid: { en: 'paid', ru: 'оплачен' },
  underpaid: { en: 'underpaid', ru: 'оплачен не полностью' },
  declined: { en: 'declined', ru: 'отклонён банком' },
  expired: { en: 'expired', ru: 'срок оплаты истёк' },
  refunded: { en: 'refunded', ru: 'деньги возвращены' },
};

const GATEWAY_TONE: Record<GatewayStatus, Tone> = {
  created: 'neutral',
  processing: 'neutral',
  paid: 'good',
  underpaid: 'bad',
  declined: 'bad',
  expired: 'bad',
  refunded: 'neutral',
};

const PAYMENT_TONE: Record<PaymentStatus, Tone> = {
  pending: 'neutral',
  paid: 'good',
  failed: 'bad',
  refunded: 'neutral',
};

const CALLBACK: Record<CallbackOutcome, { kind: FactKind; tone: Tone; what: Localized }> = {
  processed: { kind: 'callback_ok', tone: 'good', what: { en: 'accepted', ru: 'принято' } },
  duplicate: {
    kind: 'callback_duplicate',
    tone: 'neutral',
    what: { en: 'came again', ru: 'пришло повторно' },
  },
  ignored: {
    kind: 'callback_ignored',
    tone: 'bad',
    what: { en: 'ignored, unknown event', ru: 'пропущено, событие неизвестно' },
  },
  held: {
    kind: 'callback_ignored',
    tone: 'bad',
    what: { en: 'saved, invoice left open', ru: 'сохранено, счёт остался открытым' },
  },
  rejected: {
    kind: 'callback_rejected',
    tone: 'bad',
    what: { en: 'refused, wrong signature', ru: 'отклонено, подпись не совпала' },
  },
};

export function callbackOutcome(outcome: CallbackOutcome): Localized {
  return CALLBACK[outcome].what;
}

const FIX_DONE: Record<ChangingFix, (paymentId: string) => Localized> = {
  mark_paid: (id) => ({ en: `Payment ${id} marked as paid`, ru: `Платёж ${id} отмечен как оплаченный` }),
  mark_failed: (id) => ({
    en: `Payment ${id} marked as failed`,
    ru: `Платёж ${id} отмечен как неоплаченный`,
  }),
  mark_refunded: (id) => ({
    en: `Payment ${id} marked as refunded`,
    ru: `У платежа ${id} отмечен возврат денег`,
  }),
  refund: (id) => ({ en: `Payment ${id} refunded`, ru: `Деньги за платёж ${id} возвращены` }),
};

export function same(text: string): Localized {
  return { en: text, ru: text };
}

/** What came and, if it is not the same, what was asked for: "95.20 of 96.00 USDT". */
function gatewayMoney({ amount, received }: GatewayPayment): Localized {
  if (!received || received.minor === amount.minor) return same(formatMoney(received ?? amount));
  const came = formatAmount(received.minor);
  return { en: `${came} of ${formatMoney(amount)}`, ru: `${came} из ${formatMoney(amount)}` };
}

const DAY = {
  en: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
  ru: new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
};

/** "23 Dec, 13:03:58" */
export function formatMoment(at: string): Localized {
  const date = new Date(at);
  const time = at.slice(11, 19);
  return { en: `${DAY.en.format(date)}, ${time}`, ru: `${DAY.ru.format(date)}, ${time}` };
}

/* ---------- timeline entries ---------- */

export function messageFact(ticket: TicketRow, customer: CustomerRow): TimelineEntry {
  return {
    ref: `ticket:${ticket.id}`,
    at: ticket.createdAt,
    lane: 'customer',
    kind: 'message',
    title: { en: `${customer.name} writes to support`, ru: `${customer.name} пишет в поддержку` },
    tone: 'neutral',
    paymentId: null,
  };
}

export function invoiceFact(invoice: InvoiceRow): TimelineEntry {
  const money = formatMoney(invoice.amount);
  const status = INVOICE_STATUS[invoice.status];
  return {
    ref: `invoice:${invoice.id}`,
    at: invoice.updatedAt,
    lane: 'shop',
    kind: 'invoice',
    title: {
      en: `Invoice ${invoice.id}, ${money}: ${status.en}`,
      ru: `Счёт ${invoice.id}, ${money}: ${status.ru}`,
    },
    tone: invoice.status === 'paid' ? 'good' : 'neutral',
    paymentId: null,
  };
}

export function paymentFact(payment: PaymentRow): TimelineEntry {
  const money = formatMoney(payment.amount);
  const status = PAYMENT_STATUS[payment.status];
  return {
    ref: `payment:${payment.id}`,
    at: payment.updatedAt,
    lane: 'shop',
    kind: 'payment',
    title: {
      en: `Our record ${payment.id}, ${money}: ${status.en}`,
      ru: `Платёж ${payment.id} у нас, ${money}: ${status.ru}`,
    },
    tone: PAYMENT_TONE[payment.status],
    paymentId: payment.id,
  };
}

export function callbackFact(callback: CallbackRow): TimelineEntry {
  const { kind, tone, what } = CALLBACK[callback.outcome];
  return {
    ref: `callback:${callback.id}`,
    at: callback.receivedAt,
    lane: 'shop',
    kind,
    title: { en: `Callback ${callback.event} ${what.en}`, ru: `Уведомление ${callback.event} ${what.ru}` },
    tone,
    paymentId: callback.paymentId,
  };
}

export function logFact(row: LogRow): TimelineEntry {
  return {
    ref: `log:${row.id}`,
    at: row.at,
    lane: 'shop',
    kind: 'log',
    title: same(row.message),
    tone: row.level === 'info' ? 'neutral' : 'bad',
    paymentId: row.paymentId,
  };
}

export function gatewayFact(payment: GatewayPayment): TimelineEntry {
  const status = GATEWAY_STATUS[payment.status];
  const money = gatewayMoney(payment);
  return {
    ref: `gateway:${payment.id}`,
    at: payment.statusAt,
    lane: 'gateway',
    kind: 'gateway_status',
    title: {
      en: `DemoPay about ${payment.id}: ${status.en}, ${money.en}`,
      ru: `DemoPay о платеже ${payment.id}: ${status.ru}, ${money.ru}`,
    },
    tone: GATEWAY_TONE[payment.status],
    paymentId: payment.id,
  };
}

/** DemoPay gave no useful answer. That is a fact too: a verdict may have to rest on it. */
export function gatewayErrorFact(paymentId: string, askedAt: string, error: Localized): TimelineEntry {
  return {
    ref: `gateway:${paymentId}`,
    at: askedAt,
    lane: 'gateway',
    kind: 'gateway_status',
    title: {
      en: `DemoPay about ${paymentId}: ${error.en}`,
      ru: `DemoPay о платеже ${paymentId}: ${error.ru}`,
    },
    tone: 'bad',
    paymentId,
  };
}

export function deliveryFact(delivery: DeliveryAttempt): TimelineEntry {
  const answer = deliveryAnswer(delivery);
  return {
    ref: `delivery:${delivery.id}`,
    at: delivery.at,
    lane: 'gateway',
    kind: 'delivery_attempt',
    title: {
      en: `Delivery ${delivery.attempt}, ${delivery.event}: ${answer.en}`,
      ru: `Доставка ${delivery.attempt}, ${delivery.event}: ${answer.ru}`,
    },
    tone: isAccepted(delivery) ? 'good' : 'bad',
    paymentId: delivery.paymentId,
    httpStatus: delivery.httpStatus,
  };
}

export function isAccepted({ httpStatus }: DeliveryAttempt): boolean {
  return httpStatus !== null && httpStatus >= 200 && httpStatus < 300;
}

export function deliveryAnswer({ httpStatus, durationMs }: DeliveryAttempt): Localized {
  if (httpStatus !== null) return same(`HTTP ${httpStatus}`);
  const seconds = Math.round(durationMs / 1000);
  return { en: `no answer in ${seconds} s`, ru: `нет ответа за ${seconds} с` };
}

export function sameSymptomFact(row: SameSymptomRow): TimelineEntry {
  return {
    ref: `payment:${row.paymentId}`,
    at: row.firstAt,
    lane: 'shop',
    kind: 'payment',
    title: {
      en: `Another payment, ${row.paymentId}: same error`,
      ru: `Другой платёж, ${row.paymentId}: та же ошибка`,
    },
    tone: 'bad',
    paymentId: row.paymentId,
  };
}

export function fixFact(fix: AuditRow): TimelineEntry {
  return {
    ref: `fix:${fix.proposalId}`,
    at: fix.at,
    lane: fix.kind === 'refund' ? 'gateway' : 'shop',
    kind: 'fix_applied',
    title: fixDone(fix.kind, fix.paymentId),
    tone: 'good',
    paymentId: fix.paymentId,
  };
}

export function fixDone(kind: ChangingFix, paymentId: string): Localized {
  return FIX_DONE[kind](paymentId);
}

/* ---------- receipt lines ---------- */

export function receiptLine(label: Localized, value: Localized, tone: Tone = 'neutral'): ReceiptLine {
  return { label, value, tone };
}

export function invoiceLine(invoice: InvoiceRow): ReceiptLine {
  const status = INVOICE_STATUS[invoice.status];
  const money = formatMoney(invoice.amount);
  return receiptLine(
    { en: `Invoice ${invoice.id}`, ru: `Счёт ${invoice.id}` },
    { en: `${status.en}, ${money}`, ru: `${status.ru}, ${money}` },
  );
}

export function paymentLine(payment: PaymentRow): ReceiptLine {
  const status = PAYMENT_STATUS[payment.status];
  const money = formatMoney(payment.amount);
  return receiptLine(
    { en: `Our record ${payment.id}`, ru: `Платёж ${payment.id} у нас` },
    { en: `${status.en}, ${money}`, ru: `${status.ru}, ${money}` },
    PAYMENT_TONE[payment.status],
  );
}

export function gatewayLine(payment: GatewayPayment): ReceiptLine {
  const status = GATEWAY_STATUS[payment.status];
  const money = gatewayMoney(payment);
  return receiptLine(
    same('DemoPay'),
    { en: `${status.en}, ${money.en}`, ru: `${status.ru}, ${money.ru}` },
    GATEWAY_TONE[payment.status],
  );
}
