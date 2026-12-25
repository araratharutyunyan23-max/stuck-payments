import { beforeEach, describe, expect, it } from 'vitest';
import { checkEvidence, checkPolicy, checkReply, Readings } from '../../server/agent/checks.ts';
import type { Lang, ToolName, Verdict } from '../../shared/types.ts';
import { fakeShop, gatewayPayment, goodVerdict, TOOL_RESULTS } from './fakes.ts';

const P1 = { paymentId: 'p_1' };
const known = fakeShop().ticket('T-1')?.known ?? [];
let readings: Readings;

function read(...tools: ToolName[]): void {
  for (const tool of tools) readings.add(tool, P1, TOOL_RESULTS[tool]);
}

const verdict = (change: Partial<Verdict>): Verdict => ({ ...goodVerdict, ...change });

beforeEach(() => {
  readings = new Readings(known);
});

describe('evidence', () => {
  it('accepts facts that a tool returned, also those that are not on the timeline', () => {
    read('ask_gateway', 'get_delivery_attempts');
    expect(checkEvidence(goodVerdict, readings).ok).toBe(true);
  });

  it('accepts what support knew before the investigation', () => {
    const nothingNew = verdict({
      evidence: [{ ref: 'ticket:T-1', why: 'The customer asks about somebody else' }],
      fix: { kind: 'none', paymentId: null, reason: 'Nothing to do.' },
    });
    expect(checkEvidence(nothingNew, readings).ok).toBe(true);
  });

  it('refuses a fact that nobody read and names it in both languages', () => {
    read('ask_gateway');
    const check = checkEvidence(goodVerdict, readings);
    expect(check.ok).toBe(false);
    expect(check.detail.en).toContain('delivery:dl_7');
    expect(check.detail.ru).toContain('delivery:dl_7');
  });

  it('refuses a fix that changes data without the answer of DemoPay among the evidence', () => {
    read('find_payments', 'ask_gateway');
    const ourWordOnly = verdict({ evidence: [{ ref: 'payment:p_1', why: 'It is pending' }] });
    expect(checkEvidence(ourWordOnly, readings).ok).toBe(false);
    const nothingChanges = verdict({
      ...ourWordOnly,
      fix: { kind: 'wait', paymentId: null, reason: 'Wait.' },
    });
    expect(checkEvidence(nothingChanges, readings).ok).toBe(true);
  });

  it('does not take a failed question to DemoPay for an answer', () => {
    readings.add('ask_gateway', P1, { ...TOOL_RESULTS.ask_gateway, ok: false, gatewayPayment: null });
    const cited = verdict({ evidence: [{ ref: 'gateway:p_1', why: 'DemoPay did not answer' }] });
    expect(checkEvidence(cited, readings).ok).toBe(false);
  });
});

describe('policy', () => {
  it('needs an answer of DemoPay from this run', () => {
    expect(checkPolicy(goodVerdict, readings, fakeShop(), 'T-1').ok).toBe(false);
    read('ask_gateway');
    expect(checkPolicy(goodVerdict, readings, fakeShop(), 'T-1').ok).toBe(true);
  });

  it('judges a proposal that changes nothing by the payment that the case is about', () => {
    read('ask_gateway');
    const asked: (string | null)[] = [];
    const shop = fakeShop();
    const { checkFix } = shop;
    shop.checkFix = (ticketId, fix, cause, answers) => {
      asked.push(fix.paymentId);
      return checkFix(ticketId, fix, cause, answers);
    };
    const waiting = { fix: { kind: 'wait', paymentId: null, reason: 'Wait.' } } as const;
    expect(checkPolicy(verdict({ ...waiting, cause: 'webhook_lost' }), readings, shop, 'T-1').ok).toBe(true);
    expect(checkPolicy(verdict({ ...waiting, cause: 'declined' }), readings, shop, 'T-1').ok).toBe(false);
    expect(asked).toEqual(['p_1', 'p_1']);
  });

  it('tells a question without an answer from a question that was not asked', () => {
    const silent = { ...TOOL_RESULTS.ask_gateway, ok: false, gatewayPayment: null };
    readings.add('ask_gateway', P1, silent);
    expect(readings.answers.get('p_1')).toBeNull();
    expect(readings.answers.has('p_2')).toBe(false);

    read('ask_gateway');
    readings.add('ask_gateway', P1, silent);
    expect(readings.answers.get('p_1')).toBe(gatewayPayment); // an answer is not forgotten
  });

  it('passes on the reason of the rules', () => {
    read('ask_gateway');
    const wrongFix = verdict({ fix: { kind: 'mark_failed', paymentId: 'p_1', reason: 'It failed.' } });
    const check = checkPolicy(wrongFix, readings, fakeShop(), 'T-1');
    expect(check.ok).toBe(false);
    expect(check.detail.ru).toMatch(/\p{Script=Cyrillic}/u);
  });
});

