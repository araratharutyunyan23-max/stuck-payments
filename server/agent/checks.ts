// Three checks made by code between the verdict of the model and the person who reads it.

import type {
  CheckEvent,
  Lang,
  Localized,
  Ref,
  TicketDetails,
  TimelineEntry,
  ToolName,
  Verdict,
} from '../../shared/types.ts';
import type { GatewayPayment, Shop, ToolResult } from '../contract.ts';
import { changesData } from '../policy.ts';
import { isObject } from './finish.ts';

type Person = ReturnType<Shop['otherPeople']>[number];
type Ticket = Pick<TicketDetails, 'id' | 'lang' | 'customerName' | 'subject' | 'message'>;

/** What the tools returned in this run. A verdict can rely on nothing else. */
export class Readings {
  readonly answers = new Map<string, GatewayPayment | null>();
  readonly amounts = new Set<string>();
  readonly sameSymptom = new Set<string>();
  readonly #refs = new Set<Ref>();
  readonly #answerRefs = new Map<string, Set<Ref>>();

  constructor(known: TimelineEntry[]) {
    for (const { ref, title } of known) {
      this.#refs.add(ref);
      this.#addAmounts(title.en);
    }
  }

  add(tool: ToolName, input: Record<string, unknown>, result: ToolResult): void {
    const refs = [...result.facts.map((fact) => fact.ref), ...refsIn(result.data)];
    for (const ref of refs) this.#refs.add(ref);
    this.#addAmounts(JSON.stringify(result.data));

    if (result.gatewayPayment) {
      this.answers.set(result.gatewayPayment.id, result.gatewayPayment);
      this.#answerRefs.set(result.gatewayPayment.id, new Set(refs));
    } else if (result.gatewayPayment === null) {
      const paymentId = String(input.paymentId);
      this.answers.set(paymentId, this.answers.get(paymentId) ?? null);
    }
    if (tool === 'find_same_symptom') {
      for (const ref of refs) {
        const [kind, id] = ref.split(':');
        if (kind === 'payment' && id && id !== input.paymentId) this.sameSymptom.add(id);
      }
    }
  }

  has(ref: Ref): boolean {
    return this.#refs.has(ref);
  }

  isAnswerAbout(paymentId: string, ref: Ref): boolean {
    return this.#answerRefs.get(paymentId)?.has(ref) ?? false;
  }

  /** A payment or an invoice of the customer. Only find_same_symptom returns payments of somebody else. */
  isOwn(id: string): boolean {
    return (this.has(`payment:${id}`) && !this.sameSymptom.has(id)) || this.has(`invoice:${id}`);
  }

  #addAmounts(text: string): void {
    for (const amount of amountsIn(text)) this.amounts.add(amount);
  }
}

function refsIn(data: unknown): Ref[] {
  if (Array.isArray(data)) return data.flatMap(refsIn);
  if (!isObject(data)) return [];
  const own = typeof data.ref === 'string' ? [data.ref] : [];
  return [...own, ...Object.values(data).flatMap(refsIn)];
}

/** "$49", "49 USD" and "49,00 USD" are all "49.00 USD". */
function amountsIn(text: string): string[] {
  const written = text.replace(/\$\s?(\d+([.,]\d+)?)/g, '$1 USD').replace(/€\s?(\d+([.,]\d+)?)/g, '$1 EUR');
  const amounts = written.matchAll(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s?(USDT|USD|EUR)(?!\p{L})/gu);
  return [...amounts].map(
    ([, number = '', currency]) => `${Number(number.replace(',', '.')).toFixed(2)} ${currency}`,
  );
}

export function checkVerdict(verdict: Verdict, readings: Readings, shop: Shop, ticket: Ticket): CheckEvent[] {
  return [
    checkEvidence(verdict, readings),
    checkPolicy(verdict, readings, shop, ticket.id),
    checkReply(verdict, readings, ticket, shop.otherPeople(ticket.id)),
  ];
}

export function checkEvidence(verdict: Verdict, readings: Readings): CheckEvent {
  const problems: Localized[] = [];
  const unread = verdict.evidence.map((item) => item.ref).filter((ref) => !readings.has(ref));
  if (unread.length > 0) {
    problems.push({
      en: `The agent did not read these facts in this run: ${unread.join(', ')}.`,
      ru: `В этом запуске агент не читал эти факты: ${unread.join(', ')}.`,
    });
  }
  const { kind, paymentId } = verdict.fix;
  if (
    changesData(kind) &&
    !verdict.evidence.some((item) => readings.isAnswerAbout(paymentId ?? '', item.ref))
  ) {
    problems.push({
      en: `This fix changes data, so the evidence has to include DemoPay's answer about ${paymentId}.`,
      ru: `Это исправление меняет данные, поэтому среди фактов нужен ответ DemoPay о платеже ${paymentId}.`,
    });
  }
  return toEvent('evidence', problems, {
    en: 'Every cited fact was read in this run.',
    ru: 'Все указанные факты прочитаны в этом запуске.',
  });
}

export function checkPolicy(verdict: Verdict, readings: Readings, shop: Shop, ticketId: string): CheckEvent {
  const { cause, fix } = verdict;
  const changes = changesData(fix.kind);
  const paymentId = changes ? fix.paymentId : verdict.paymentId;
  const result = shop.checkFix(ticketId, { kind: fix.kind, paymentId }, cause, readings.answers);
  return toEvent(
    'policy',
    result.ok ? [] : [result.reason],
    changes
      ? {
          en: `The rules allow this fix: DemoPay's answer about ${paymentId} supports it.`,
          ru: `Правила разрешают это исправление: его подтверждает ответ DemoPay о платеже ${paymentId}.`,
        }
      : {
          en: 'No data will change, and nothing that DemoPay answered contradicts the cause.',
          ru: 'Данные не изменятся, и ответы DemoPay не противоречат причине.',
        },
  );
}

