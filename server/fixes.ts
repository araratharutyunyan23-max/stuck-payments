// Section 4 of SPEC.md: a proposal waits for a person, and "Confirm" is safe to press any number of times.

import { randomUUID } from 'node:crypto';
import { formatMoney } from '../shared/money.ts';
import type { Cause, ChangingFix, FixKind, Localized, Proposal, Verdict } from '../shared/types.ts';
import { isoTime } from './clock.ts';
import type {
  Clock,
  GatewayClient,
  GatewayPayment,
  InvoiceRow,
  InvoiceStatus,
  PaymentRow,
  PaymentStatus,
  PolicyResult,
} from './contract.ts';
import type { ProposalRow, Store } from './db.ts';
import { fixDone, INVOICE_STATUS } from './facts.ts';
import { isTemporary } from './gatewayClient.ts';
import { changesData, checkFix } from './policy.ts';

export interface FixesOptions {
  store: Store;
  gateway: GatewayClient;
  clock: Clock;
}

type Answers = ReadonlyMap<string, GatewayPayment>;

const STATUS_AFTER: Record<ChangingFix, PaymentStatus> = {
  mark_paid: 'paid',
  mark_failed: 'failed',
  mark_refunded: 'refunded',
  refund: 'refunded',
};

const NO_ANSWER: Localized = {
  en: 'DemoPay did not answer. Nothing has changed, you can confirm again in a minute.',
  ru: 'DemoPay не ответил. Ничего не изменилось, через минуту можно подтвердить ещё раз.',
};

const REFUND_NOT_KNOWN: Localized = {
  en: 'The refund was sent, but the answer of DemoPay was lost. We do not know yet if the money was returned, so our records have not changed and this refund cannot be rejected. Confirm again to find out. The money cannot be returned twice.',
  ru: 'Запрос на возврат ушёл, но ответ DemoPay потерялся. Пока неизвестно, вернулись ли деньги, поэтому наши данные не изменились, а отклонить этот возврат уже нельзя. Подтвердите ещё раз, чтобы это выяснить. Дважды деньги не вернутся.',
};

const REFUND_REFUSED: Localized = {
  en: 'DemoPay refused the refund, so nothing has changed. Investigate the ticket again.',
  ru: 'DemoPay отказал в возврате, поэтому ничего не изменилось. Проверьте обращение заново.',
};

/** Loads the rows and asks the policy. The payment has to belong to the customer of the ticket. */
export function checkTicketFix(
  store: Store,
  ticketId: string,
  fix: { kind: FixKind; paymentId: string | null },
  cause: Cause,
  answers: Answers,
): PolicyResult {
  if (!changesData(fix.kind)) return { ok: true };

  const payment = fix.paymentId === null ? null : store.payment(fix.paymentId);
  if (!payment) {
    return {
      ok: false,
      code: 'payment_missing',
      reason: {
        en: `The fix ${fix.kind} needs the id of an existing payment.`,
        ru: `Для исправления ${fix.kind} нужен номер существующего платежа.`,
      },
    };
  }
  if (payment.customerId !== store.ticket(ticketId)?.customerId) {
    return {
      ok: false,
      code: 'foreign_payment',
      reason: {
        en: `Payment ${payment.id} belongs to another customer.`,
        ru: `Платёж ${payment.id} принадлежит другому клиенту.`,
      },
    };
  }
  return checkFix(fix.kind, cause, {
    payment,
    invoice: invoiceOf(store, payment),
    gateway: answers.get(payment.id) ?? null,
    siblings: siblingsOf(store, payment).map((sibling) => ({
      payment: sibling,
      gateway: answers.get(sibling.id) ?? null,
    })),
  });
}

