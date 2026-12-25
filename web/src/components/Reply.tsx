import { useRef, useState } from 'react';
import type { Lang, ProposalState } from '../../../shared/types.ts';
import { useLanguage } from '../i18n/language.tsx';

interface ReplyProps {
  text: string;
  lang: Lang;
  /** null: there is nothing to apply. */
  fix: ProposalState | null;
  animation: string;
}

/** The text speaks as if the fix is already applied, so it may leave the page only when that is true. */
export function Reply({ text, lang, fix, animation }: ReplyProps) {
  const { t } = useLanguage();
  const letter = useRef<HTMLParagraphElement>(null);
  const isTrue = fix === null || fix === 'applied';
  const isOutdated = fix === 'rejected' || fix === 'blocked';
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('yes');
    } catch {
      if (letter.current) getSelection()?.selectAllChildren(letter.current);
      setCopied('failed');
    }
  };

  return (
    <div className={`-mx-5 mt-4 border-t-2 border-dashed border-lane px-5 pt-4 ${animation}`}>
      <h4 className="font-bold">
        {t.reply.title}, <span className="font-normal">{t.reply.language[lang]}</span>
      </h4>
      {isOutdated ? (
        <p className="mt-2 text-muted">{t.reply.outdated}</p>
      ) : (
        <>
          {fix === 'waiting' && <p className="mt-2 text-muted">{t.reply.waiting}</p>}
          <p
            ref={letter}
            lang={lang}
            className="mt-3 font-sans text-[0.9375rem] leading-normal whitespace-pre-line"
          >
            {text}
          </p>
        </>
      )}
      {isTrue && (
        <>
          <button type="button" className="button mt-4" onClick={copy}>
            {copied === 'yes' ? t.reply.copied : t.reply.copy}
          </button>
          <p className="mt-2 text-muted">{t.reply.note}</p>
          <p role="status" className={copied === 'failed' ? 'mt-1' : 'sr-only'}>
            {copied === 'failed' && t.reply.copyFailed}
            {copied === 'yes' && t.reply.copied}
          </p>
        </>
      )}
    </div>
  );
}
