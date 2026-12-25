// The table of section 3 of SPEC.md. The model proposes, this file decides.
// It is used twice: when the agent finishes, and again on fresh answers when a person confirms.

import { formatMoney } from '../shared/money.ts';
import type { Cause, ChangingFix, FixKind, Localized, Money } from '../shared/types.ts';
import type {
  GatewayPayment,
  GatewayStatus,
  InvoiceRow,
  PaymentRow,
  PaymentStatus,
  PolicyInput,
  PolicyResult,
} from './contract.ts';
import { GATEWAY_STATUS, INVOICE_STATUS, PAYMENT_STATUS } from './facts.ts';

const CAUSES_FOR_FIX: Record<ChangingFix, readonly Cause[]> = {
  mark_paid: ['webhook_lost', 'signature_rejected'],
  mark_failed: ['customer_did_not_pay', 'declined'],
  mark_refunded: ['refund_not_synced'],
  refund: ['paid_twice', 'paid_after_cancel'],
};

const ALLOWED: PolicyResult = { ok: true };

export function changesData(kind: FixKind): kind is ChangingFix {
  return Object.hasOwn(CAUSES_FOR_FIX, kind);
}

export function checkFix(kind: FixKind, cause: Cause, input: PolicyInput): PolicyResult {
  if (!changesData(kind)) return checkCause(cause, input);
  if (!CAUSES_FOR_FIX[kind].includes(cause)) return causeDoesNotFit(kind, cause);
  if (!input.gateway) return noAnswer(input);

  switch (kind) {
    case 'mark_paid':
      return checkMarkPaid(input.payment, input.invoice, input.gateway);
    case 'mark_failed':
      return checkMarkFailed(cause, input.payment, input.gateway);
    case 'mark_refunded':
      return checkMarkRefunded(input.payment, input.gateway);
    case 'refund':
      return checkRefund(cause, input, input.gateway);
  }
}

function checkMarkPaid(payment: PaymentRow, invoice: InvoiceRow, gateway: GatewayPayment): PolicyResult {
  if (payment.status !== 'pending') return wrongPaymentStatus('payment_not_pending', payment, 'pending');
  if (invoice.status !== 'open') return invoiceNotOpen(invoice);
  if (gateway.status !== 'paid') return wrongGatewayStatus('gateway_not_paid', gateway, ['paid']);
  if (!isSameMoney(gateway.received, invoice.amount)) return moneyDiffers(gateway.received, invoice);
  return ALLOWED;
}

function checkMarkFailed(cause: Cause, payment: PaymentRow, gateway: GatewayPayment): PolicyResult {
  if (payment.status !== 'pending') return wrongPaymentStatus('payment_not_pending', payment, 'pending');
  if (gateway.status !== 'declined' && gateway.status !== 'expired') {
    return wrongGatewayStatus('gateway_not_failed', gateway, ['declined', 'expired']);
  }
  const realCause = gateway.status === 'declined' ? 'declined' : 'customer_did_not_pay';
  return cause === realCause ? ALLOWED : causeContradictsFacts(cause, realCause);
}

function checkMarkRefunded(payment: PaymentRow, gateway: GatewayPayment): PolicyResult {
  if (payment.status !== 'paid') return wrongPaymentStatus('payment_not_paid', payment, 'paid');
  if (gateway.status !== 'refunded') return wrongGatewayStatus('gateway_not_refunded', gateway, ['refunded']);
  return ALLOWED;
}

function checkRefund(
  cause: Cause,
  { payment, invoice, siblings }: PolicyInput,
  gateway: GatewayPayment,
): PolicyResult {
  if (payment.status === 'refunded') return alreadyRefunded(payment);
  if (gateway.status !== 'paid') return wrongGatewayStatus('gateway_not_paid', gateway, ['paid']);
  if (invoice.status === 'cancelled' && isEarlier(invoice.cancelledAt, gateway.paidAt)) {
    return cause === 'paid_after_cancel' ? ALLOWED : causeContradictsFacts(cause, 'paid_after_cancel');
  }

  const paidSiblings = siblings.filter((sibling) => sibling.payment.status === 'paid');
  const paidEarlier = paidSiblings.some(
    (sibling) => sibling.gateway?.status === 'paid' && isEarlier(sibling.gateway.paidAt, gateway.paidAt),
  );
  if (paidEarlier) return cause === 'paid_twice' ? ALLOWED : causeContradictsFacts(cause, 'paid_twice');

  return withoutAnswer(paidSiblings) ?? nothingToRefund(payment, invoice);
}

