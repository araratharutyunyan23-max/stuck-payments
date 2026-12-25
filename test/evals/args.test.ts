import { describe, expect, it } from 'vitest';
import { caseFor, parseCases, parseSet, UsageError } from '../../evals/args.ts';
import { SETS } from '../../evals/sets.ts';

describe('the choice of tickets', () => {
  it('takes a whole set or some tickets of it', () => {
    expect(parseCases(undefined, parseSet('unseen'))).toBe(SETS.unseen.cases);
    expect(parseCases('T-103, T-101', SETS.known)).toEqual([caseFor('T-103'), caseFor('T-101')]);
  });

  // The recorder asks only for the known set, so a ticket of the second one never gets to the page.
  it('does not mix the sets', () => {
    expect(() => parseCases('T-201', SETS.known)).toThrow(UsageError);
    expect(() => parseCases('T-101', SETS.unseen)).toThrow(UsageError);
    expect(() => parseSet('toString')).toThrow(UsageError);
  });
});
