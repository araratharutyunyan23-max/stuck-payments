import { createHmac, timingSafeEqual } from 'node:crypto';

export interface SignedRequest {
  timestamp: string; // Unix time in seconds
  merchant: string;
  method: string;
  path: string;
  body: string;
}

export const HEADERS = {
  merchant: 'demopay-merchant',
  timestamp: 'demopay-timestamp',
  signature: 'demopay-signature',
} as const;

const WINDOW_SECONDS = 5 * 60;

export function unixSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

export function sign(secret: string, { timestamp, merchant, method, path, body }: SignedRequest): string {
  const signedText = [timestamp, merchant, method, path, body].join('\n');
  return createHmac('sha256', secret).update(signedText).digest('hex');
}

export function isAuthentic(secret: string, request: SignedRequest, signature: string): boolean {
  return isFresh(request.timestamp) && isEqual(sign(secret, request), signature);
}

function isFresh(timestamp: string): boolean {
  return /^\d{1,12}$/.test(timestamp) && Math.abs(unixSeconds() - Number(timestamp)) <= WINDOW_SECONDS;
}

function isEqual(expected: string, given: string): boolean {
  const left = Buffer.from(expected);
  const right = Buffer.from(given);
  return left.length === right.length && timingSafeEqual(left, right);
}
