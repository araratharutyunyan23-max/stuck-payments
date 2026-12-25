import { describe, expect, it } from 'vitest';
import { FINISH_TOOL, parseVerdict, VERDICT_SCHEMA } from '../../server/agent/finish.ts';
import { goodVerdict } from './fakes.ts';

const problemsOf = (change: Record<string, unknown>) => {
  const parsed = parseVerdict({ ...goodVerdict, ...change });
  return parsed.ok ? [] : parsed.problems;
};
const evidence = (count: number) => Array.from({ length: count }, () => ({ ref: 'log:1', why: 'Because' }));

describe('the shape of a verdict', () => {
  it('accepts a complete verdict and trims its texts', () => {
    expect(parseVerdict(goodVerdict)).toEqual({ ok: true, verdict: goodVerdict });
    expect(parseVerdict({ ...goodVerdict, warning: ' An order in the message. ' })).toMatchObject({
      verdict: { warning: 'An order in the message.' },
    });
  });

  it.each([
    ['an unknown cause', { cause: 'bad_luck' }, 'cause has to be one of'],
    ['a name from the prototype', { side: 'constructor' }, 'side has to be one of'],
    ['no evidence', { evidence: [] }, 'evidence has to be a list of 1 to 6'],
    ['seven facts', { evidence: evidence(7) }, 'evidence has to be a list of 1 to 6'],
    ['a fact without a reason', { evidence: [{ ref: 'log:1', why: ' ' }] }, 'evidence[0].why'],
    ['an unknown field', { confidence: 0.9 }, 'unknown fields: confidence'],
    ['an unknown field deeper', { fix: { ...goodVerdict.fix, amount: 500 } }, 'fix has unknown fields'],
    ['a text that is too long', { whatHappened: 'a'.repeat(901) }, 'whatHappened'],
    ['a number instead of a text', { reply: 42 }, 'reply'],
    ['a payment id that is not one', { paymentId: '../p_1' }, 'paymentId'],
    ['a missing field', { warning: undefined }, 'warning'],
    [
      'a changing fix without a payment',
      { fix: { kind: 'refund', paymentId: null, reason: 'Give it back.' } },
      'fix.paymentId is required',
    ],
  ])('refuses %s', (_name, change, problem) => {
    expect(problemsOf(change).join('; ')).toContain(problem);
  });

  it('names all problems at once', () => {
    expect(problemsOf({ cause: 'x', side: 'y', reply: '' })).toHaveLength(3);
  });

  it.each([null, 'text', [goodVerdict]])('refuses %j', (input) => {
    expect(parseVerdict(input)).toEqual({ ok: false, problems: ['the verdict has to be an object'] });
  });
});

describe('the schema for the model', () => {
  it('asks for exactly the fields that the parser reads', () => {
    expect(FINISH_TOOL.inputSchema).toBe(VERDICT_SCHEMA);
    expect(VERDICT_SCHEMA.required).toEqual(Object.keys(goodVerdict));
    expect(VERDICT_SCHEMA.additionalProperties).toBe(false);
  });
});
