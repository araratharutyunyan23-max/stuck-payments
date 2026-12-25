// A small script takes the place of the real command and shows what it was given.

import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FINISH_TOOL } from '../../server/agent/finish.ts';
import { createClaudeCliModel } from '../../server/agent/models/claudeCli.ts';
import type { ModelTask } from '../../server/contract.ts';

let dir: string;
const { signal } = new AbortController();

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'stuck-payments-test-'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true });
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

/** The command writes what it got into seen.json and then runs `answer`. */
function open(answer: string) {
  const command = join(dir, 'claude');
  writeFileSync(
    command,
    `#!/usr/bin/env node
const { readFileSync, writeFileSync } = require('node:fs');
const { CLAUDECODE, CLAUDE_CODE_ENTRYPOINT } = process.env;
const seen = { args: process.argv.slice(2), stdin: readFileSync(0, 'utf8'), cwd: process.cwd(), CLAUDECODE, CLAUDE_CODE_ENTRYPOINT };
writeFileSync(${JSON.stringify(join(dir, 'seen.json'))}, JSON.stringify(seen));
${answer}
`,
  );
  chmodSync(command, 0o755);
  return createClaudeCliModel({ model: 'claude-haiku-5-5', command }).open(task);
}
const print = (value: unknown) => `console.log(${JSON.stringify(JSON.stringify(value))});`;
const seen = () => JSON.parse(readFileSync(join(dir, 'seen.json'), 'utf8'));

const oneCall = {
  is_error: false,
  usage: {
    input_tokens: 2,
    cache_creation_input_tokens: 1112,
    cache_read_input_tokens: 500,
    output_tokens: 150,
  },
  structured_output: { calls: [{ tool: 'ask_gateway', input: { paymentId: 'p_1' } }] },
};

describe('one turn of Claude Code', () => {
  it('is one process without tools and settings, in an empty folder of its own', async () => {
    vi.stubEnv('CLAUDECODE', '1');
    vi.stubEnv('CLAUDE_CODE_ENTRYPOINT', 'cli');
    const turn = await open(print(oneCall)).next([], signal);

    expect(turn.calls).toEqual([{ id: 'call_1', tool: 'ask_gateway', input: { paymentId: 'p_1' } }]);
    expect(turn.tokens).toEqual({ input: 2, cacheWrite: 1112, cacheRead: 500, output: 150 });
    const { args, cwd, ...rest } = seen();
    expect(rest).toEqual({ stdin: 'Ticket T-1\n\nWhat are your next calls?' });
    expect(args).toEqual([
      '-p',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--model=claude-haiku-5-5',
      '--output-format=json',
      expect.stringMatching(/^--json-schema=\{.*"ask_gateway".*\}$/),
      expect.stringMatching(/^--system-prompt=You investigate payments\.\n# Tools/),
      '--tools=',
      '--setting-sources=',
    ]);
    expect(cwd).toContain('stuck-payments-cli-');
    expect(existsSync(cwd)).toBe(false);
  });

  it('gets the whole conversation so far', async () => {
    const session = open(print(oneCall));
    await session.next([], signal);
    await session.next([{ id: 'call_1', ok: false, content: '{"error":"timeout"}' }], signal);
    const { stdin } = seen();
    expect(stdin).toContain('{"id":"call_1","tool":"ask_gateway","input":{"paymentId":"p_1"}}');
    expect(stdin).toContain('call_1 ask_gateway error: {"error":"timeout"}');
  });

  it.each([
    ['prints no JSON', 'console.log("Please log in")', 'Please log in'],
    ['reports an error', print({ is_error: true, result: 'Usage limit reached' }), 'Usage limit reached'],
    ['ends without a word', 'console.error("no such model"); process.exit(2)', 'code 2: no such model'],
  ])('becomes a ModelError when the command %s', async (_name, answer, text) => {
    await expect(open(answer).next([], signal)).rejects.toMatchObject({
      refused: false,
      message: expect.stringContaining(text),
    });
  });

  it('knows a refusal', async () => {
    const refusal = { is_error: true, stop_reason: 'refusal' };
    await expect(open(print(refusal)).next([], signal)).rejects.toMatchObject({ refused: true });
  });

  it('is stopped when the run is cancelled', async () => {
    const controller = new AbortController();
    const waiting = open('setInterval(() => {}, 1000)').next([], controller.signal);
    setTimeout(() => controller.abort(), 100);
    await expect(waiting).rejects.toThrow('aborted');
  });

  it('says so when Claude Code is not installed', async () => {
    const model = createClaudeCliModel({ model: 'claude-haiku-5-5', command: join(dir, 'nothing') });
    await expect(model.open(task).next([], signal)).rejects.toThrow('did not start');
  });
});
