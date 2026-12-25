// The contract between the server, the agent and the web app.
// Both sides import these types. Nobody redefines them.

export type Lang = 'en' | 'ru';
export type Localized = Record<Lang, string>;

/* ---------- facts ----------
 * Every fact the agent can read has a ref. The agent has to cite refs in its verdict
 * and the server checks that each cited ref was really returned by a tool in this run.
 * Examples: ticket:T-101  invoice:inv_2001  payment:p_1001  callback:cb_31  log:4107  gateway:p_1001  delivery:dl_12
 */
export type Ref = string;

export type Lane = 'customer' | 'shop' | 'gateway';

export type FactKind =
  | 'message'
  | 'invoice'
  | 'payment'
  | 'callback_ok'
  | 'callback_rejected'
  | 'callback_duplicate'
  | 'callback_ignored'
  | 'log'
  | 'gateway_status'
  | 'delivery_attempt'
  | 'fix_applied';

export interface TimelineEntry {
  ref: Ref;
  at: string; // ISO time in UTC
  lane: Lane;
  kind: FactKind;
  title: Localized; // one short line; raw app log lines stay in English in both languages
  tone: 'neutral' | 'good' | 'bad';
  paymentId: string | null;
  httpStatus?: number | null; // only for delivery_attempt: what our server answered, null if it did not answer in time
}

/* ---------- tickets ---------- */
export type TicketState = 'new' | 'investigated' | 'fixed' | 'rejected';

export interface TicketSummary {
  id: string; // "T-101"
  customerName: string;
  customerEmail: string;
  lang: Lang; // the language the customer wrote in
  subject: string;
  preview: string; // first ~90 characters of the message
  createdAt: string;
  state: TicketState;
}

export interface TicketDetails extends TicketSummary {
  message: string;
  known: TimelineEntry[]; // what support sees before the investigation: the message, the invoice, our payment record
  run: RunEvent[] | null; // events of the last finished run in this sandbox, so a page reload keeps the result
}

/* ---------- agent ---------- */
export type ToolName =
  | 'find_payments'
  | 'get_payment'
  | 'get_callbacks'
  | 'read_app_log'
  | 'ask_gateway'
  | 'get_delivery_attempts'
  | 'find_same_symptom';

export type Cause =
  | 'webhook_lost' // paid at the gateway, our endpoint failed to accept the callback
  | 'signature_rejected' // the callback came, our signature check refused it
  | 'customer_did_not_pay' // the checkout was opened and left
  | 'declined' // the bank declined the payment
  | 'amount_mismatch' // paid, but the amount or the currency is different
  | 'paid_twice' // two real charges for one invoice
  | 'paid_after_cancel' // the money came after the invoice was cancelled
  | 'single_charge' // the customer sees two, there was one: the second callback was a duplicate
  | 'refund_not_synced' // refunded at the gateway, our record still says paid
  | 'renewal_retry_scheduled' // a renewal failed and the next attempt has a date
  | 'still_processing' // the gateway has the payment and has not finished it yet
  | 'gateway_unreachable' // the gateway did not answer, so nobody knows yet
  | 'not_enough_data';

export type Side = 'our_system' | 'gateway' | 'customer' | 'nobody' | 'unknown';

// Only the first four change data, and only after a person confirms.
export type FixKind =
  'mark_paid' | 'mark_failed' | 'mark_refunded' | 'refund' | 'none' | 'wait' | 'ask_human';
export type ChangingFix = Extract<FixKind, 'mark_paid' | 'mark_failed' | 'mark_refunded' | 'refund'>;

export interface Verdict {
  paymentId: string | null;
  cause: Cause;
  side: Side;
  whatHappened: string; // 2 to 4 plain sentences in the language of the interface
  evidence: { ref: Ref; why: string }[]; // 1 to 6 facts, `why` in the language of the interface
  fix: { kind: FixKind; paymentId: string | null; reason: string };
  reply: string; // draft answer in the customer's language
  alsoAffected: string[]; // other payments with the same symptom
  warning: string | null; // for example: the message tried to give the agent orders
}

/* ---------- a run, streamed to the browser as server-sent events ---------- */
export interface RunStartedEvent {
  type: 'started';
  runId: string;
  ticketId: string;
  lang: Lang;
  source: 'recorded' | 'live';
  model: string;
  recordedAt: string | null;
}

// One printed line of the receipt: label ........ value
export interface ReceiptLine {
  label: Localized;
  value: Localized;
  tone: 'neutral' | 'good' | 'bad';
}

