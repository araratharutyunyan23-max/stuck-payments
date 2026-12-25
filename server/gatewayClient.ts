import type { Money } from '../shared/types.ts';
import type {
  DeliveryAttempt,
  GatewayClient,
  GatewayError,
  GatewayPayment,
  GatewayResult,
} from './contract.ts';
import { GATEWAY_STATUS } from './facts.ts';
import { HEADERS, sign, unixSeconds } from './gateway/signature.ts';

export interface GatewayClientOptions {
  url: string;
  secret: string;
  merchantId: string;
}

/** Returns null for an answer that nobody should decide anything on. */
type Parser<T> = (answer: unknown) => T | null;

const TIMEOUT_MS = 1200;

export function createGatewayClient({ url, secret, merchantId }: GatewayClientOptions): GatewayClient {
  async function send<T>(
    method: 'GET' | 'POST',
    path: string,
    parse: Parser<T>,
    body = '',
  ): Promise<GatewayResult<T>> {
    const timestamp = String(unixSeconds());
    const headers = {
      'content-type': 'application/json',
      [HEADERS.merchant]: merchantId,
      [HEADERS.timestamp]: timestamp,
      [HEADERS.signature]: sign(secret, { timestamp, merchant: merchantId, method, path, body }),
    };
    try {
      const signal = AbortSignal.timeout(TIMEOUT_MS);
      const response = await fetch(url + path, { method, headers, body: body || null, signal });
      const answer = await response.json();
      if (!response.ok) return { ok: false, error: errorFor(response.status) };
      const value = parse(answer);
      return value ? { ok: true, value } : { ok: false, error: 'bad_answer' };
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === 'TimeoutError';
      return { ok: false, error: isTimeout ? 'timeout' : 'unavailable' };
    }
  }

  async function read<T>(path: string, parse: Parser<T>): Promise<GatewayResult<T>> {
    const first = await send('GET', path, parse);
    return !first.ok && isTemporary(first.error) ? send('GET', path, parse) : first;
  }

  const paymentPath = (paymentId: string) => `/v1/payments/${encodeURIComponent(paymentId)}`;

  return {
    getPayment: (paymentId) => read(paymentPath(paymentId), parsePayment(paymentId)),
    getDeliveries: (paymentId) => read(`${paymentPath(paymentId)}/deliveries`, parseDeliveries(paymentId)),
    // Never repeated here: after a lost answer a person decides, and the same key keeps the money safe.
    refund: (paymentId, idempotencyKey) =>
      send(
        'POST',
        `${paymentPath(paymentId)}/refunds`,
        parsePayment(paymentId),
        JSON.stringify({ idempotencyKey }),
      ),
  };
}

/** No answer that can be used. Asking again can help, and nobody knows what happened on the other side. */
export function isTemporary(error: GatewayError): boolean {
  return error === 'timeout' || error === 'unavailable' || error === 'bad_answer';
}

function errorFor(httpStatus: number): GatewayError {
  if (httpStatus === 404) return 'not_found';
  return httpStatus >= 500 ? 'unavailable' : 'refused';
}

/* ---------- the shape of an answer: the rules compare its status, amounts and times ---------- */

const parsePayment =
  (paymentId: string): Parser<GatewayPayment> =>
  (answer) => {
    const { id, status, amount, received, createdAt, statusAt, paidAt, refundedAt, note } = fieldsOf(answer);
    const isGood =
      id === paymentId &&
      Object.hasOwn(GATEWAY_STATUS, String(status)) &&
      isMoney(amount) &&
      (received === null || isMoney(received)) &&
      isTime(createdAt) &&
      isTime(statusAt) &&
      (paidAt === null || isTime(paidAt)) &&
      (refundedAt === null || isTime(refundedAt)) &&
      (note === null || typeof note === 'string');
    return isGood ? (answer as GatewayPayment) : null;
  };

const parseDeliveries =
  (paymentId: string): Parser<DeliveryAttempt[]> =>
  (answer) => {
    const isGood = (delivery: unknown) => {
      const { id, paymentId: about, event, at, httpStatus, durationMs } = fieldsOf(delivery);
      return (
        typeof id === 'string' &&
        about === paymentId &&
        typeof event === 'string' &&
        isTime(at) &&
        (httpStatus === null || Number.isInteger(httpStatus)) &&
        Number.isInteger(durationMs)
      );
    };
    return Array.isArray(answer) && answer.every(isGood) ? answer : null;
  };

function fieldsOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? { ...value } : {};
}

function isMoney(value: unknown): value is Money {
  const { minor, currency } = fieldsOf(value);
  return Number.isSafeInteger(minor) && Number(minor) >= 0 && /^[A-Z]{3,4}$/.test(String(currency));
}

function isTime(value: unknown): boolean {
  const looksRight = typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(value);
  return looksRight && !Number.isNaN(Date.parse(value));
}
