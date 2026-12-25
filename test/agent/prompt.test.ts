import { describe, expect, it } from 'vitest';
import { CAUSES, FIXES, SIDES } from '../../server/agent/finish.ts';
import { SYSTEM_PROMPT, ticketMessage } from '../../server/agent/prompt.ts';
import { fakeShop } from './fakes.ts';

describe('the system prompt', () => {
  it('explains every word of a verdict', () => {
    for (const name of [...Object.keys(CAUSES), ...Object.keys(SIDES), ...Object.keys(FIXES)]) {
      expect(SYSTEM_PROMPT).toContain(`- ${name}: `);
    }
  });

  it('knows nothing about the demo cases', () => {
    expect(SYSTEM_PROMPT).not.toMatch(/T-1\d\d|p_\d{3}|cb_\d|dl_\d|Keller|23 December/);
  });
});

describe('the ticket', () => {
  const ticket = fakeShop({ lang: 'ru' }).ticket('T-1');

  it('names the present time, both languages and the facts that are already known', () => {
    const message = ticket ? ticketMessage(ticket, 'en', new Date('2026-12-23T15:10:00.5Z')) : '';
    expect(message).toContain('It is 2026-12-23T15:10:00Z now.');
    expect(message).toContain('Language of the ticket, for reply: Russian');
    expect(message).toContain('Interface language, for everything else: English');
    expect(message).toContain('"ref":"ticket:T-1"');
  });
});