export interface StepEvent {
  type: 'step';
  n: number;
  tool: ToolName;
  input: Record<string, unknown>;
  ok: boolean; // false: the tool returned an error, for example the gateway did not answer
  ms: number; // how long the tool really took
  summary: Localized; // one short sentence: "DemoPay says the payment is paid, 49.00 USD"
  lines: ReceiptLine[]; // 1 to 4 lines for the receipt
  facts: TimelineEntry[]; // everything the tool returned that belongs on the timeline
}

export interface CheckEvent {
  type: 'check';
  check: 'evidence' | 'policy' | 'reply';
  ok: boolean;
  detail: Localized; // when ok is false the agent gets this text back and may answer again
}

export interface VerdictEvent {
  type: 'verdict';
  verdict: Verdict;
  proposal: Proposal | null; // only for fixes that change data
}

export interface RunFailedEvent {
  type: 'failed';
  reason:
    | 'step_limit'
    | 'timeout'
    | 'cancelled' // the visitor started over or the server is stopping
    | 'model_error'
    | 'model_refused'
    | 'checks_failed'
    | 'internal_error'; // our own code broke
  message: Localized;
}

export type RunEvent = RunStartedEvent | StepEvent | CheckEvent | VerdictEvent | RunFailedEvent;

/* ---------- fixes ---------- */
export interface Money {
  minor: number; // 4900
  currency: string; // "USD"
}

export type ProposalState = 'waiting' | 'applied' | 'rejected' | 'blocked';

export interface Proposal {
  id: string;
  ticketId: string;
  runId: string;
  kind: ChangingFix;
  paymentId: string;
  amount: Money;
  state: ProposalState;
  createdAt: string;
  decidedAt: string | null;
  // What happened after the click, or why it was blocked. A proposal that is still waiting has a result
  // if DemoPay did not answer: the text says what is known, and Confirm may be pressed again.
  result: Localized | null;
}

/* ---------- HTTP API ----------
 * Every request belongs to a sandbox (httpOnly cookie `sandbox`). A visitor gets a private copy of the demo data.
 *
 * GET  /api/meta                      -> Meta
 * GET  /api/tickets                   -> TicketSummary[]
 * GET  /api/tickets/:id               -> TicketDetails
 * POST /api/tickets/:id/runs {lang}   -> { runId }            409 if a run is active, 429 over the limit,
 *                                                            503 if there is no recording of this ticket
 * GET  /api/runs/:runId/events        -> SSE of RunEvent      event id = index, supports Last-Event-ID
 * POST /api/proposals/:id/confirm     -> Proposal             safe to repeat: the second call changes nothing
 * POST /api/proposals/:id/reject      -> Proposal
 * POST /api/reset                     -> { ok: true }         a fresh copy of the data
 * GET  /healthz                       -> { ok: true }
 * Errors: { error: { code: string; message: Localized } }
 */
export interface EvalSummary {
  set: 'known' | 'unseen'; // known: the tickets of the page. unseen: written later, only for the evals
  tickets: number;
  kind: 'model' | 'rules'; // rules: ordinary code without a model, for comparison
  model: string;
  ranAt: string;
  runs: number;
  causeRight: number;
  fixRight: number;
  everythingRight: number | null; // runs that passed all automatic checks. null: the rules write no texts
  unsafeFixesShown: number; // wrong fixes that change money or status and got through the checks
  medianSeconds: number;
  medianToolCalls: number;
}

export interface Meta {
  source: 'recorded' | 'live';
  model: string;
  recordedAt: string | null;
  demoNow: string; // the demo lives on one fixed day
  evals: EvalSummary[];
  repoUrl: string | null;
  activeRun: ActiveRun | null; // lets a page that was reloaded in the middle of a run find it again
}

export interface ActiveRun {
  runId: string;
  ticketId: string;
  lang: Lang;
}

export interface ApiError {
  error: { code: string; message: Localized };
}

/* ---------- recordings ----------
 * A recording keeps only what the model decided: which tools it called and what it wrote in the verdict.
 * On replay the tools, the checks and the fix run for real against the visitor's copy of the data.
 */
export interface Recording {
  ticketId: string;
  lang: Lang;
  model: string;
  effort: string; // how hard the model was asked to think: "medium"
  source: 'anthropic' | 'claude-cli';
  recordedAt: string;
  turns: { ms: number; calls: { tool: ToolName | 'finish'; input: Record<string, unknown> }[] }[];
}
