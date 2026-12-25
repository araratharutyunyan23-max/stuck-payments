// The seven reading tools of section 6. The model sees `data`, the visitor sees the rest.
// A tool answers only about the customer of the ticket, whatever the model asks for.

import { formatMoney } from '../../shared/money.ts';
import type { Localized, TimelineEntry, ToolName } from '../../shared/types.ts';
import { isoTime } from '../clock.ts';
import type {
  Clock,
  DeliveryAttempt,
  GatewayClient,
  GatewayError,
  GatewayPayment,
  InvoiceRow,
  PaymentRow,
  ToolDefinition,
  ToolResult,
} from '../contract.ts';
import type { CallbackRow, LogRow, Store } from '../db.ts';
import {
  callbackFact,
  callbackOutcome,
  deliveryAnswer,
  deliveryFact,
  formatMoment,
  gatewayErrorFact,
  gatewayFact,
  gatewayLine,
  invoiceFact,
  invoiceLine,
  isAccepted,
  logFact,
  paymentFact,
  paymentLine,
  receiptLine,
  same,
  sameSymptomFact,
} from '../facts.ts';

export interface ToolContext {
  store: Store;
  gateway: GatewayClient;
  clock: Clock;
  customerId: string; // who wrote the ticket
}

type Input = Record<string, unknown>;

const MAX_LOG_LINES = 30;

/* ---------- what the model reads about the tools ---------- */

const PAYMENT_INPUT = {
  type: 'object',
  properties: {
    paymentId: { type: 'string', pattern: '^p_[0-9]{4}$', description: 'A payment id, for example p_1234.' },
  },
  required: ['paymentId'],
  additionalProperties: false,
};

const TIME_FORMAT = '2026-12-23T13:00:00Z';

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'find_payments',
    description:
      'Lists the invoices and payments of the customer who wrote the ticket, as our own database has them. Call it first when you do not know the payment id. Our statuses can be out of date: a payment that is pending here may be paid, expired or refunded at DemoPay. Several payments can belong to one invoice.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_payment',
    description:
      'Returns our full record of one payment and its invoice: method, attempt number, when our status last changed, when the invoice was paid or cancelled, and other payments of the same invoice. For a subscription renewal that failed it also lists the times of the next automatic attempts in nextAttemptsAt. Without this field no further attempt is planned.',
    inputSchema: PAYMENT_INPUT,
  },
  {
    name: 'get_callbacks',
    description:
      'Lists the callbacks from DemoPay that our server saved for one payment, with the amount in the callback and what our server did with it. Outcomes: processed (applied), duplicate (the payment already had this status), ignored (our server does not know this event), held (saved, but the invoice was left as it was), rejected (the signature did not match). An empty list means that nothing was saved. It does not mean that nothing was sent: a server that fails early saves nothing. Compare it with get_delivery_attempts and read_app_log.',
    inputSchema: PAYMENT_INPUT,
  },
  {
    name: 'read_app_log',
    description: `Reads our application log between two times, oldest line first, at most ${MAX_LOG_LINES} lines. All times are UTC. Lines about other customers have no payment id and no details. "total" says how many lines match: if it is larger than the number of lines you got, narrow the time range or use "contains". An empty list means that nothing matching was logged in this range. logStartsAt is the oldest line we still have. Useful a few minutes around a moment you know from another tool, because releases, configuration changes and errors that explain a failure are written here.`,
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: `Start of the range in UTC, for example ${TIME_FORMAT}.` },
        to: { type: 'string', description: 'End of the range in UTC, same format. Not earlier than from.' },
        contains: {
          type: 'string',
          description:
            'Optional. Only lines with this text, upper and lower case are the same. For example p_1234, error or release.',
        },
      },
      required: ['from', 'to'],
      additionalProperties: false,
    },
  },
  {
    name: 'ask_gateway',
    description:
      'Asks DemoPay, the payment gateway, for its own record of one payment. This is the only source that knows whether money really moved: status, amount asked, amount received, times and a note. Statuses: created, processing, paid, underpaid, declined, expired, refunded. No fix that changes data is possible without this answer. If DemoPay does not answer, the tool returns an error: the state of the payment is then unknown, and our own record does not replace the answer.',
    inputSchema: PAYMENT_INPUT,
  },
  {
    name: 'get_delivery_attempts',
    description:
      'Asks DemoPay how it tried to deliver callbacks about one payment to our server and what our server answered each time. DemoPay repeats a delivery that was not accepted, up to four attempts, and lastAttempt says that it will not try again. "no answer" means that our server was too slow, it may still have done the work. An empty list means that DemoPay had nothing to send for this payment.',
    inputSchema: PAYMENT_INPUT,
  },
  {
    name: 'find_same_symptom',
    description:
      'Finds payments of other customers that are still pending in our records and have the same warning or error in our log within 12 hours of this payment. Use it when you have found a failure on our side, to see who else was hit. Returns payment ids without names. An empty list means that no other pending payment has the same error, or that our log has no error about this payment.',
    inputSchema: PAYMENT_INPUT,
  },
];

