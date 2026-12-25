// The adapter talks to a local server that answers like the Messages API. The real API is not called here.

import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FINISH_TOOL } from '../../server/agent/finish.ts';
import { createAnthropicModel } from '../../server/agent/models/anthropic.ts';
import type { ModelTask } from '../../server/contract.ts';

interface SeenRequest {
  path: string | undefined;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown> & { messages: { role: string; content: unknown }[] };
}
type Answer = { status?: number; body: unknown } | 'hang' | 'disconnect';

let server: Server;
let baseURL: string;
let answers: Answer[];
let seen: SeenRequest[];

beforeAll(async () => {
  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    seen.push({ path: req.url, headers: req.headers, body: JSON.parse(body) });
    const answer = answers.shift();
    if (answer === 'hang') return;
    if (answer === undefined || answer === 'disconnect') {
      req.socket.destroy();
      return;
    }
    res.writeHead(answer.status ?? 200, { 'content-type': 'application/json', 'retry-after-ms': '1' });
    res.end(JSON.stringify(answer.body));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  answers = [];
  seen = [];
});

const task: ModelTask = {
  ticketId: 'T-1',
  lang: 'en',
  system: 'You investigate payments.',
  message: 'Ticket T-1',
  tools: [
    { name: 'ask_gateway', description: 'Asks DemoPay', inputSchema: { type: 'object', properties: {} } },
    FINISH_TOOL,
  ],
};
const thinking = { type: 'thinking', thinking: '', signature: 'c2lnbmVk' };
const call = (id: string) => ({ type: 'tool_use', id, name: 'ask_gateway', input: { paymentId: id } });

function message(stop_reason: string, content: unknown[], more = {}): Answer {
  const usage = {
    input_tokens: 10,
    cache_creation_input_tokens: null,
    cache_read_input_tokens: 900,
    output_tokens: 70,
  };
  const body = { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content };
  return { body: { ...body, stop_reason, stop_sequence: null, usage, ...more } };
}
const problem = (status: number, type: string): Answer => ({
  status,
  body: { type: 'error', error: { type, message: `Told by the server: ${type}` } },
});

const { signal } = new AbortController();
const open = () =>
  createAnthropicModel({ model: 'claude-opus-5-6', effort: 'high', apiKey: 'test-key', baseURL }).open(task);

describe('requests', () => {
  it('sends the model, the thinking, the effort, the tools and the ticket', async () => {
    answers = [message('tool_use', [call('p_1')])];
    await open().next([], signal);

    expect(seen[0]?.path).toBe('/v1/messages');
    expect(seen[0]?.body).toMatchObject({
      model: 'claude-opus-5-6',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'high' },
      system: task.system,
      tools: [{ name: 'ask_gateway', input_schema: { type: 'object' } }, { name: 'finish' }],
      messages: [{ role: 'user', content: 'Ticket T-1' }],
    });
    // Claude Opus 5.6 answers these with 400.
    for (const forbidden of ['temperature', 'top_p', 'top_k', 'tool_choice']) {
      expect(seen[0]?.body).not.toHaveProperty(forbidden);
    }
  });

  it('answers every call in one message and keeps the turn of the model unchanged', async () => {
    const turn = [thinking, { type: 'text', text: 'Let me look.' }, call('p_1'), call('p_2')];
    answers = [message('tool_use', turn), message('tool_use', [call('p_3')])];
    const session = open();

    const first = await session.next([], signal);
    expect(first.calls).toEqual([
      { id: 'p_1', tool: 'ask_gateway', input: { paymentId: 'p_1' } },
      { id: 'p_2', tool: 'ask_gateway', input: { paymentId: 'p_2' } },
    ]);
    expect(first.tokens).toEqual({ input: 10, cacheWrite: 0, cacheRead: 900, output: 70 });
    await session.next(
      [
        { id: 'p_1', ok: true, content: '{"status":"paid"}' },
        { id: 'p_2', ok: false, content: '{"error":"timeout"}' },
      ],
      signal,
    );

    expect(seen[1]?.body.messages).toEqual([
      { role: 'user', content: 'Ticket T-1' },
      { role: 'assistant', content: turn },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'p_1', is_error: false, content: '{"status":"paid"}' },
          { type: 'tool_result', tool_use_id: 'p_2', is_error: true, content: '{"error":"timeout"}' },
        ],
      },
    ]);
  });

  it('reminds of the tools after an answer without calls', async () => {
    answers = [
      message('end_turn', [{ type: 'text', text: 'It is paid.' }]),
      message('tool_use', [call('p_1')]),
    ];
    const session = open();
    expect((await session.next([], signal)).calls).toEqual([]);
    await session.next([], signal);
    expect(seen[1]?.body.messages.at(-1)).toEqual({
      role: 'user',
      content: expect.stringContaining('call finish'),
    });
  });
});

describe('answers that cannot be used', () => {
  it('a refusal is marked as one', async () => {
    const stop_details = { type: 'refusal', category: 'cyber', explanation: null };
    answers = [message('refusal', [], { stop_details })];
    await expect(open().next([], signal)).rejects.toMatchObject({
      refused: true,
      message: 'The model declined: cyber',
    });
  });

  it.each(['max_tokens', 'schema_enforcement_failed', 'model_context_window_exceeded'])(
    'calls of a turn that ended with %s are not run',
    async (stopReason) => {
      answers = [message(stopReason, [call('p_1')])];
      await expect(open().next([], signal)).rejects.toMatchObject({
        refused: false,
        message: expect.stringContaining(stopReason),
      });
    },
  );
});

describe('errors', () => {
  it('a short overload is repeated by the SDK', async () => {
    answers = [problem(529, 'overloaded_error'), message('tool_use', [call('p_1')])];
    expect((await open().next([], signal)).calls).toHaveLength(1);
    expect(seen).toHaveLength(2);
  });

  it.each([
    [529, 'overloaded_error', 'The API is overloaded', 3],
    [429, 'rate_limit_error', 'The API limit is used up', 3],
    [401, 'authentication_error', 'The API refused the request: 401', 1],
    [400, 'invalid_request_error', 'The API refused the request: 400', 1],
  ])('%i becomes a ModelError', async (status, type, text, requests) => {
    answers = Array.from({ length: 3 }, () => problem(status, type));
    await expect(open().next([], signal)).rejects.toMatchObject({
      name: 'Error',
      refused: false,
      message: expect.stringContaining(text),
    });
    expect(seen).toHaveLength(requests);
  });

  it('a lost connection becomes a ModelError', async () => {
    answers = ['disconnect', 'disconnect', 'disconnect'];
    await expect(open().next([], signal)).rejects.toThrow('The API cannot be reached');
  }, 10_000);

  it('a cancelled run cancels the request', async () => {
    answers = ['hang'];
    const controller = new AbortController();
    const waiting = open().next([], controller.signal);
    setTimeout(() => controller.abort(), 50);
    await expect(waiting).rejects.toThrow('The request was cancelled');
    expect(seen).toHaveLength(1);
  });
});
