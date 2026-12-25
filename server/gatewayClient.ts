import type { DeliveryAttempt, GatewayClient, GatewayPayment, GatewayResult } from './contract.ts';
import { HEADERS, sign, unixSeconds } from './gateway/signature.ts';

export interface GatewayClientOptions {
  url: string;
  secret: string;
  merchantId: string;
}

type GatewayError = Extract<GatewayResult<unknown>, { ok: false }>['error'];

const TIMEOUT_MS = 1200;

export function createGatewayClient({ url, secret, merchantId }: GatewayClientOptions): GatewayClient {
  async function send<T>(method: 'GET' | 'POST', path: string, body = ''): Promise<GatewayResult<T>> {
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
      return response.ok ? { ok: true, value: answer as T } : { ok: false, error: errorFor(response.status) };
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === 'TimeoutError';
      return { ok: false, error: isTimeout ? 'timeout' : 'unavailable' };
    }
  }

  async function read<T>(path: string): Promise<GatewayResult<T>> {
    const first = await send<T>('GET', path);
    return !first.ok && isTemporary(first.error) ? send<T>('GET', path) : first;
  }

  const paymentPath = (paymentId: string) => `/v1/payments/${encodeURIComponent(paymentId)}`;

  return {
    getPayment: (paymentId) => read<GatewayPayment>(paymentPath(paymentId)),
    getDeliveries: (paymentId) => read<DeliveryAttempt[]>(`${paymentPath(paymentId)}/deliveries`),
    // Never repeated here: after a lost answer a person decides, and the same key keeps the money safe.
    refund: (paymentId, idempotencyKey) =>
      send<GatewayPayment>('POST', `${paymentPath(paymentId)}/refunds`, JSON.stringify({ idempotencyKey })),
  };
}

/** The answer did not come. Asking again can help, and nobody knows what happened on the other side. */
export function isTemporary(error: GatewayError): boolean {
  return error === 'timeout' || error === 'unavailable';
}

function errorFor(httpStatus: number): GatewayError {
  if (httpStatus === 404) return 'not_found';
  return httpStatus >= 500 ? 'unavailable' : 'refused';
}