/* ---------- running a tool ---------- */

/** The input is wrong or not allowed. The model gets the text back and can correct itself. */
class InputError extends Error {
  readonly reason: Localized;
  constructor(reason: Localized) {
    super(reason.en);
    this.reason = reason;
  }
}

const HANDLERS: Record<ToolName, (input: Input, context: ToolContext) => ToolResult | Promise<ToolResult>> = {
  find_payments: (_, context) => findPayments(context),
  get_payment: (input, context) => getPayment(ownPayment(input, context), context),
  get_callbacks: (input, context) => getCallbacks(ownPayment(input, context), context),
  read_app_log: readAppLog,
  ask_gateway: (input, context) => askGateway(ownPayment(input, context), context),
  get_delivery_attempts: (input, context) => getDeliveryAttempts(ownPayment(input, context), context),
  find_same_symptom: (input, context) => findSameSymptom(ownPayment(input, context), context),
};

export async function runTool(tool: ToolName, input: Input, context: ToolContext): Promise<ToolResult> {
  try {
    checkFields(tool, input);
    return await HANDLERS[tool](input, context);
  } catch (error) {
    if (error instanceof InputError) return refused(error.reason);
    throw error;
  }
}

function refused(reason: Localized): ToolResult {
  return {
    ok: false,
    data: { error: reason.en },
    facts: [],
    lines: [receiptLine({ en: 'Refused', ru: 'Отказ' }, reason, 'bad')],
    summary: reason,
  };
}

/* ---------- input ---------- */

function checkFields(tool: ToolName, input: Input): void {
  const definition = TOOL_DEFINITIONS.find(({ name }) => name === tool);
  if (!definition) {
    throw new InputError({ en: `There is no tool "${tool}".`, ru: `Инструмента «${tool}» нет.` });
  }
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new InputError({ en: 'The input has to be an object.', ru: 'На вход нужен объект.' });
  }
  const known = Object.keys(definition.inputSchema.properties as object);
  const unknown = Object.keys(input).filter((field) => !known.includes(field));
  if (unknown.length > 0) {
    throw new InputError({
      en: `Unknown field: ${unknown.join(', ')}. Allowed: ${known.join(', ') || 'no fields'}.`,
      ru: `Неизвестное поле: ${unknown.join(', ')}. Допустимы: ${known.join(', ') || 'никакие'}.`,
    });
  }
}

function ownPayment({ paymentId }: Input, { store, customerId }: ToolContext): PaymentRow {
  if (typeof paymentId !== 'string' || !/^p_\d{4}$/.test(paymentId)) {
    throw new InputError({
      en: 'paymentId has to look like p_1234.',
      ru: 'paymentId должен выглядеть как p_1234.',
    });
  }
  const payment = store.payment(paymentId);
  if (!payment) {
    throw new InputError({ en: `There is no payment ${paymentId}.`, ru: `Платежа ${paymentId} нет.` });
  }
  if (payment.customerId !== customerId) {
    throw new InputError({
      en: 'This payment belongs to another customer.',
      ru: 'Этот платёж принадлежит другому клиенту.',
    });
  }
  return payment;
}

function timeRange({ from, to }: Input): { from: string; to: string } {
  const range = { from: utcTime('from', from), to: utcTime('to', to) };
  if (range.from > range.to) {
    throw new InputError({ en: '"from" is later than "to".', ru: 'Время «from» позже, чем «to».' });
  }
  return range;
}

function utcTime(field: string, value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  const time = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/.test(text) ? Date.parse(text) : Number.NaN;
  if (Number.isNaN(time)) {
    throw new InputError({
      en: `"${field}" has to be a UTC time like ${TIME_FORMAT}.`,
      ru: `«${field}» должно быть временем UTC, например ${TIME_FORMAT}.`,
    });
  }
  return isoTime(new Date(time));
}

