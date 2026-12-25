import { describe, expect, it } from 'vitest';
import { formatMoney } from '../../../shared/money.ts';
import {
  callText,
  formatDate,
  formatMoment,
  formatPause,
  formatTime,
  isSameDay,
  keepTogether,
} from './format.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('formatMoney', () => {
  it.each([
    [4900, 'USD', '49.00 USD'],
    [9520, 'USDT', '95.20 USDT'],
    [105, 'EUR', '1.05 EUR'],
    [5, 'EUR', '0.05 EUR'],
    [0, 'USD', '0.00 USD'],
  ])('%i %s', (minor, currency, text) => {
    expect(formatMoney({ minor, currency })).toBe(text);
  });
});

describe('time', () => {
  it('is always in UTC', () => {
    expect(formatTime('2026-12-23T15:03:58+02:00')).toBe('13:03:58');
    expect(formatMoment('2026-12-23T23:30:00-02:00', 'en')).toBe('24 December, 01:30 UTC');
  });

  it('names the month in the language of the page', () => {
    expect(formatDate('2026-12-23T00:00:00Z', 'en')).toBe('23 December 2026');
    expect(formatDate('2026-12-23T00:00:00Z', 'ru')).toBe('23 декабря 2026');
  });

  it('compares days in UTC', () => {
    expect(isSameDay('2026-12-22T23:59:59Z', '2026-12-23T00:00:00Z')).toBe(false);
    expect(isSameDay('2026-12-23T01:00:00+03:00', '2026-12-22T09:00:00Z')).toBe(true);
  });
});

describe('formatPause', () => {
  it.each([
    [15 * MINUTE, '15 min', '15 мин'],
    [2 * HOUR + 10 * MINUTE + 59_000, '2 h 10 min', '2 ч 10 мин'],
    [3 * HOUR, '3 h', '3 ч'],
    [DAY + 2 * HOUR + 5 * MINUTE, '1 day 2 h', '1 день 2 ч'],
    [3 * DAY, '3 days', '3 дня'],
    [7 * DAY, '7 days', '7 дней'],
    [21 * DAY, '21 days', '21 день'],
  ])('%i ms', (ms, en, ru) => {
    expect(formatPause(ms, 'en')).toBe(en);
    expect(formatPause(ms, 'ru')).toBe(ru);
  });
});

describe('keepTogether', () => {
  it('joins an amount, a time, an HTTP code and the number of a ticket', () => {
    const text = keepTogether('T-101: 13:03 UTC, 49.00 USD, 95.20 of 96.00 USDT, HTTP 500');
    expect(text).toBe('T\u2011101: 13:03\u00a0UTC, 49.00\u00a0USD, 95.20 of 96.00\u00a0USDT, HTTP\u00a0500');
  });

  it('leaves other text as it is', () => {
    expect(keepTogether('In 2026 USB costs 5 EUROS')).toBe('In 2026 USB costs 5 EUROS');
  });
});

describe('callText', () => {
  it('shortens times and keeps other values', () => {
    const input = { from: '2026-12-23T13:00:00Z', to: '2026-12-23T13:20:00Z', contains: 'callback' };
    expect(callText('read_app_log', input)).toBe('read_app_log 13:00 13:20 callback');
    expect(callText('find_payments', {})).toBe('find_payments');
  });
});
