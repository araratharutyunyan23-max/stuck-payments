// Every setting comes from the environment and is optional. A wrong value stops the start, it is never guessed.

import { EFFORTS, type Effort } from './agent/models/anthropic.ts';

export type AgentSource = 'recorded' | 'anthropic' | 'claude-cli';

export interface Config {
  host: string;
  port: number;
  production: boolean;
  /** For Express: how many proxies stand in front, or their addresses. Without a proxy it has to stay false. */
  trustProxy: false | number | string;
  agentSource: AgentSource;
  agentModel: string;
  agentEffort: Effort;
  liveRunsPerDay: number;
  repoUrl: string | null;
}

type Env = Record<string, string | undefined>;

export function readConfig(env: Env): Config {
  const production = env.NODE_ENV === 'production';
  return {
    host: env.HOST || '127.0.0.1',
    port: wholeNumber(env, 'PORT', 22140, 65_535),
    production,
    trustProxy: readTrustProxy(env.TRUST_PROXY),
    agentSource: readAgentSource(env, production),
    agentModel: env.AGENT_MODEL || 'claude-opus-5-6',
    agentEffort: oneOf(env, 'AGENT_EFFORT', EFFORTS, 'medium'),
    liveRunsPerDay: wholeNumber(env, 'LIVE_RUNS_PER_DAY', 50),
    repoUrl: readRepoUrl(env.REPO_URL),
  };
}

/** Recordings are the default even with an API key around: a paid model is never switched on by accident. */
function readAgentSource(env: Env, production: boolean): AgentSource {
  const source = oneOf(env, 'AGENT_SOURCE', ['recorded', 'anthropic', 'claude-cli'], 'recorded');
  if (source === 'anthropic' && !env.ANTHROPIC_API_KEY) {
    throw new Error('AGENT_SOURCE=anthropic needs ANTHROPIC_API_KEY');
  }
  if (source === 'claude-cli' && production) {
    throw new Error('AGENT_SOURCE=claude-cli is for development, it does not work with NODE_ENV=production');
  }
  return source;
}

function readTrustProxy(value: string | undefined): Config['trustProxy'] {
  if (!value) return false;
  if (/^\d+$/.test(value)) return Number(value);
  // "true" would let every visitor choose their own IP address in X-Forwarded-For.
  if (value === 'true') throw new Error('TRUST_PROXY has to be a number of proxies or a list of addresses');
  return value;
}

function readRepoUrl(value: string | undefined): string | null {
  if (!value) return null;
  if (!URL.canParse(value) || new URL(value).protocol !== 'https:') {
    throw new Error('REPO_URL has to be an https address');
  }
  return value;
}

function wholeNumber(env: Env, name: string, fallback: number, max = Number.MAX_SAFE_INTEGER): number {
  const value = env[name];
  if (!value) return fallback;
  if (!/^\d+$/.test(value) || Number(value) > max) throw new Error(`${name} has to be a whole number`);
  return Number(value);
}

function oneOf<T extends string>(env: Env, name: string, allowed: readonly T[], fallback: T): T {
  const value = env[name];
  if (!value) return fallback;
  const found = allowed.find((item) => item === value);
  if (!found) throw new Error(`${name} has to be one of: ${allowed.join(', ')}`);
  return found;
}