function searchText({ contains }: Input): string {
  if (contains === undefined) return '';
  if (typeof contains === 'string') return contains.trim().toLowerCase();
  throw new InputError({ en: '"contains" has to be a text.', ru: '«contains» должно быть строкой.' });
}

/* ---------- our records ---------- */

function findPayments({ store, customerId }: ToolContext): ToolResult {
  const invoices = store.invoicesOf(customerId);
  const payments = store.paymentsOf(customerId);
  return {
    ok: true,
    data: {
      invoices: invoices.map(invoiceData),
      payments: payments.map(({ id, invoiceId, amount, status, createdAt }) => ({
        ref: `payment:${id}`,
        id,
        invoiceId,
        amount: formatMoney(amount),
        status,
        createdAt,
      })),
    },
    facts: [...invoices.map(invoiceFact), ...payments.map(paymentFact)],
    lines: [...invoices.map(invoiceLine), ...payments.map(paymentLine)].slice(0, 4),
    summary: {
      en: `Our records for this customer. Invoices: ${invoices.length}, payments: ${payments.length}.`,
      ru: `Наши записи о клиенте. Счетов: ${invoices.length}, платежей: ${payments.length}.`,
    },
  };
}

function getPayment(payment: PaymentRow, { store }: ToolContext): ToolResult {
  const invoice = store.invoice(payment.invoiceId) as InvoiceRow; // a foreign key guarantees it
  const others = store.paymentsOfInvoice(invoice.id).filter(({ id }) => id !== payment.id);
  const { id, method, kind, attempt, status, createdAt, updatedAt, nextAttemptsAt } = payment;
  const line = paymentLine(payment);
  return {
    ok: true,
    data: {
      payment: {
        ref: `payment:${id}`,
        id,
        method,
        kind,
        attempt,
        amount: formatMoney(payment.amount),
        status,
        createdAt,
        updatedAt,
        ...(nextAttemptsAt.length > 0 && { nextAttemptsAt }),
      },
      invoice: invoiceData(invoice),
      otherPaymentsOfInvoice: others.map((other) => other.id),
    },
    facts: [invoiceFact(invoice), paymentFact(payment)],
    lines: [line, invoiceLine(invoice), ...nextAttemptsAt.slice(0, 2).map(nextAttemptLine)],
    summary: {
      en: `Our record of ${id}: ${line.value.en}.`,
      ru: `Платёж ${id} у нас: ${line.value.ru}.`,
    },
  };
}

function nextAttemptLine(at: string) {
  return receiptLine({ en: 'Next attempt', ru: 'Следующая попытка' }, formatMoment(at));
}

function invoiceData({ id, plan, amount, status, createdAt, paidAt, cancelledAt }: InvoiceRow) {
  return {
    ref: `invoice:${id}`,
    id,
    plan,
    amount: formatMoney(amount),
    status,
    createdAt,
    ...(paidAt && { paidAt }),
    ...(cancelledAt && { cancelledAt }),
  };
}

function getCallbacks(payment: PaymentRow, { store }: ToolContext): ToolResult {
  const callbacks = store.callbacksOf(payment.id);
  const total = callbacks.length;
  return {
    ok: true,
    data: { callbacks: callbacks.map(callbackData) },
    facts: callbacks.map(callbackFact),
    lines: [
      receiptLine({ en: 'Callbacks we saved', ru: 'Сохранено уведомлений' }, same(String(total))),
      ...outcomeLines(callbacks),
    ],
    summary: {
      en:
        total > 0
          ? `Callbacks saved for ${payment.id}: ${total}.`
          : `No callback for ${payment.id} is saved.`,
      ru:
        total > 0
          ? `Уведомлений DemoPay о ${payment.id} в нашей базе: ${total}.`
          : `В нашей базе нет уведомлений DemoPay о ${payment.id}.`,
    },
  };
}

function callbackData({ id, event, amount, receivedAt, httpStatus, outcome }: CallbackRow) {
  return { ref: `callback:${id}`, event, amount: formatMoney(amount), receivedAt, httpStatus, outcome };
}

