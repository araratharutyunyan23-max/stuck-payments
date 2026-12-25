// How the parts of the server talk to each other. shared/types.ts is the contract with the browser,
// this file is the contract inside the server. Every part is written against it.

import type {
  Cause,
  FixKind,
  Lang,
  Localized,
  Money,
  Proposal,
  ReceiptLine,
  Recording,
  RunEvent,
  TicketDetails,
  TicketState,
  TicketSummary,
  TimelineEntry,
  ToolName,
  Verdict,
} from '../shared/types.ts';
import type { ShopData } from './db.ts';
import type { GatewayRecord } from './gateway/data.ts';

export interface Clock {
  now(): Date;
}

/* ---------- our records ---------- */

export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded';
export type InvoiceStatus = 'open' | 'paid' | 'cancelled' | 'refunded';

export interface InvoiceRow {
  id: string;
  customerId: string;
  plan: string; // "Team, monthly"
  amount: Money;
  status: InvoiceStatus;
  createdAt: string;
  updatedAt: string; // since when it has this status
  paidAt: string | null; // when the money came, even if we learned about it later
  cancelledAt: string | null;
}

export interface PaymentRow {
  id: string;
  invoiceId: string;
  customerId: string;
  method: 'card' | 'bank_transfer' | 'crypto';
  kind: 'first' | 'renewal';
  attempt: number;
  amount: Money;
  status: PaymentStatus;
  createdAt: string;
  updatedAt: string;
  nextAttemptsAt: string[]; // planned renewal attempts
}

/* ---------- DemoPay ---------- */

export type GatewayStatus =
  'created' | 'processing' | 'paid' | 'underpaid' | 'declined' | 'expired' | 'refunded';

export interface GatewayPayment {
  id: string; // the same id as in our records, we send it when we create the checkout
  status: GatewayStatus;
  amount: Money; // what DemoPay was asked to collect
  received: Money | null; // what really came
  createdAt: string;
  statusAt: string; // since when it has this status
  paidAt: string | null;
  refundedAt: string | null;
  note: string | null; // "The bank declined the payment. The hold was released at 10:15:04."
}

export interface DeliveryAttempt {
  id: string; // "dl_12"
  paymentId: string;
  event: string; // "payment.paid"
  at: string;
  attempt: number;
  httpStatus: number | null; // null: our server did not answer in time
  durationMs: number;
  lastAttempt: boolean; // DemoPay will not try again
}

export type GatewayError =
  | 'timeout'
  | 'unavailable'
  | 'bad_answer' // it is about another payment, has a status we do not know or has no readable amounts
  | 'refused'
  | 'not_found';
export type GatewayResult<T> = { ok: true; value: T } | { ok: false; error: GatewayError };

export interface GatewayClient {
  getPayment(paymentId: string): Promise<GatewayResult<GatewayPayment>>;
  getDeliveries(paymentId: string): Promise<GatewayResult<DeliveryAttempt[]>>;
  refund(paymentId: string, idempotencyKey: string): Promise<GatewayResult<GatewayPayment>>;
}

export interface Gateway {
  url: string; // http://127.0.0.1:<port>
  secret: string; // for signing, new on every start
  /** Every copy of the demo data is a merchant of its own. Only the evals bring other data. */
  seedMerchant(merchantId: string, data?: GatewayRecord[]): void;
  dropMerchant(merchantId: string): void;
  close(): Promise<void>;
}

/* ---------- tools ---------- */

export interface ToolDefinition {
  name: ToolName;
  description: string; // for the model
  inputSchema: Record<string, unknown>; // JSON Schema, additionalProperties: false
}

export interface ToolResult {
  ok: boolean;
  data: unknown; // goes to the model as compact JSON, every row has its `ref`
  facts: TimelineEntry[];
  lines: ReceiptLine[];
  summary: Localized;
  gatewayPayment?: GatewayPayment | null; // only from ask_gateway, the policy needs it. null: no answer
}

/* ---------- policy ---------- */

export type PolicyResult = { ok: true } | { ok: false; code: string; reason: Localized };

