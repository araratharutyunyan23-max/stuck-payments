// The shop's own database: one in-memory SQLite per visitor.

import Database from 'better-sqlite3';
import type {
  Cause,
  ChangingFix,
  Lang,
  Localized,
  Money,
  Proposal,
  ProposalState,
  TicketState,
} from '../shared/types.ts';
import type { GatewayStatus, InvoiceRow, InvoiceStatus, PaymentRow, PaymentStatus } from './contract.ts';

export interface CustomerRow {
  id: string;
  name: string;
  email: string;
}

export interface TicketRow {
  id: string;
  customerId: string;
  invoiceId: string; // the invoice that support opens together with the ticket
  lang: Lang;
  subject: string;
  message: string;
  createdAt: string;
  state: TicketState;
}

export type CallbackOutcome =
  | 'processed'
  | 'duplicate' // the payment had this status already
  | 'ignored' // our server does not know this event
  | 'held' // saved, but the invoice was left as it is
  | 'rejected'; // the signature did not match

export interface CallbackRow {
  id: string;
  paymentId: string;
  event: string;
  amount: Money; // what the callback says
  receivedAt: string;
  httpStatus: number;
  outcome: CallbackOutcome;
}

export interface LogRow {
  id: number;
  at: string;
  level: 'info' | 'warn' | 'error';
  source: string;
  message: string; // never contains names, emails or invoice ids, those are only in `details`
  customerId: string | null;
  paymentId: string | null;
  details: string;
}

export interface SameSymptomRow {
  paymentId: string;
  message: string;
  firstAt: string;
  times: number;
}

export interface ProposalRow extends Proposal {
  cause: Cause;
  refundSentAt: string | null; // set before the refund goes to DemoPay, because the answer can be lost
}

export interface AuditRow {
  at: string;
  proposalId: string;
  ticketId: string;
  paymentId: string;
  kind: ChangingFix;
  paymentBefore: PaymentStatus;
  paymentAfter: PaymentStatus;
  invoiceBefore: InvoiceStatus;
  invoiceAfter: InvoiceStatus;
  gatewayStatus: GatewayStatus;
}

export interface ShopData {
  customers: CustomerRow[];
  tickets: Omit<TicketRow, 'state'>[];
  invoices: InvoiceRow[];
  payments: PaymentRow[];
  callbacks: CallbackRow[];
  log: LogRow[];
}

const SCHEMA = `
  CREATE TABLE customers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE
  ) STRICT;

  CREATE TABLE invoices (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL REFERENCES customers(id),
    plan TEXT NOT NULL,
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
    currency TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('open', 'paid', 'cancelled', 'refunded')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    paid_at TEXT,
    cancelled_at TEXT
  ) STRICT;

  CREATE TABLE payments (
    id TEXT PRIMARY KEY,
    invoice_id TEXT NOT NULL REFERENCES invoices(id),
    customer_id TEXT NOT NULL REFERENCES customers(id),
    method TEXT NOT NULL CHECK (method IN ('card', 'bank_transfer', 'crypto')),
    kind TEXT NOT NULL CHECK (kind IN ('first', 'renewal')),
    attempt INTEGER NOT NULL CHECK (attempt > 0),
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
    currency TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    next_attempts_at TEXT NOT NULL -- JSON array of times
  ) STRICT;

  CREATE TABLE callbacks (
    id TEXT PRIMARY KEY,
    payment_id TEXT NOT NULL REFERENCES payments(id),
    event TEXT NOT NULL,
    amount_minor INTEGER NOT NULL,
    currency TEXT NOT NULL,
    received_at TEXT NOT NULL,
    http_status INTEGER NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('processed', 'duplicate', 'ignored', 'held', 'rejected'))
  ) STRICT;

  CREATE TABLE app_log (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error')),
    source TEXT NOT NULL,
    message TEXT NOT NULL,
    customer_id TEXT REFERENCES customers(id),
    payment_id TEXT REFERENCES payments(id),
    details TEXT NOT NULL
  ) STRICT;
  CREATE INDEX app_log_at ON app_log(at);

  CREATE TABLE tickets (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL REFERENCES customers(id),
    invoice_id TEXT NOT NULL REFERENCES invoices(id),
    lang TEXT NOT NULL CHECK (lang IN ('en', 'ru')),
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'investigated', 'fixed', 'rejected'))
  ) STRICT;

  CREATE TABLE proposals (
    id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL REFERENCES tickets(id),
    run_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('mark_paid', 'mark_failed', 'mark_refunded', 'refund')),
    cause TEXT NOT NULL,
    payment_id TEXT NOT NULL REFERENCES payments(id),
    amount_minor INTEGER NOT NULL,
    currency TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('waiting', 'applied', 'rejected', 'blocked')),
    created_at TEXT NOT NULL,
    decided_at TEXT,
    refund_sent_at TEXT,
    result TEXT NOT NULL -- JSON: a text per language, or null
  ) STRICT;

  CREATE TABLE audit (
    proposal_id TEXT PRIMARY KEY REFERENCES proposals(id),
    ticket_id TEXT NOT NULL REFERENCES tickets(id),
    payment_id TEXT NOT NULL REFERENCES payments(id),
    kind TEXT NOT NULL,
    at TEXT NOT NULL,
    payment_before TEXT NOT NULL,
    payment_after TEXT NOT NULL,
    invoice_before TEXT NOT NULL,
    invoice_after TEXT NOT NULL,
    gateway_status TEXT NOT NULL
  ) STRICT;
  CREATE UNIQUE INDEX one_applied_fix_of_a_kind ON audit(payment_id, kind);
`;

