// A locally installed Claude Code as the model: for development, recordings and evals, never on a deployed server.
// It has no conversation. One turn is one process that reads everything so far and answers with a list of calls.

import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  type Model,
  type ModelCall,
  ModelError,
  type ModelSession,
  type ModelTask,
  type ModelTurn,
  type Tokens,
} from '../../contract.ts';
import { isObject } from '../finish.ts';
import { NO_CALL_REMINDER } from '../prompt.ts';
import { type Effort, tokensOf } from './anthropic.ts';

export interface ClaudeCliModelOptions {
  model: string;
  effort?: Effort;
  command?: string; // for tests
}

export function createClaudeCliModel({ model, effort, command = 'claude' }: ClaudeCliModelOptions): Model {
  return {
    source: 'live',
    name: model,
    recordedAt: null,
    open(task) {
      const args = [
        '-p',
        '--strict-mcp-config',
        '--no-session-persistence',
        `--model=${model}`,
        '--output-format=json',
        `--json-schema=${JSON.stringify(answerSchema(task.tools))}`,
        `--system-prompt=${task.system}\n${describeTools(task.tools)}`,
        '--tools=',
        '--setting-sources=',
      ];
      if (effort) args.push(`--effort=${effort}`);
      return converse(task, (text, signal) => run(command, args, text, signal));
    },
  };
}

function converse(
  task: ModelTask,
  ask: (text: string, signal: AbortSignal) => Promise<string>,
): ModelSession {
  const transcript = [task.message];
  let lastCalls: ModelCall[] = [];
  let calls = 0;

  return {
    async next(results, signal): Promise<ModelTurn> {
      if (transcript.length > 1) transcript.push(describeResults(lastCalls, results));

      const startedAt = performance.now();
      const answer = readAnswer(await ask(`${transcript.join('\n\n')}\n\nWhat are your next calls?`, signal));
      lastCalls = answer.calls.map((call) => ({ id: `call_${++calls}`, ...call }));
      transcript.push(`<your_calls>\n${lastCalls.map(describeCall).join('\n')}\n</your_calls>`);
      return { calls: lastCalls, ms: Math.round(performance.now() - startedAt), tokens: answer.tokens };
    },
  };
}

function describeCall({ id, tool, input }: ModelCall): string {
  return JSON.stringify({ id, tool, input });
}

function describeResults(calls: ModelCall[], results: Parameters<ModelSession['next']>[0]): string {
  if (results.length === 0) return NO_CALL_REMINDER;
  const lines = results.map(({ id, ok, content }) => {
    const tool = calls.find((call) => call.id === id)?.tool;
    return `${id} ${tool} ${ok ? 'ok' : 'error'}: ${content}`;
  });
  return `<results>\n${lines.join('\n')}\n</results>`;
}

function describeTools(tools: ModelTask['tools']): string {
  const lines = tools.map(({ name, description, inputSchema }) => {
    return `## ${name}\n${description}\nInput: ${JSON.stringify(inputSchema)}`;
  });
  return `# Tools\n\nYour answer is always a list of calls. The program runs them and shows you the results in the next turn.\n\n${lines.join('\n\n')}\n`;
}

function answerSchema(tools: ModelTask['tools']): object {
  const call = ({ name, inputSchema }: ModelTask['tools'][number]) => ({
    type: 'object',
    properties: { tool: { type: 'string', enum: [name] }, input: inputSchema },
    required: ['tool', 'input'],
    additionalProperties: false,
  });
  return {
    type: 'object',
    properties: { calls: { type: 'array', items: { anyOf: tools.map(call) } } },
    required: ['calls'],
    additionalProperties: false,
  };
}

function readAnswer(stdout: string): { calls: Omit<ModelCall, 'id'>[]; tokens: Tokens } {
  const answer = parseJson(stdout);
  if (!isObject(answer)) throw new ModelError(`Claude Code did not answer with JSON: ${excerpt(stdout)}`);
  if (answer.stop_reason === 'refusal') throw new ModelError('The model declined', true);

  const calls = isObject(answer.structured_output) ? answer.structured_output.calls : undefined;
  if (answer.is_error === true || !Array.isArray(calls)) {
    throw new ModelError(`Claude Code failed: ${excerpt(String(answer.result ?? answer.subtype))}`);
  }
  return {
    calls: calls.filter(isObject).map(({ tool, input }) => ({
      tool: String(tool) as ModelCall['tool'], // the loop answers unknown names
      input: isObject(input) ? input : {},
    })),
    tokens: tokensOf(isObject(answer.usage) ? answer.usage : {}), // the same fields as in the API
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const excerpt = (text: string) => text.trim().slice(0, 300);

/** The folder is empty and new, so that Claude Code finds no project and no instructions around it. */
async function run(command: string, args: string[], input: string, signal: AbortSignal): Promise<string> {
  const cwd = await mkdtemp(join(tmpdir(), 'stuck-payments-cli-'));
  try {
    return await collectOutput(command, args, input, cwd, signal);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

function collectOutput(
  command: string,
  args: string[],
  input: string,
  cwd: string,
  signal: AbortSignal,
): Promise<string> {
  // Without these two variables Claude Code does not think that it runs inside another Claude Code.
  const { CLAUDECODE, CLAUDE_CODE_ENTRYPOINT, ...env } = process.env;
  const child = spawn(command, args, { cwd, env, signal, stdio: ['pipe', 'pipe', 'pipe'] });

  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (error) => reject(new ModelError(`Claude Code did not start: ${error.message}`)));
    child.on('close', (code) => {
      // A failed run still prints JSON with the reason, readAnswer explains it better than the exit code.
      if (stdout.trim() !== '') resolve(stdout);
      else reject(new ModelError(`Claude Code ended with code ${code}: ${excerpt(stderr)}`));
    });
    // The process may end before it has read everything. 'close' tells why, EPIPE does not.
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}
