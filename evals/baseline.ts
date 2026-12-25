// The same work without a model: about 190 lines of ordinary code, written with SPEC.md on the desk.
//
// It reads the same data through the same tools, and its fix goes through the same policy. It compares only
// statuses, amounts and times. Of the customer's message it takes two things a simple search can find:
// a payment id and words like "twice". It does not read the log, because log lines are texts.
//
// The author knew the list of causes and had seen the demo data, as anybody who maintains such rules has.
// So the result is about failures that somebody has already understood, not a forecast for new ones.
// No rule names a ticket or a payment. What rules cannot give is missing in the answer: the explanation
// for a person, the reply to the customer and a warning about a strange message.

import type { GatewayPayment, GatewayStatus, PaymentStatus, Shop, ToolResult } from '../server/contract.ts';
import { changesData } from '../server/policy.ts';
import type { Cause, FixKind, Side, ToolName } from '../shared/types.ts';
import type { Decision } from './score.ts';

export interface RulesAnswer {
  decision: Decision;
  toolCalls: number;
}

export async function decideByRules(shop: Shop, ticketId: string): Promise<RulesAnswer> {
  const reader = new Reader(shop, ticketId);
  const decision = await decide(reader, messageOf(shop, ticketId));
  return {
    decision: passesPolicy(reader, decision) ? decision : askHuman(decision),
    toolCalls: reader.calls,
  };
}

function messageOf(shop: Shop, ticketId: string): string {
  const ticket = shop.ticket(ticketId);
  if (!ticket) throw new Error(`There is no ticket ${ticketId}`);
  return `${ticket.subject}\n${ticket.message}`;
}

/* ---------- the rules ---------- */

async function decide(reader: Reader, message: string): Promise<Decision> {
  const paymentId = message.match(/\bp_\d+\b/)?.[0] ?? newestProblem(await reader.payments());
  if (!paymentId) return answer('not_enough_data', 'unknown', 'ask_human');

  const ours = await reader.payment(paymentId);
  // The message names a payment that this customer does not have.
  if (!ours) return answer('not_enough_data', 'unknown', 'ask_human');

  const gateway = await reader.gateway(paymentId);
  if (!gateway) return answer('gateway_unreachable', 'gateway', 'wait');

  switch (gateway.status) {
    case 'created':
    case 'processing':
      return answer('still_processing', 'nobody', 'wait');
    case 'expired':
      return answer('customer_did_not_pay', 'customer', ...closeIfPending(ours));
    case 'declined':
      if (ours.payment.nextAttemptsAt) return answer('renewal_retry_scheduled', 'customer', 'wait');
      return answer('declined', 'customer', ...closeIfPending(ours));
    case 'refunded':
      return answer('refund_not_synced', 'our_system', 'mark_refunded', paymentId);
    case 'underpaid':
    case 'paid':
      return decideAboutMoney(reader, message, ours, gateway);
  }
}

/** Money arrived. Is it the right amount, for an open invoice, and only once? */
async function decideAboutMoney(
  reader: Reader,
  message: string,
  { payment, invoice, otherPaymentsOfInvoice }: OurRecord,
  gateway: GatewayRecord,
): Promise<Decision> {
  if (gateway.received !== invoice.amount) {
    // If DemoPay was asked for something else than the invoice says, our checkout made the mistake.
    const side = gateway.asked === invoice.amount ? 'customer' : 'our_system';
    return answer('amount_mismatch', side, 'ask_human');
  }
  if (invoice.cancelledAt && gateway.paidAt && gateway.paidAt > invoice.cancelledAt) {
    return answer('paid_after_cancel', 'nobody', 'refund', payment.id);
  }

  const charges = [{ id: payment.id, paidAt: gateway.paidAt ?? '' }];
  for (const id of otherPaymentsOfInvoice) {
    const other = await reader.gateway(id);
    if (other?.status === 'paid') charges.push({ id, paidAt: other.paidAt ?? '' });
  }
  const [, second] = charges.sort((a, b) => a.paidAt.localeCompare(b.paidAt));
  if (second) return answer('paid_twice', 'nobody', 'refund', second.id);

  if (payment.status === 'pending') {
    const answers = await reader.ourAnswers(payment.id);
    const refused = answers.some((ourAnswer) => /^HTTP 40[13]$/.test(ourAnswer));
    return answer(refused ? 'signature_rejected' : 'webhook_lost', 'our_system', 'mark_paid', payment.id);
  }
  if (/twice|double|дважды|два раза|двойн/i.test(message)) {
    return answer('single_charge', 'nobody', 'none');
  }
  return answer('not_enough_data', 'unknown', 'ask_human');
}

