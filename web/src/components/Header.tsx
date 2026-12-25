import { useRef } from 'react';
import type { Lang } from '../../../shared/types.ts';
import { useLanguage } from '../i18n/language.tsx';

const LANGUAGES: { lang: Lang; name: string }[] = [
  { lang: 'en', name: 'English' },
  { lang: 'ru', name: 'Русский' },
];

interface HeaderProps {
  repoUrl: string | null;
  asksBeforeReset: boolean;
  onStartOver: () => void;
}

export function Header({ repoUrl, asksBeforeReset, onStartOver }: HeaderProps) {
  const { t } = useLanguage();
  return (
    <header className="flex flex-col gap-x-8 gap-y-3 px-4 pt-3 pb-5 split:flex-row-reverse split:items-start split:justify-between split:px-6 split:pt-5 split:pb-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 split:shrink-0 split:justify-end">
        <LanguageSwitch />
        <StartOver asks={asksBeforeReset} onStartOver={onStartOver} />
      </div>
      <div>
        <h1 className="text-[1.625rem] leading-[1.15] font-[650] tracking-[-0.02em] text-balance split:text-[2rem]">
          {t.headline}
        </h1>
        <p className="mt-2 text-[0.9375rem] leading-snug text-balance text-muted split:text-[1.0625rem]">
          {t.lead}
        </p>
        <p className="mt-1.5 flex flex-wrap gap-x-4 text-sm text-muted">
          <span>{t.isDemo}</span>
          <span className="flex gap-x-4">
            <a href="#how" className="link min-h-6">
              {t.about.howTitle}
            </a>
            {repoUrl && (
              <a href={repoUrl} className="link min-h-6">
                {t.about.code}
              </a>
            )}
          </span>
        </p>
      </div>
    </header>
  );
}

function LanguageSwitch() {
  const { lang: current, setLang, t } = useLanguage();
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for forms, this is a pair of buttons
    <div role="group" aria-label={t.language} className="-ms-2 flex">
      {LANGUAGES.map(({ lang, name }) => (
        <button
          key={lang}
          type="button"
          lang={lang}
          aria-pressed={lang === current}
          onClick={() => setLang(lang)}
          className="min-h-11 cursor-pointer px-2 text-[0.9375rem] text-muted decoration-2 underline-offset-[0.35em] hover:text-ink aria-pressed:font-semibold aria-pressed:text-ink aria-pressed:underline"
        >
          {name}
        </button>
      ))}
    </div>
  );
}

function StartOver({ asks, onStartOver }: { asks: boolean; onStartOver: () => void }) {
  const { t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        className="link text-[0.9375rem]"
        onClick={() => (asks ? dialog.current?.showModal() : onStartOver())}
      >
        {t.startOver.button}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="start-over-question"
        onClose={() => {
          if (dialog.current?.returnValue === 'yes') onStartOver();
        }}
        className="m-auto w-[min(26rem,calc(100vw-2rem))] border border-ink bg-panel p-6 text-ink backdrop:bg-ink/45"
      >
        <form method="dialog">
          <h2 id="start-over-question" className="text-xl font-semibold">
            {t.startOver.question}
          </h2>
          <p className="mt-2 text-muted">{t.startOver.note}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="submit" value="yes" className="button button-main">
              {t.startOver.yes}
            </button>
            <button type="submit" value="no" className="button">
              {t.startOver.no}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