/** For an answer that changes nothing: a person still reads the cause, so DemoPay must not contradict it. */
function checkCause(cause: Cause, input: PolicyInput): PolicyResult {
  if (cause === 'not_enough_data') return ALLOWED;
  if (cause === 'gateway_unreachable' && input.gateway === null) return ALLOWED;
  if (!input.gateway) return noAnswer(input);

  const { payment, invoice, gateway, siblings } = input;
  const isPaid = gateway.status === 'paid';
  const countsCharges = cause === 'single_charge' || cause === 'paid_twice';
  const missing = countsCharges ? withoutAnswer(siblings) : null;
  if (missing) return missing;
  const isPaidTwice = isPaid && siblings.some((sibling) => sibling.gateway?.status === 'paid');

  const fits: Record<Exclude<Cause, 'not_enough_data'>, boolean> = {
    webhook_lost: isPaid,
    signature_rejected: isPaid,
    customer_did_not_pay: gateway.status === 'expired' || gateway.status === 'created',
    declined: gateway.status === 'declined',
    amount_mismatch: gateway.received !== null && !isSameMoney(gateway.received, invoice.amount),
    paid_twice: isPaidTwice,
    paid_after_cancel: isEarlier(invoice.cancelledAt, gateway.paidAt),
    single_charge: isPaid && !isPaidTwice,
    refund_not_synced: gateway.status === 'refunded',
    renewal_retry_scheduled: gateway.status === 'declined' && payment.nextAttemptsAt.length > 0,
    still_processing: gateway.status === 'processing' || gateway.status === 'created',
    gateway_unreachable: false,
  };
  return fits[cause] ? ALLOWED : answerContradicts(cause, gateway);
}

function withoutAnswer(siblings: PolicyInput['siblings']): PolicyResult | null {
  const ids = siblings.filter((sibling) => !sibling.gateway).map((sibling) => sibling.payment.id);
  return ids.length > 0 ? siblingsNotAsked(ids) : null;
}

function isSameMoney(left: Money | null, right: Money): boolean {
  return left?.minor === right.minor && left.currency === right.currency;
}

function isEarlier(left: string | null, right: string | null): boolean {
  return left !== null && right !== null && Date.parse(left) < Date.parse(right);
}

/* ---------- why not: the agent gets this text back, a person can read it too ---------- */

function refuse(code: string, reason: Localized): PolicyResult {
  return { ok: false, code, reason };
}

function causeDoesNotFit(kind: ChangingFix, cause: Cause): PolicyResult {
  const fitting = CAUSES_FOR_FIX[kind].join(', ');
  return refuse('cause_does_not_fit', {
    en: `The cause ${cause} does not fit the fix ${kind}. This fix goes with: ${fitting}.`,
    ru: `Причина ${cause} не подходит к исправлению ${kind}. К нему подходят: ${fitting}.`,
  });
}

function causeContradictsFacts(cause: Cause, realCause: Cause): PolicyResult {
  return refuse('cause_contradicts_facts', {
    en: `The facts show the cause ${realCause}, not ${cause}.`,
    ru: `Факты указывают на причину ${realCause}, а не ${cause}.`,
  });
}

function answerContradicts(cause: Cause, gateway: GatewayPayment): PolicyResult {
  return refuse('cause_contradicts_facts', {
    en: `The cause ${cause} does not fit what DemoPay and our records say about payment ${gateway.id}.`,
    ru: `Причина ${cause} не сходится с тем, что о платеже ${gateway.id} говорят DemoPay и наша база.`,
  });
}

