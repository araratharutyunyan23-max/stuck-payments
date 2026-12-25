import { describe, expect, it } from 'vitest';
import { readConfig } from '../../server/config.ts';

describe('the environment', () => {
  it('may be empty', () => {
    expect(readConfig({})).toEqual({
      host: '127.0.0.1',
      port: 22140,
      production: false,
      trustProxy: false,
      agentSource: 'recorded',
      agentModel: 'claude-opus-5-6',
      agentEffort: 'medium',
      liveRunsPerDay: 50,
      repoUrl: null,
    });
  });

  it('switches on a paid model only on request, not because a key is there', () => {
    const key = { ANTHROPIC_API_KEY: 'test-key' };
    expect(readConfig(key).agentSource).toBe('recorded');
    expect(readConfig({ ...key, AGENT_SOURCE: 'anthropic' }).agentSource).toBe('anthropic');
    expect(() => readConfig({ AGENT_SOURCE: 'anthropic' })).toThrow('ANTHROPIC_API_KEY');
  });

  it('never lets a deployed server use Claude Code', () => {
    expect(readConfig({ AGENT_SOURCE: 'claude-cli' }).agentSource).toBe('claude-cli');
    expect(() => readConfig({ AGENT_SOURCE: 'claude-cli', NODE_ENV: 'production' })).toThrow('development');
  });

  it('takes a number of proxies or their addresses, but not everybody', () => {
    expect(readConfig({ TRUST_PROXY: '1' }).trustProxy).toBe(1);
    expect(readConfig({ TRUST_PROXY: 'loopback' }).trustProxy).toBe('loopback');
    expect(() => readConfig({ TRUST_PROXY: 'true' })).toThrow('TRUST_PROXY');
  });

  it.each([
    { PORT: 'http' },
    { PORT: '70000' },
    { LIVE_RUNS_PER_DAY: '-1' },
    { AGENT_EFFORT: 'huge' },
    { AGENT_SOURCE: 'gpt' },
    { REPO_URL: 'javascript:alert(1)' },
  ])('stops the start when it is wrong: %j', (env) => {
    expect(() => readConfig(env)).toThrow(Object.keys(env)[0]);
  });
});