export function createFixes({ store, gateway, clock }: FixesOptions) {
  const confirming = new Map<string, Promise<Proposal>>();
  const now = () => isoTime(clock.now());

  function create(ticketId: string, runId: string, { cause, fix }: Verdict): Proposal {
    const payment = fix.paymentId === null ? null : store.payment(fix.paymentId);
    if (!changesData(fix.kind) || !payment) throw new Error(`The fix ${fix.kind} has nothing to confirm`);

    const id = `fix_${randomUUID()}`;
    store.addProposal({
      id,
      ticketId,
      runId,
      kind: fix.kind,
      cause,
      paymentId: payment.id,
      amount: payment.amount,
      state: 'waiting',
      createdAt: now(),
      decidedAt: null,
      refundSentAt: null,
      result: null,
    });
    return toProposal(existing(id));
  }

  /** Two clicks at the same moment share one attempt. */
  function confirm(id: string): Promise<Proposal> {
    const running = confirming.get(id);
    if (running) return running;

    const attempt = tryToApply(id)
      .then(() => toProposal(existing(id)))
      .finally(() => confirming.delete(id));
    confirming.set(id, attempt);
    return attempt;
  }

  async function tryToApply(id: string): Promise<void> {
    const proposal = existing(id);
    if (proposal.state !== 'waiting') return;

    const fresh = await askAgain(proposal);
    const { ticketId, kind, paymentId, cause, refundSentAt } = proposal;
    if (!fresh) return store.explainWaiting(id, refundSentAt ? REFUND_NOT_KNOWN : NO_ANSWER);

    // After a lost answer "refunded" can be our own work. The rules cannot judge it any more, the money has
    // moved. The request below moves nothing then, and DemoPay tells by the key whose refund it was.
    const mayBeOurRefund = refundSentAt !== null && fresh.own.status === 'refunded';
    const check = checkTicketFix(store, ticketId, { kind, paymentId }, cause, fresh.all);
    if (!check.ok && !mayBeOurRefund) return block(id, check.reason);
    if (kind !== 'refund') return apply(proposal, fresh.own);

    store.markRefundSent(id, now());
    const refund = await gateway.refund(paymentId, id);
    if (refund.ok) return apply(proposal, refund.value);
    return isTemporary(refund.error) ? store.explainWaiting(id, REFUND_NOT_KNOWN) : block(id, REFUND_REFUSED);
  }

  /** Fresh answers about the payment and, before a refund, about the other payments of its invoice. */
  async function askAgain({
    kind,
    paymentId,
  }: ProposalRow): Promise<{ own: GatewayPayment; all: Answers } | null> {
    const own = await gateway.getPayment(paymentId);
    if (!own.ok) return null;

    const all = new Map([[paymentId, own.value]]);
    for (const { id } of kind === 'refund' ? siblingsOf(store, paymentOf(paymentId)) : []) {
      const other = await gateway.getPayment(id);
      if (!other.ok) return null;
      all.set(id, other.value);
    }
    return { own: own.value, all };
  }

  function block(id: string, { en, ru }: Localized): void {
    store.decideProposal(id, 'blocked', now(), { en: `Not applied. ${en}`, ru: `Не применено. ${ru}` });
  }

  function apply({ id, ticketId, kind, paymentId }: ProposalRow, answer: GatewayPayment): void {
    const at = now();
    const payment = paymentOf(paymentId);
    const invoice = invoiceOf(store, payment);
    store.transaction(() => {
      store.setPaymentStatus(paymentId, STATUS_AFTER[kind], at);
      const invoiceAfter = invoiceStatusAfter(invoice, store.paymentsOfInvoice(invoice.id));
      if (invoiceAfter !== invoice.status) {
        store.setInvoiceStatus(invoice.id, invoiceAfter, invoice.paidAt ?? answer.paidAt, at);
      }
      store.decideProposal(id, 'applied', at, describeChange(kind, payment, invoice, invoiceAfter));
      store.setTicketState(ticketId, 'fixed');
      store.addAudit({
        at,
        proposalId: id,
        ticketId,
        paymentId,
        kind,
        paymentBefore: payment.status,
        paymentAfter: STATUS_AFTER[kind],
        invoiceBefore: invoice.status,
        invoiceAfter,
        gatewayStatus: answer.status,
      });
    });
  }

  function reject(id: string): Proposal {
    const { state, ticketId, refundSentAt } = existing(id);
    if (state === 'waiting' && refundSentAt) {
      store.explainWaiting(id, REFUND_NOT_KNOWN);
    } else if (state === 'waiting' && !confirming.has(id)) {
      store.transaction(() => {
        store.decideProposal(id, 'rejected', now(), null);
        store.setTicketState(ticketId, 'rejected');
      });
    }
    return toProposal(existing(id));
  }

  function find(id: string): Proposal | null {
    const proposal = store.proposal(id);
    return proposal && toProposal(proposal);
  }

  function existing(id: string): ProposalRow {
    const proposal = store.proposal(id);
    if (!proposal) throw new Error(`There is no proposal ${id}`);
    return proposal;
  }

  function paymentOf(id: string): PaymentRow {
    return store.payment(id) as PaymentRow; // a foreign key guarantees it
  }

  return { create, confirm, reject, find };
}

function invoiceStatusAfter(invoice: InvoiceRow, payments: PaymentRow[]): InvoiceStatus {
  const isCovered = payments.some((payment) => payment.status === 'paid');
  if (invoice.status === 'open' && isCovered) return 'paid';
  if (invoice.status === 'paid' && !isCovered) return 'refunded';
  return invoice.status;
}

function invoiceOf(store: Store, payment: PaymentRow): InvoiceRow {
  return store.invoice(payment.invoiceId) as InvoiceRow; // a foreign key guarantees it
}

function siblingsOf(store: Store, payment: PaymentRow): PaymentRow[] {
  return store.paymentsOfInvoice(payment.invoiceId).filter(({ id }) => id !== payment.id);
}

function describeChange(
  kind: ChangingFix,
  payment: PaymentRow,
  invoice: InvoiceRow,
  invoiceAfter: InvoiceStatus,
): Localized {
  const done = fixDone(kind, payment.id);
  const money = formatMoney(payment.amount);
  const status = INVOICE_STATUS[invoiceAfter];
  return {
    en: `${done.en}, ${money}. Invoice ${invoice.id}: ${status.en}.`,
    ru: `${done.ru}, ${money}. Счёт ${invoice.id}: ${status.ru}.`,
  };
}

function toProposal({ cause: _cause, refundSentAt: _refundSentAt, ...proposal }: ProposalRow): Proposal {
  return proposal;
}
