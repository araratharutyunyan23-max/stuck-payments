import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import type { Lang, Localized } from '../../../shared/types.ts';
import { keepTogether } from '../lib/format.ts';
import { pickLanguage } from '../lib/pickLanguage.ts';
import { TEXTS, type Texts } from './texts.ts';

const STORAGE_KEY = 'stuck-payments.lang';

interface Language {
  lang: Lang;
  t: Texts;
  /** Picks the text the server sent in both languages. */
  say: (text: Localized) => string;
  setLang: (lang: Lang) => void;
}

const LanguageContext = createContext<Language | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(firstLanguage);
  const t = TEXTS[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t.pageTitle;
  }, [lang, t]);

  const value = useMemo<Language>(
    () => ({
      lang,
      t,
      say: (text) => keepTogether(text[lang]),
      setLang: (next) => {
        remember(next);
        setLang(next);
      },
    }),
    [lang, t],
  );
  return <LanguageContext value={value}>{children}</LanguageContext>;
}

export function useLanguage(): Language {
  const language = useContext(LanguageContext);
  if (!language) throw new Error('useLanguage needs LanguageProvider');
  return language;
}

function firstLanguage(): Lang {
  return pickLanguage(savedLanguage(), navigator.languages);
}

// The storage can be switched off in the browser. Then the choice lives until the page is closed.
function savedLanguage(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function remember(lang: Lang): void {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Nothing to do: the page works without it.
  }
}