/** null: DemoPay was asked about this payment and did not answer. undefined: it was not asked. */
type Answer = GatewayPayment | null | undefined;

export interface PolicyInput {
  payment: PaymentRow;
  invoice: InvoiceRow;
  gateway: Answer;
  siblings: { payment: PaymentRow; gateway: Answer }[]; // other payments of the same invoice
}

/** What DemoPay said in one run, by payment id. */
export type Answers = ReadonlyMap<string, GatewayPayment | null>;

/* ---------- one visitor's shop ---------- */

export interface ShopOptions {
  merchantId: string; // DemoPay has to know it before the first request
  clock: Clock;
  gateway: { url: string; secret: string };
  data?: ShopData; // only the evals bring their own, a visitor gets the demo data
}

export interface Shop {
  now(): Date;
  listTickets(): TicketSummary[]; // newest first
  ticket(id: string): Omit<TicketDetails, 'run'> | null;
  setTicketState(id: string, state: TicketState): void; // a fixed ticket stays fixed

  /** For the check of the reply: names and emails that must not appear in it. */
  otherPeople(ticketId: string): { name: string; email: string }[];

  /** Validates the input. Never throws because of what the model sent: a bad input gives ok: false with a clear message. */
  runTool(ticketId: string, tool: ToolName, input: Record<string, unknown>): Promise<ToolResult>;

  /** Section 3 of SPEC.md. `paymentId`: the payment to change, or the one the case is about if nothing changes. */
  checkFix(
    ticketId: string,
    fix: { kind: FixKind; paymentId: string | null },
    cause: Cause,
    answers: Answers,
  ): PolicyResult;

  /** For a new investigation. Closes the proposals that still wait, or says why the ticket has to wait itself. */
  replaceProposals(ticketId: string): Localized | null;
  createProposal(ticketId: string, runId: string, verdict: Verdict): Proposal; // only for fixes that change data
  proposal(id: string): Proposal | null;
  confirm(id: string): Promise<Proposal>; // section 4 of SPEC.md
  reject(id: string): Proposal;

  close(): void;
  readonly closed: boolean;
}

/* ---------- the model behind the agent ---------- */

/** As the API counts them: `input` was read at the full price, the other two went through the cache. */
export interface Tokens {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

export interface ModelCall {
  id: string;
  tool: ToolName | 'finish';
  input: Record<string, unknown>;
}

export interface ModelTurn {
  calls: ModelCall[];
  ms: number;
  tokens?: Tokens;
}

export interface ModelTask {
  ticketId: string;
  lang: Lang;
  system: string;
  message: string; // the first message: the ticket
  tools: (Omit<ToolDefinition, 'name'> & { name: ToolName | 'finish' })[];
}

export interface ModelSession {
  /**
   * The first call gets an empty list, every next one gets the results of the previous calls.
   * An empty list later means that the last turn had no calls: the model has to be reminded to make one.
   */
  next(results: { id: string; ok: boolean; content: string }[], signal: AbortSignal): Promise<ModelTurn>;
}

export interface Model {
  source: 'recorded' | 'live';
  name: string; // "claude-opus-5-6"
  recordedAt: string | null;
  open(task: ModelTask): ModelSession;
}

/** The API or the CLI failed. `refused`: the model declined to answer. */
export class ModelError extends Error {
  readonly refused: boolean;
  constructor(message: string, refused = false) {
    super(message);
    this.refused = refused;
  }
}

/* ---------- one run ---------- */

export interface InvestigateOptions {
  shop: Shop;
  model: Model;
  ticketId: string;
  lang: Lang;
  runId: string;
  onEvent(event: RunEvent): void;
  /** Why the model or our own code failed: for the server log, never for the visitor. */
  onError?(error: unknown): void;
  signal?: AbortSignal;
  pace?: boolean; // true for recordings on the page: wait a little between turns, so that a person can follow
}

export interface Investigation {
  events: RunEvent[];
  turns: Recording['turns']; // what to save in a recording
  tokens: Tokens | null; // of the whole run, null if the model does not report them
}