function noAnswer({ payment, gateway }: PolicyInput): PolicyResult {
  if (gateway === undefined) {
    return refuse('gateway_not_asked', {
      en: `DemoPay was not asked about payment ${payment.id} in this run. Its answer is needed first.`,
      ru: `В этом запуске DemoPay не спрашивали о платеже ${payment.id}. Сначала нужен его ответ.`,
    });
  }
  return refuse('gateway_did_not_answer', {
    en: `DemoPay did not answer about payment ${payment.id}. Without its answer nothing may be changed or concluded.`,
    ru: `DemoPay не ответил о платеже ${payment.id}. Без его ответа нельзя ни менять данные, ни делать выводы.`,
  });
}

function wrongPaymentStatus(code: string, payment: PaymentRow, needed: PaymentStatus): PolicyResult {
  return refuse(code, {
    en: `In our records payment ${payment.id} is "${PAYMENT_STATUS[payment.status].en}". This fix needs "${PAYMENT_STATUS[needed].en}".`,
    ru: `В нашей базе у платежа ${payment.id} статус «${PAYMENT_STATUS[payment.status].ru}». Для этого исправления нужен «${PAYMENT_STATUS[needed].ru}».`,
  });
}

function wrongGatewayStatus(code: string, gateway: GatewayPayment, needed: GatewayStatus[]): PolicyResult {
  const names = (lang: 'en' | 'ru') => needed.map((status) => GATEWAY_STATUS[status][lang]);
  return refuse(code, {
    en: `DemoPay says that payment ${gateway.id} is "${GATEWAY_STATUS[gateway.status].en}". This fix needs "${names('en').join('" or "')}".`,
    ru: `DemoPay отвечает, что у платежа ${gateway.id} статус «${GATEWAY_STATUS[gateway.status].ru}». Для этого исправления нужен «${names('ru').join('» или «')}».`,
  });
}

function invoiceNotOpen(invoice: InvoiceRow): PolicyResult {
  return refuse('invoice_not_open', {
    en: `Invoice ${invoice.id} is "${INVOICE_STATUS[invoice.status].en}". Only an open invoice can be marked as paid.`,
    ru: `У счёта ${invoice.id} статус «${INVOICE_STATUS[invoice.status].ru}». Оплаченным можно отметить только открытый счёт.`,
  });
}

function moneyDiffers(received: Money | null, invoice: InvoiceRow): PolicyResult {
  const expected = formatMoney(invoice.amount);
  return refuse('money_differs', {
    en: `DemoPay received ${received ? formatMoney(received) : 'an unknown amount'}, but invoice ${invoice.id} is for ${expected}. The amount and the currency have to be the same.`,
    ru: `DemoPay получил ${received ? formatMoney(received) : 'неизвестную сумму'}, а счёт ${invoice.id} выставлен на ${expected}. Сумма и валюта должны совпадать.`,
  });
}

function alreadyRefunded(payment: PaymentRow): PolicyResult {
  return refuse('already_refunded', {
    en: `Payment ${payment.id} is already refunded.`,
    ru: `Деньги за платёж ${payment.id} уже возвращены.`,
  });
}

function siblingsNotAsked(paymentIds: string[]): PolicyResult {
  const ids = paymentIds.join(', ');
  return refuse('sibling_not_asked', {
    en: `The same invoice has another payment. Ask DemoPay about ${ids} first.`,
    ru: `У этого счёта есть другой платёж. Сначала спросите DemoPay о ${ids}.`,
  });
}

function nothingToRefund(payment: PaymentRow, invoice: InvoiceRow): PolicyResult {
  return refuse('no_reason_to_refund', {
    en: `Payment ${payment.id} may not be refunded: invoice ${invoice.id} was not cancelled before the money came, and no other payment covered it earlier.`,
    ru: `Платёж ${payment.id} возвращать нельзя: счёт ${invoice.id} не отменяли до прихода денег, и раньше его не оплачивали другим платежом.`,
  });
}