function outcomeLines(callbacks: CallbackRow[]) {
  const outcomes = [...new Set(callbacks.map((callback) => callback.outcome))].slice(0, 3);
  return outcomes.map((outcome) => {
    const count = callbacks.filter((callback) => callback.outcome === outcome).length;
    const { en, ru } = callbackOutcome(outcome);
    const tone = outcome === 'processed' ? 'good' : outcome === 'duplicate' ? 'neutral' : 'bad';
    return receiptLine({ en: capitalize(en), ru: capitalize(ru) }, same(String(count)), tone);
  });
}

/* ---------- the log ---------- */

function readAppLog(input: Input, { store, customerId }: ToolContext): ToolResult {
  const { from, to } = timeRange(input);
  const wanted = searchText(input);
  // The search runs over the text that is shown, so it cannot be used to guess what is hidden.
  const found = store
    .logBetween(from, to)
    .map((row) => ({ row, text: logText(row, customerId) }))
    .filter(({ text }) => text.toLowerCase().includes(wanted));
  const shown = found.slice(0, MAX_LOG_LINES);
  const own = shown.filter(({ row }) => row.customerId === customerId);
  const problems = own.filter(({ row }) => row.level !== 'info').length;
  const count = found.length > shown.length ? `${shown.length} / ${found.length}` : String(shown.length);
  return {
    ok: true,
    data: {
      logStartsAt: store.logStartsAt(),
      total: found.length,
      lines: shown.map(({ row, text }) => ({ ref: `log:${row.id}`, at: row.at, level: row.level, text })),
    },
    facts: shown.filter(({ row }) => belongsOnTimeline(row, customerId)).map(({ row }) => logFact(row)),
    lines: [
      receiptLine({ en: 'Log lines read', ru: 'Прочитано строк журнала' }, same(count)),
      receiptLine({ en: 'About this customer', ru: 'Об этом клиенте' }, same(String(own.length))),
      receiptLine(
        { en: 'With errors', ru: 'С ошибками' },
        same(String(problems)),
        problems > 0 ? 'bad' : 'neutral',
      ),
    ],
    summary: {
      en: `Log lines read: ${count}. Warnings and errors about this customer: ${problems}.`,
      ru: `Прочитано строк журнала: ${count}. Ошибок по этому клиенту: ${problems}.`,
    },
  };
}

/** The message of a line never says who it is about. That is in the payment id and the details. */
function logText(
  { source, message, paymentId, details, customerId: owner }: LogRow,
  customerId: string,
): string {
  const isForeign = owner !== null && owner !== customerId;
  const about = isForeign ? [] : [paymentId && `payment=${paymentId}`, details];
  return [`${source}:`, message, ...about].filter(Boolean).join(' ');
}

const SYSTEM_CHANGES = ['release', 'migration', 'config'];

function belongsOnTimeline(row: LogRow, customerId: string): boolean {
  return row.customerId === customerId || SYSTEM_CHANGES.includes(row.source);
}

function findSameSymptom(payment: PaymentRow, { store }: ToolContext): ToolResult {
  const others = store.sameSymptom(payment.id);
  const errors = [...new Set(store.failuresOf(payment.id).map((row) => row.message))];
  const ids = others.map((row) => row.paymentId).join(', ');
  return {
    ok: true,
    data: {
      errorsOfThisPayment: errors,
      payments: others.map(({ paymentId, message, firstAt, times }) => ({
        ref: `payment:${paymentId}`,
        id: paymentId,
        error: message,
        firstAt,
        times,
      })),
    },
    facts: others.map(sameSymptomFact),
    lines: [
      receiptLine(
        { en: 'Other payments, same error', ru: 'Другие платежи с той же ошибкой' },
        others.length > 0 ? same(ids) : { en: 'none', ru: 'нет' },
        others.length > 0 ? 'bad' : 'neutral',
      ),
    ],
    summary:
      others.length > 0
        ? {
            en: `The same error hit other payments: ${ids}.`,
            ru: `С той же ошибкой застряли другие платежи: ${ids}.`,
          }
        : { en: 'No other payment has the same error.', ru: 'Других платежей с такой ошибкой нет.' },
  };
}

/* ---------- DemoPay ---------- */

const GATEWAY_ERROR: Record<GatewayError, Localized> = {
  timeout: { en: 'did not answer in time', ru: 'не ответил вовремя' },
  unavailable: { en: 'cannot be reached', ru: 'недоступен' },
  bad_answer: { en: 'gave an answer that cannot be used', ru: 'дал ответ, которому нельзя верить' },
  refused: { en: 'refused our request', ru: 'отклонил наш запрос' },
  not_found: { en: 'does not know this payment', ru: 'не знает такого платежа' },
};

