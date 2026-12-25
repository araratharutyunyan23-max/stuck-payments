import { expect, it } from 'vitest';
import { pickLanguage } from './pickLanguage.ts';

it.each([
  [null, ['ru-RU', 'en-US'], 'ru'],
  [null, ['en-GB', 'ru'], 'en'],
  [null, ['de-DE', 'ru-RU'], 'ru'],
  [null, ['de-DE', 'fr'], 'en'],
  [null, [], 'en'],
  ['en', ['ru-RU'], 'en'],
  ['ru', ['en-US'], 'ru'],
  ['xx', ['ru-RU'], 'ru'],
] as const)('saved %s, browser %j gives %s', (saved, preferred, lang) => {
  expect(pickLanguage(saved, preferred)).toBe(lang);
});
