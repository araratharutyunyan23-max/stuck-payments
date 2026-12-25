import { describe, expect, it } from 'vitest';
import { TEXTS } from './texts.ts';

/** Every text with its path. Texts with a value inside are called with a sample. */
function collect(node: unknown, path = ''): [path: string, text: string][] {
  if (typeof node === 'string') return [[path, node]];
  if (typeof node === 'function') return [[path, String(node('5', '5'))]];
  if (typeof node !== 'object' || node === null) return [];
  return Object.entries(node).flatMap(([key, value]) => collect(value, path ? `${path}.${key}` : key));
}

describe.each(['en', 'ru'] as const)('texts in %s', (lang) => {
  const texts = collect(TEXTS[lang]);

  it.each(texts)('%s has no dashes and no exclamation marks', (_path, text) => {
    expect(text).not.toMatch(/[–—!]/);
    expect(text.trim()).toBe(text);
    expect(text).not.toBe('');
  });
});

it('both languages have the same number of points', () => {
  const paths = (lang: 'en' | 'ru') => collect(TEXTS[lang]).map(([path]) => path);
  expect(paths('ru')).toEqual(paths('en'));
});

it('counts steps in Russian', () => {
  const { done } = TEXTS.ru.receipt;
  expect([1, 2, 5, 11, 21].map(done)).toEqual([
    'Готово, 1 шаг',
    'Готово, 2 шага',
    'Готово, 5 шагов',
    'Готово, 11 шагов',
    'Готово, 21 шаг',
  ]);
});