async function askGateway(payment: PaymentRow, context: ToolContext): Promise<ToolResult> {
  const answer = await context.gateway.getPayment(payment.id);
  if (!answer.ok) {
    return { ...gatewayFailed(payment.id, answer.error, context.clock), gatewayPayment: null };
  }

  const line = gatewayLine(answer.value);
  return {
    ok: true,
    data: gatewayData(answer.value),
    facts: [gatewayFact(answer.value)],
    lines: [line, ...gatewayTimeLines(answer.value)],
    summary: {
      en: `DemoPay about ${payment.id}: ${line.value.en}.`,
      ru: `DemoPay о платеже ${payment.id}: ${line.value.ru}.`,
    },
    gatewayPayment: answer.value,
  };
}

function gatewayData(payment: GatewayPayment) {
  const { id, status, amount, received, createdAt, statusAt, paidAt, refundedAt, note } = payment;
  return {
    ref: `gateway:${id}`,
    status,
    asked: formatMoney(amount),
    received: received ? formatMoney(received) : null,
    createdAt,
    statusSince: statusAt,
    ...(paidAt && { paidAt }),
    ...(refundedAt && { refundedAt }),
    ...(note && { note }),
  };
}

function gatewayTimeLines({ statusAt, paidAt, refundedAt }: GatewayPayment) {
  if (!paidAt) return [receiptLine({ en: 'Status since', ru: 'Статус с' }, formatMoment(statusAt))];
  const paid = receiptLine({ en: 'Paid at', ru: 'Оплачен' }, formatMoment(paidAt));
  if (!refundedAt) return [paid];
  return [paid, receiptLine({ en: 'Refunded at', ru: 'Возвращён' }, formatMoment(refundedAt))];
}

async function getDeliveryAttempts(payment: PaymentRow, context: ToolContext): Promise<ToolResult> {
  const answer = await context.gateway.getDeliveries(payment.id);
  if (!answer.ok) return gatewayFailed(payment.id, answer.error, context.clock);

  const deliveries = answer.value;
  const accepted = deliveries.filter(isAccepted).length;
  const total = deliveries.length;
  return {
    ok: true,
    data: { deliveries: deliveries.map(deliveryData) },
    facts: deliveries.map(deliveryFact),
    lines: [
      receiptLine({ en: 'Deliveries to us', ru: 'Попыток доставки' }, same(String(total))),
      receiptLine(
        { en: 'We accepted', ru: 'Мы приняли' },
        same(String(accepted)),
        total === 0 ? 'neutral' : accepted > 0 ? 'good' : 'bad',
      ),
      ...failedAnswerLine(deliveries),
    ],
    summary:
      total > 0
        ? {
            en: `DemoPay sent callbacks to us. Attempts: ${total}, accepted: ${accepted}.`,
            ru: `DemoPay отправлял нам уведомления. Попыток: ${total}, принято: ${accepted}.`,
          }
        : {
            en: 'DemoPay had no callbacks to send for this payment.',
            ru: 'По этому платежу DemoPay ничего не отправлял.',
          },
  };
}

function deliveryData(delivery: DeliveryAttempt) {
  const { id, event, at, attempt, durationMs, lastAttempt } = delivery;
  const ourAnswer = deliveryAnswer(delivery).en;
  return { ref: `delivery:${id}`, event, at, attempt, ourAnswer, durationMs, lastAttempt };
}

function failedAnswerLine(deliveries: DeliveryAttempt[]) {
  const failed = deliveries.find((delivery) => !isAccepted(delivery));
  return failed ? [receiptLine({ en: 'Our answer', ru: 'Наш ответ' }, deliveryAnswer(failed), 'bad')] : [];
}

function gatewayFailed(paymentId: string, error: GatewayError, clock: Clock): ToolResult {
  const askedAt = isoTime(clock.now());
  const what = GATEWAY_ERROR[error];
  const fact: TimelineEntry = gatewayErrorFact(paymentId, askedAt, what);
  return {
    ok: false,
    data: { ref: fact.ref, askedAt, error: `DemoPay ${what.en}. The state of ${paymentId} is not known.` },
    facts: [fact],
    lines: [receiptLine(same('DemoPay'), what, 'bad')],
    summary: { en: `DemoPay ${what.en}.`, ru: `DemoPay ${what.ru}.` },
  };
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
