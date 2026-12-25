import type { Lang } from '../../../shared/types.ts';

/** The visitor's own choice wins, then the first language of the browser that we have. */
export function pickLanguage(saved: string | null, preferred: readonly string[]): Lang {
  if (saved === 'en' || saved === 'ru') return saved;
  const known = preferred
    .map((tag) => tag.slice(0, 2).toLowerCase())
    .find((tag) => tag === 'en' || tag === 'ru');
  return known === 'ru' ? 'ru' : 'en';
}