export type Store = ReturnType<typeof createStore>;

export function createStore(data: ShopData) {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);

  const statements = new Map<string, Database.Statement<unknown[], Columns>>();
  const prepare = (sql: string) => {
    const statement = statements.get(sql) ?? db.prepare<unknown[], Columns>(sql);
    statements.set(sql, statement);
    return statement;
  };

  const all = <T>(sql: string, ...values: unknown[]) =>
    prepare(sql)
      .all(...values)
      .map((columns) => fromColumns<T>(columns));
  const one = <T>(sql: string, ...values: unknown[]) => all<T>(sql, ...values)[0] ?? null;
  const change = (sql: string, ...values: unknown[]) => void prepare(sql).run(...values);

  // Table and column names come from this file and its types, never from a request.
  const insert = (table: string, row: object) => {
    const columns = toColumns(row);
    const names = Object.keys(columns);
    const sql = `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((name) => `@${name}`).join(', ')})`;
    prepare(sql).run(columns);
  };

  db.transaction(() => {
    for (const row of data.customers) insert('customers', row);
    for (const row of data.invoices) insert('invoices', row);
    for (const row of data.payments) insert('payments', row);
    for (const row of data.callbacks) insert('callbacks', row);
    for (const row of data.log) insert('app_log', row);
    for (const row of data.tickets) insert('tickets', row);
  })();

  return {
    transaction: (work: () => void) => db.transaction(work)(),
    close: () => void db.close(),

    tickets: () => all<TicketRow>('SELECT * FROM tickets ORDER BY created_at DESC'),
    ticket: (id: string) => one<TicketRow>('SELECT * FROM tickets WHERE id = ?', id),
    // A fixed ticket stays fixed until the visitor starts over.
    setTicketState: (id: string, state: TicketState) =>
      change(`UPDATE tickets SET state = ? WHERE id = ? AND state <> 'fixed'`, state, id),

    customer: (id: string) => one<CustomerRow>('SELECT * FROM customers WHERE id = ?', id),
    customers: () => all<CustomerRow>('SELECT * FROM customers ORDER BY id'),

    invoice: (id: string) => one<InvoiceRow>('SELECT * FROM invoices WHERE id = ?', id),
    invoicesOf: (customerId: string) =>
      all<InvoiceRow>('SELECT * FROM invoices WHERE customer_id = ? ORDER BY created_at', customerId),
    setInvoiceStatus: (id: string, status: InvoiceStatus, paidAt: string | null, at: string) =>
      change(
        'UPDATE invoices SET status = ?, paid_at = ?, updated_at = ? WHERE id = ?',
        status,
        paidAt,
        at,
        id,
      ),

    payment: (id: string) => one<PaymentRow>('SELECT * FROM payments WHERE id = ?', id),
    paymentsOf: (customerId: string) =>
      all<PaymentRow>('SELECT * FROM payments WHERE customer_id = ? ORDER BY created_at', customerId),
    paymentsOfInvoice: (invoiceId: string) =>
      all<PaymentRow>('SELECT * FROM payments WHERE invoice_id = ? ORDER BY created_at', invoiceId),
    setPaymentStatus: (id: string, status: PaymentStatus, at: string) =>
      change('UPDATE payments SET status = ?, updated_at = ? WHERE id = ?', status, at, id),

    callbacksOf: (paymentId: string) =>
      all<CallbackRow>('SELECT * FROM callbacks WHERE payment_id = ? ORDER BY received_at', paymentId),

    logBetween: (from: string, to: string) =>
      all<LogRow>('SELECT * FROM app_log WHERE at BETWEEN ? AND ? ORDER BY id', from, to),
    logStartsAt: () => one<{ at: string }>('SELECT at FROM app_log ORDER BY id LIMIT 1')?.at ?? null,
    failuresOf: (paymentId: string) =>
      all<LogRow>(`SELECT * FROM app_log WHERE payment_id = ? AND level <> 'info' ORDER BY id`, paymentId),
    /** Other payments that are still pending and have the same warning or error in the log within 12 hours. */
    sameSymptom: (paymentId: string) =>
      all<SameSymptomRow>(
        `SELECT other.payment_id, other.message, MIN(other.at) AS first_at, COUNT(*) AS times
         FROM app_log AS other
         JOIN payments ON payments.id = other.payment_id AND payments.status = 'pending'
         WHERE other.level <> 'info' AND other.payment_id <> @paymentId AND EXISTS (
           SELECT 1 FROM app_log AS own
           WHERE own.payment_id = @paymentId AND own.level <> 'info' AND own.message = other.message
             AND ABS(unixepoch(own.at) - unixepoch(other.at)) <= 12 * 3600
         )
         GROUP BY other.payment_id, other.message
         ORDER BY first_at`,
        { paymentId },
      ),

    addProposal: (row: ProposalRow) => insert('proposals', row),
    proposal: (id: string) => one<ProposalRow>('SELECT * FROM proposals WHERE id = ?', id),
    waitingProposals: (ticketId: string) =>
      all<ProposalRow>(`SELECT * FROM proposals WHERE ticket_id = ? AND state = 'waiting'`, ticketId),
    decideProposal: (id: string, state: ProposalState, at: string, result: Localized | null) =>
      change(
        'UPDATE proposals SET state = ?, decided_at = ?, result = ? WHERE id = ?',
        state,
        at,
        JSON.stringify(result),
        id,
      ),
    explainWaiting: (id: string, result: Localized) =>
      change('UPDATE proposals SET result = ? WHERE id = ?', JSON.stringify(result), id),
    markRefundSent: (id: string, at: string) =>
      change('UPDATE proposals SET refund_sent_at = ? WHERE id = ?', at, id),

    addAudit: (row: AuditRow) => insert('audit', row),
    auditOf: (ticketId: string) =>
      all<AuditRow>('SELECT * FROM audit WHERE ticket_id = ? ORDER BY at', ticketId),
  };
}

/* ---------- rows: snake_case columns and two columns for money <-> camelCase objects ---------- */

type Columns = Record<string, unknown>;

const JSON_COLUMNS = new Set(['next_attempts_at', 'result']);

function toColumns({ amount, ...row }: { amount?: Money }): Columns {
  const columns: Columns = amount ? { amount_minor: amount.minor, currency: amount.currency } : {};
  for (const [key, value] of Object.entries(row)) {
    const name = key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
    columns[name] = JSON_COLUMNS.has(name) ? JSON.stringify(value) : value;
  }
  return columns;
}

function fromColumns<T>({ amount_minor: minor, currency, ...columns }: Columns): T {
  const row: Record<string, unknown> = minor === undefined ? {} : { amount: { minor, currency } };
  for (const [name, value] of Object.entries(columns)) {
    const key = name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
    row[key] = JSON_COLUMNS.has(name) ? JSON.parse(String(value)) : value;
  }
  return row as T;
}