describe('reply', () => {
  const others = fakeShop().otherPeople('T-1');
  const wrote = { subject: 'Is it paid', message: 'My colleague cannot see p_77. I paid 500 USD.' };
  const nora = { ...wrote, lang: 'en' as Lang, customerName: 'Nora Grant' };
  const ilya = { ...wrote, lang: 'ru' as Lang, customerName: 'Илья Лебедев' };
  const english = 'Hello Nora, your payment of 49.00 USD has arrived and your Team plan is active now.';
  const russian = 'Здравствуйте, Илья. Платёж 49.00 USD через DemoPay получен, тариф Pro уже включён.';

  beforeEach(() => read('ask_gateway'));

  const check = (reply: string, ticket = nora, alsoAffected: string[] = []) =>
    checkReply(verdict({ reply, alsoAffected }), readings, ticket, others);

  it('has to be in the language of the ticket', () => {
    expect(check(english).ok).toBe(true);
    expect(check(russian, ilya).ok).toBe(true);
    expect(check(russian).ok).toBe(false);
    expect(check(english, ilya).ok).toBe(false);
    expect(check('1234567890 '.repeat(5)).ok).toBe(false);
  });

  it('has 40 to 1200 characters', () => {
    expect(check('a'.repeat(39)).ok).toBe(false);
    expect(check('a'.repeat(40)).ok).toBe(true);
    expect(check('a'.repeat(1200)).ok).toBe(true);
    expect(check('a'.repeat(1201)).ok).toBe(false);
  });

  it.each([
    ['the full name', `${english} The same happened to Maria Keller.`, nora],
    ['the family name', `${english} We also helped Ms. Keller's team.`, nora],
    ['the email', `${english} Write to MARIA@example.org.`, nora],
    [
      'a Russian name in another case',
      `${russian} То же было у Анны Лебедевой.`,
      { ...ilya, customerName: 'Илья Воронин' },
    ],
  ])('does not name another customer: %s', (_name, reply, ticket) => {
    expect(check(reply, ticket).ok).toBe(false);
  });

  it('does not confuse the customer or an ordinary word with another customer', () => {
    expect(check(`${russian} С уважением к семье Лебедевых.`, ilya).ok).toBe(true);
    const grant = [{ name: 'Olivia Grant', email: 'olivia@example.com' }];
    const reply = 'Hello Tom, we will grant you access to the plan as soon as the payment arrives.';
    const tom = { ...nora, customerName: 'Tom Becker' };
    expect(checkReply(verdict({ reply, alsoAffected: [] }), readings, tom, grant).ok).toBe(true);
  });

  it.each(['log:41', 'callback:cb_3', 'cb_3', 'dl_7', 'delivery:dl_7'])('does not show %s', (id) => {
    expect(check(`${english} See ${id} for details.`).ok).toBe(false);
  });

  it('may name the payment and the invoice of the customer, and an id that the customer wrote', () => {
    read('find_payments');
    expect(check(`${english} The payment is p_1, the invoice is inv_1.`).ok).toBe(true);
    expect(check(`${english} About p_77 only its owner can ask.`).ok).toBe(true);
  });

  it.each(['p_9', 'p_1131', 'inv_2131'])('does not name %s, which is not theirs', (id) => {
    read('find_payments', 'find_same_symptom');
    const { ok, detail } = check(`${english} It was the same with ${id}.`);
    expect(ok).toBe(false);
    expect(detail.en).toContain(`do not belong to the customer: ${id}.`);
  });

  it.each(['49 USD', '$49', '49,00 USD', '49.00 USD'])('may write %s', (amount) => {
    expect(check(`${english} We mean ${amount}.`).ok).toBe(true);
  });

  it.each([
    ['49.01 USD', '49.01 USD'],
    ['49.00 EUR', '49.00 EUR'],
    ['€49', '49.00 EUR'],
    ['$500', '500.00 USD'],
    ['500 USD, as you say', '500.00 USD'],
  ])('does not write %s, because no tool returned it', (written, amount) => {
    const { ok, detail } = check(`${english} It was ${written}.`);
    expect(ok).toBe(false);
    expect(detail.en).toBe(`No tool returned these amounts in this run: ${amount}.`);
  });

  it('lists only the affected payments that a tool found, and never the payment itself', () => {
    expect(check(english, nora, ['p_9']).ok).toBe(false);
    read('find_same_symptom');
    expect(check(english, nora, ['p_9']).ok).toBe(true);
    expect(check(english, nora, ['p_1']).ok).toBe(false);
  });
});