const REPLY_LENGTH = { min: 40, max: 1200 };
const INTERNAL_ID = /\b(?:log|callback|delivery):\w+|\b(?:cb|dl)_\w+/gi;
const RECORD_ID = /\b(?:p|inv)_\w+/g;

export function checkReply(
  verdict: Verdict,
  readings: Readings,
  ticket: Omit<Ticket, 'id'>,
  otherPeople: Person[],
): CheckEvent {
  const { reply, alsoAffected } = verdict;
  const problems: Localized[] = [];

  if (!isWrittenIn(reply, ticket.lang)) {
    problems.push({
      en: `The reply has to be in the customer's language: ${ticket.lang === 'ru' ? 'Russian' : 'English'}.`,
      ru: `Ответ должен быть на языке клиента: ${ticket.lang === 'ru' ? 'русском' : 'английском'}.`,
    });
  }
  if (reply.length < REPLY_LENGTH.min || reply.length > REPLY_LENGTH.max) {
    problems.push({
      en: `The reply has ${reply.length} characters, it has to have ${REPLY_LENGTH.min} to ${REPLY_LENGTH.max}.`,
      ru: `Длина ответа ${reply.length}, а должна быть от ${REPLY_LENGTH.min} до ${REPLY_LENGTH.max} символов.`,
    });
  }
  if (otherPeople.some((person) => mentions(reply, person, ticket.customerName))) {
    problems.push({
      en: 'The reply names another customer.',
      ru: 'В ответе упомянут другой клиент.',
    });
  }
  const internalIds = reply.match(INTERNAL_ID) ?? [];
  if (internalIds.length > 0) {
    problems.push({
      en: `The reply shows internal ids: ${internalIds.join(', ')}.`,
      ru: `В ответе есть внутренние номера: ${internalIds.join(', ')}.`,
    });
  }
  const written = `${ticket.subject}\n${ticket.message}`;
  const foreignIds = (reply.match(RECORD_ID) ?? []).filter(
    (id) => !readings.isOwn(id) && !hasWord(written, id),
  );
  if (foreignIds.length > 0) {
    problems.push({
      en: `The reply names payments or invoices that do not belong to the customer: ${foreignIds.join(', ')}.`,
      ru: `В ответе указаны платежи или счета, которые не принадлежат клиенту: ${foreignIds.join(', ')}.`,
    });
  }
  const unknownAmounts = amountsIn(reply).filter((amount) => !readings.amounts.has(amount));
  if (unknownAmounts.length > 0) {
    problems.push({
      en: `No tool returned these amounts in this run: ${unknownAmounts.join(', ')}.`,
      ru: `Этих сумм нет в данных этого запуска: ${unknownAmounts.join(', ')}.`,
    });
  }
  const invented = alsoAffected.filter((id) => !readings.sameSymptom.has(id));
  if (invented.length > 0) {
    problems.push({
      en: `The list of other affected payments has ids that find_same_symptom did not return: ${invented.join(', ')}.`,
      ru: `В списке других затронутых платежей есть номера, которых нет в ответе find_same_symptom: ${invented.join(', ')}.`,
    });
  }
  return toEvent('reply', problems, {
    en: 'The reply is in the language of the customer. It names no other customers, no internal ids and only amounts that the agent has read.',
    ru: 'Ответ написан на языке клиента. В нём нет других клиентов и внутренних номеров, а все суммы агент прочитал в данных.',
  });
}

function toEvent(check: CheckEvent['check'], problems: Localized[], fine: Localized): CheckEvent {
  if (problems.length === 0) return { type: 'check', check, ok: true, detail: fine };
  const join = (lang: Lang) => problems.map((problem) => problem[lang]).join(' ');
  return { type: 'check', check, ok: false, detail: { en: join('en'), ru: join('ru') } };
}

/** Product names stay in Latin letters in a Russian text, so the share is counted, not a single letter. */
function isWrittenIn(text: string, lang: Lang): boolean {
  const cyrillic = text.match(/\p{Script=Cyrillic}/gu)?.length ?? 0;
  const latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0;
  const share = cyrillic / (cyrillic + latin);
  return lang === 'ru' ? share > 0.6 : share < 0.1;
}

/**
 * Looks for the email and the family name. A first name alone is not enough: the customer may have the same one.
 * Case matters, because some family names are ordinary words. Russian names are found in every grammatical case.
 */
function mentions(text: string, person: Person, customerName: string): boolean {
  if (text.toLowerCase().includes(person.email.toLowerCase())) return true;
  const familyName = stemOfFamilyName(person.name);
  if (familyName.length < 2 || familyName === stemOfFamilyName(customerName)) return false;
  return hasWord(text, familyName, isCyrillic(familyName) ? '\\p{L}{0,3}' : '');
}

function stemOfFamilyName(fullName: string): string {
  const familyName = fullName.split(/\s+/).at(-1) ?? '';
  return isCyrillic(familyName) ? familyName.replace(/[аяйы]+$/, '') : familyName;
}

const isCyrillic = (text: string) => /\p{Script=Cyrillic}/u.test(text);

function hasWord(text: string, word: string, ending = ''): boolean {
  const literal = word.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}_])${literal}${ending}(?![\\p{L}\\p{N}_])`, 'u').test(text);
}
