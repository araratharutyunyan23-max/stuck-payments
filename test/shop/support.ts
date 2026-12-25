import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createDemoClock } from '../../server/clock.ts';
import type { Gateway, GatewayPayment, Shop } from '../../server/contract.ts';
import { HEADERS, sign, unixSeconds } from '../../server/gateway/signature.ts';
import { createShop } from '../../server/shop.ts';
import type { Cause, FixKind, Verdict } from '../../shared/types.ts';

export const TICKET_IDS = Array.from({ length: 15 }, (_, index) => `T-${101 + index}`);

let lastMerchant = 0;

/** A new visitor: a shop and a DemoPay merchant of its own. `url` can lead through a bad network. */
export function openShop(gateway: Gateway, url = gateway.url): { shop: Shop; merchantId: string } {
  const merchantId = `merchant-${++lastMerchant}`;
  gateway.seedMerchant(merchantId);
  const shop = createShop({
    merchantId,
    clock: createDemoClock(),
    gateway: { url, secret: gateway.secret },
  });
  return { shop, merchantId };
}

export function verdictOf(kind: FixKind, paymentId: string | null, cause: Cause): Verdict {
  return {
    paymentId,
    cause,
    side: 'our_system',
    whatHappened: 'Made for a test.',
    evidence: [],
    fix: { kind, paymentId, reason: 'Made for a test.' },
    reply: 'Made for a test.',
    alsoAffected: [],
    warning: null,
  };
}

export interface RawRequest {
  merchantId: string;
  method: 'GET' | 'POST';
  path: string;
  body?: string;
  secret?: string;
  timestamp?: number;
  sentBody?: string; // what really goes over the wire, if it is not what was signed
  sentPath?: string;
  sentMerchantId?: string;
}

/** A signed request without the shop's client, to act as the DemoPay dashboard or as an attacker. */
export function callGateway(gateway: Gateway, request: RawRequest): Promise<Response> {
  const { merchantId, method, path, body = '', secret = gateway.secret, timestamp = unixSeconds() } = request;
  const { sentBody = body, sentPath = path, sentMerchantId = merchantId } = request;
  const signed = { timestamp: String(timestamp), merchant: merchantId, method, path, body };
  return fetch(gateway.url + sentPath, {
    method,
    headers: {
      [HEADERS.merchant]: sentMerchantId,
      [HEADERS.timestamp]: signed.timestamp,
      [HEADERS.signature]: sign(secret, signed),
    },
    body: sentBody || null,
  });
}

/** Somebody returns the money in the DemoPay dashboard, past our shop. */
export async function refundInDashboard(gateway: Gateway, merchantId: string, paymentId: string) {
  const response = await callGateway(gateway, {
    merchantId,
    method: 'POST',
    path: `/v1/payments/${paymentId}/refunds`,
    body: JSON.stringify({ idempotencyKey: 'dashboard' }),
  });
  if (!response.ok) throw new Error(`The dashboard could not refund ${paymentId}`);
}

export async function refundsOf(gateway: Gateway, merchantId: string, paymentId: string): Promise<unknown[]> {
  const path = `/v1/payments/${paymentId}/refunds`;
  const response = await callGateway(gateway, { merchantId, method: 'GET', path });
  return (await response.json()) as unknown[];
}

export async function askAbout(gateway: Gateway, merchantId: string, paymentId: string) {
  const path = `/v1/payments/${paymentId}`;
  const response = await callGateway(gateway, { merchantId, method: 'GET', path });
  return (await response.json()) as GatewayPayment;
}

/* ---------- a bad network between the shop and DemoPay ---------- */

export type Fault =
  | 'lost_request' // DemoPay never sees it, the shop gets no answer
  | 'lost_answer' // DemoPay does the work, the shop gets no answer
  | 'broken_connection'
  | 'server_error'
  | 'not_json'
  | { json: unknown }; // DemoPay is not asked, the shop gets this

export interface Network {
  url: string; // give this to the shop instead of the address of DemoPay
  requests: string[]; // "POST /v1/payments/p_1108/refunds"
  fault: ((request: string) => Fault | null) | null;
  close(): Promise<void>;
}

export async function startNetwork(gateway: Gateway): Promise<Network> {
  const server = createServer(async (request, response) => {
    const name = `${request.method} ${request.url}`;
    network.requests.push(name);
    const fault = network.fault?.(name) ?? null;
    if (fault === 'broken_connection') return void request.socket.destroy();
    if (fault === 'server_error') return void response.writeHead(503).end('{}');
    if (fault === 'not_json') return void response.writeHead(200).end('<html>maintenance</html>');
    if (fault === 'lost_request') return;
    if (typeof fault === 'object' && fault)
      return void response.writeHead(200).end(JSON.stringify(fault.json));

    const answer = await passOn(request, response);
    if (answer && fault !== 'lost_answer') response.writeHead(answer.status).end(answer.text);
  });

  /** Null when the shop has stopped waiting before DemoPay answered. */
  async function passOn(request: IncomingMessage, response: ServerResponse) {
    const shopHasLeft = new AbortController();
    response.once('close', () => shopHasLeft.abort());
    const body = Buffer.concat(await request.toArray());
    try {
      const answer = await fetch(`${gateway.url}${request.url}`, {
        method: request.method ?? 'GET',
        headers: Object.values(HEADERS).map((header) => [header, String(request.headers[header])]),
        body: body.length > 0 ? body : null,
        signal: shopHasLeft.signal,
      });
      return { status: answer.status, text: await answer.text() };
    } catch (error) {
      if (shopHasLeft.signal.aborted) return null;
      throw error;
    }
  }

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const network: Network = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests: [],
    fault: null,
    async close() {
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
  return network;
}