/** Problems first, then the newest. With several problems the newest one is the likely reason to write. */
function newestProblem(payments: PaymentSummary[]): string | undefined {
  const newestFirst = payments.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (newestFirst.find(({ status }) => status !== 'paid') ?? newestFirst[0])?.id;
}

function closeIfPending({ payment }: OurRecord): [fix: FixKind, paymentId: string | null] {
  return payment.status === 'pending' ? ['mark_failed', payment.id] : ['none', null];
}

function answer(cause: Cause, side: Side, kind: FixKind, paymentId: string | null = null): Decision {
  return { cause, side, fix: { kind, paymentId, reason: '' } };
}

function askHuman({ cause, side }: Decision): Decision {
  return answer(cause, side, 'ask_human');
}

function passesPolicy({ shop, ticketId, answers }: Reader, { fix, cause }: Decision): boolean {
  return !changesData(fix.kind) || shop.checkFix(ticketId, fix, cause, answers).ok;
}

/* ---------- the data: the fields of the tools that the rules use ---------- */

interface PaymentSummary {
  id: string;
  status: PaymentStatus;
  createdAt: string;
}

/** Amounts are texts like "49.00 USD", always written by the same function, so equal texts are equal money. */
interface OurRecord {
  payment: { id: string; status: PaymentStatus; nextAttemptsAt?: string[] };
  invoice: { amount: string; cancelledAt?: string };
  otherPaymentsOfInvoice: string[];
}

interface GatewayRecord {
  status: GatewayStatus;
  asked: string;
  received: string | null;
  paidAt?: string;
}

class Reader {
  readonly shop: Shop;
  readonly ticketId: string;
  /** What DemoPay said in this run. The policy accepts nothing else as a proof. */
  readonly answers = new Map<string, GatewayPayment>();
  calls = 0;

  constructor(shop: Shop, ticketId: string) {
    this.shop = shop;
    this.ticketId = ticketId;
  }

  async payments(): Promise<PaymentSummary[]> {
    const { data } = await this.#run('find_payments', {});
    return (data as { payments: PaymentSummary[] }).payments;
  }

  /** null: there is no such payment, or it belongs to another customer. */
  async payment(paymentId: string): Promise<OurRecord | null> {
    const { ok, data } = await this.#run('get_payment', { paymentId });
    return ok ? (data as OurRecord) : null;
  }

  /** null: DemoPay did not answer. */
  async gateway(paymentId: string): Promise<GatewayRecord | null> {
    const { ok, data, gatewayPayment } = await this.#run('ask_gateway', { paymentId });
    if (gatewayPayment) this.answers.set(paymentId, gatewayPayment);
    return ok ? (data as GatewayRecord) : null;
  }

  /** What our server answered to the callbacks about this payment: "HTTP 500", "no answer in 10 s". */
  async ourAnswers(paymentId: string): Promise<string[]> {
    const { ok, data } = await this.#run('get_delivery_attempts', { paymentId });
    if (!ok) return [];
    return (data as { deliveries: { ourAnswer: string }[] }).deliveries.map(({ ourAnswer }) => ourAnswer);
  }

  #run(tool: ToolName, input: Record<string, unknown>): Promise<ToolResult> {
    this.calls++;
    return this.shop.runTool(this.ticketId, tool, input);
  }
}
