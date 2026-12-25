// The Messages API through the official SDK. The loop is ours, so this file only translates one turn.

import { performance } from 'node:perf_hooks';
import Anthropic from '@anthropic-ai/sdk';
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

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof EFFORTS)[number];

export interface AnthropicModelOptions {
  model: string;
  effort?: Effort;
  apiKey?: string; // ANTHROPIC_API_KEY by default
  baseURL?: string; // for tests
}

// Thinking counts as output, so there has to be room for it next to the verdict.
const MAX_TOKENS = 16_000;
const REQUEST_TIMEOUT_MS = 60_000;

export function createAnthropicModel({
  model,
  effort = 'medium',
  ...connection
}: AnthropicModelOptions): Model {
  const client = new Anthropic({ ...connection, timeout: REQUEST_TIMEOUT_MS });
  return {
    source: 'live',
    name: model,
    recordedAt: null,
    open: (task) => new AnthropicSession(client, model, effort, task),
  };
}

class AnthropicSession implements ModelSession {
  readonly #client: Anthropic;
  readonly #request: Omit<Anthropic.MessageCreateParamsNonStreaming, 'messages'>;
  // Only grows. Thinking blocks are signed together with everything before them, an edited history is refused.
  readonly #messages: Anthropic.MessageParam[];

  constructor(client: Anthropic, model: string, effort: Effort, task: ModelTask) {
    this.#client = client;
    this.#request = {
      model,
      max_tokens: MAX_TOKENS,
      thinking: { type: 'adaptive' },
      output_config: { effort },
      cache_control: { type: 'ephemeral' },
      system: task.system,
      tools: task.tools.map(({ name, description, inputSchema }) => ({
        name,
        description,
        input_schema: inputSchema as Anthropic.Tool.InputSchema,
      })),
    };
    this.#messages = [{ role: 'user', content: task.message }];
  }

  async next(results: Parameters<ModelSession['next']>[0], signal: AbortSignal): Promise<ModelTurn> {
    if (this.#messages.length > 1) this.#messages.push({ role: 'user', content: toContent(results) });

    const startedAt = performance.now();
    const message = await this.#send(signal);
    this.#messages.push({ role: 'assistant', content: message.content });
    const ms = Math.round(performance.now() - startedAt);
    return { calls: callsIn(message), ms, tokens: tokensOf(message.usage) };
  }

  async #send(signal: AbortSignal): Promise<Anthropic.Message> {
    try {
      return await this.#client.messages.create({ ...this.#request, messages: this.#messages }, { signal });
    } catch (error) {
      throw toModelError(error);
    }
  }
}

function toContent(results: Parameters<ModelSession['next']>[0]): Anthropic.MessageParam['content'] {
  if (results.length === 0) return NO_CALL_REMINDER;
  return results.map(({ id, ok, content }) => ({
    type: 'tool_result',
    tool_use_id: id,
    is_error: !ok,
    content,
  }));
}

export function tokensOf(usage: Partial<Anthropic.Usage>): Tokens {
  return {
    input: usage.input_tokens ?? 0,
    cacheWrite: usage.cache_creation_input_tokens ?? 0,
    cacheRead: usage.cache_read_input_tokens ?? 0,
    output: usage.output_tokens ?? 0,
  };
}

/** Calls of a turn that stopped for any other reason can be cut in the middle, so they are never returned. */
function callsIn(message: Anthropic.Message): ModelCall[] {
  switch (message.stop_reason) {
    case 'tool_use':
      return message.content
        .filter((block) => block.type === 'tool_use')
        .map(({ id, name, input }) => ({
          id,
          tool: name as ModelCall['tool'], // the loop answers unknown names
          input: isObject(input) ? input : {},
        }));
    case 'end_turn':
      return [];
    case 'refusal':
      throw new ModelError(`The model declined: ${message.stop_details?.category ?? 'no category'}`, true);
    default:
      throw new ModelError(`The answer of the model is not complete: ${message.stop_reason}`);
  }
}

/** The SDK has already repeated the request where that can help. */
function toModelError(error: unknown): ModelError {
  if (error instanceof Anthropic.APIUserAbortError) return new ModelError('The request was cancelled');
  if (error instanceof Anthropic.APIConnectionTimeoutError)
    return new ModelError('The API did not answer in time');
  if (error instanceof Anthropic.APIConnectionError) return new ModelError('The API cannot be reached');
  if (error instanceof Anthropic.OverloadedError) return new ModelError('The API is overloaded');
  if (error instanceof Anthropic.RateLimitError) return new ModelError('The API limit is used up');
  if (error instanceof Anthropic.APIError) {
    return new ModelError(
      `The API refused the request: ${error.status} ${error.apiMessage ?? error.type ?? ''}`,
    );
  }
  throw error;
}
