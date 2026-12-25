// DemoPay, the made-up payment gateway. It is a real HTTP server with its own data and its own signature
// check, so the shop has to deal with everything a network brings: refusals, delays and silence.

import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Gateway } from '../contract.ts';
import { createMerchant, type Merchant } from './merchant.ts';
import { HEADERS, isAuthentic } from './signature.ts';

interface Reply {
  status: number;
  body: unknown;
}

const MAX_BODY_BYTES = 10_000;
const ROUTE = /^\/v1\/payments\/([\w-]+)(?:\/(deliveries|refunds))?$/;

export async function startGateway(): Promise<Gateway> {
  const secret = randomBytes(32).toString('hex');
  const merchants = new Map<string, Merchant>();

  const server = createServer(async (request, response) => {
    const reply = await answer(request, secret, merchants).catch(() => failure(500, 'internal_error'));
    if (reply === 'silence') return;
    response.writeHead(reply.status, { 'content-type': 'application/json' }).end(JSON.stringify(reply.body));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    secret,
    seedMerchant: (merchantId, data) => void merchants.set(merchantId, createMerchant(data)),
    dropMerchant: (merchantId) => void merchants.delete(merchantId),
    async close() {
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections(); // the silent payment keeps its connections open
      await closed;
    },
  };
}

async function answer(
  request: IncomingMessage,
  secret: string,
  merchants: ReadonlyMap<string, Merchant>,
): Promise<Reply | 'silence'> {
  const { method = '', url: path = '' } = request;
  const body = await readBody(request);
  if (body === null) return failure(413, 'body_too_large');

  const merchantId = header(request, HEADERS.merchant);
  const signed = { timestamp: header(request, HEADERS.timestamp), merchant: merchantId, method, path, body };
  if (!isAuthentic(secret, signed, header(request, HEADERS.signature))) return failure(401, 'bad_signature');

  const merchant = merchants.get(merchantId);
  if (!merchant) return failure(403, 'unknown_merchant');

  const [, paymentId = '', part] = ROUTE.exec(path) ?? [];
  const record = merchant.find(paymentId);
  if (!record) return failure(404, 'not_found');
  if (record.silent) return 'silence';

  if (method === 'GET' && !part) return success(record.payment);
  if (method === 'GET' && part === 'deliveries') return success(record.deliveries);
  if (method === 'GET' && part === 'refunds') return success(merchant.refundsOf(paymentId));
  if (method === 'POST' && part === 'refunds') {
    const key = idempotencyKey(body);
    if (!key) return failure(400, 'idempotency_key_required');
    return merchant.refund(record.payment, key) ? success(record.payment) : failure(409, 'refund_refused');
  }
  return failure(405, 'method_not_allowed');
}

const success = (body: unknown): Reply => ({ status: 200, body });
const failure = (status: number, error: string): Reply => ({ status, body: { error } });

function header(request: IncomingMessage, name: string): string {
  return String(request.headers[name] ?? '');
}

async function readBody(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// The key travels in the body and not in a header, because the body is covered by the signature.
function idempotencyKey(body: string): string | null {
  try {
    const key = JSON.parse(body)?.idempotencyKey;
    return typeof key === 'string' && key !== '' ? key : null;
  } catch {
    return null;
  }
}
