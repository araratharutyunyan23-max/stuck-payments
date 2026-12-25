import type { Lang, ToolName } from '../../../shared/types.ts';

const LOCALE: Record<Lang, string> = { en: 'en-GB', ru: 'ru-RU' };
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The clock part of an ISO time, in UTC: "13:03:58". */
export function formatTime(iso: string): string {
  return new Date(iso).toISOString().slice(11, 19);
}

/** "13:03" */
export function shortTime(iso: string): string {
  return formatTime(iso).slice(0, 5);
}

export function formatDay(iso: string, lang: Lang): string {
  return new Intl.DateTimeFormat(LOCALE[lang], { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(iso),
  );
}

export function formatDate(iso: string, lang: Lang): string {
  const date = new Date(iso);
  return `${formatDay(iso, lang)} ${date.getUTCFullYear()}`;
}

/** "23 December, 15:12 UTC" */
export function formatMoment(iso: string, lang: Lang): string {
  return `${formatDay(iso, lang)}, ${shortTime(iso)} UTC`;
}

export function isSameDay(a: string, b: string): boolean {
  return new Date(a).toISOString().slice(0, 10) === new Date(b).toISOString().slice(0, 10);
}

/** A pause in at most two units: "2 h 10 min", "6 days 3 h". Seconds are dropped. */
export function formatPause(ms: number, lang: Lang): string {
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  const [hour, minute] = lang === 'en' ? ['h', 'min'] : ['ч', 'мин'];
  if (days > 0) return hours > 0 ? `${formatDays(days, lang)} ${hours} ${hour}` : formatDays(days, lang);
  if (hours > 0) return minutes > 0 ? `${hours} ${hour} ${minutes} ${minute}` : `${hours} ${hour}`;
  return `${minutes} ${minute}`;
}

function formatDays(days: number, lang: Lang): string {
  const form = new Intl.PluralRules(LOCALE[lang]).select(days);
  if (lang === 'en') return `${days} ${form === 'one' ? 'day' : 'days'}`;
  const words: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'день', few: 'дня' };
  return `${days} ${words[form] ?? 'дней'}`;
}

/** "49.00 USD", "13:03 UTC", "HTTP 500" and "T-101" are read as one word, so a line never ends in the middle of them. */
export function keepTogether(text: string): string {
  return text
    .replace(/(\d) (USDT?|EUR|UTC)\b/g, '$1\u00a0$2')
    .replace(/\bHTTP (\d)/g, 'HTTP\u00a0$1')
    .replace(/\bT-(\d)/g, 'T\u2011$1');
}

const ISO_TIME = /^\d{4}-\d\d-\d\dT/;

/** The call of a tool as one line: "read_app_log 13:00 13:20 callback". */
export function callText(tool: ToolName, input: Record<string, unknown>): string {
  const values = Object.values(input).map((value) =>
    typeof value === 'string' && ISO_TIME.test(value) ? shortTime(value) : String(value),
  );
  return [tool, ...values].join(' ');
}
