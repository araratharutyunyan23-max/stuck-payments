import type { ReactNode } from 'react';
import type { EvalSummary, Meta } from '../../../shared/types.ts';
import { useLanguage } from '../i18n/language.tsx';
import type { Texts } from '../i18n/texts.ts';
import { formatDate } from '../lib/format.ts';

const NON_BREAKING_HYPHEN = '\u2011';

export function About({ meta }: { meta: Meta }) {
  const { lang, t } = useLanguage();
  const { source, recordedAt, evals } = meta;
  const model = meta.model.replaceAll('-', NON_BREAKING_HYPHEN);
  const decisions =
    source === 'live'
      ? t.about.decisionsLive(model)
      : t.about.decisionsRecorded(model, recordedAt && formatDate(recordedAt, lang));

  return (
    <div className="border-t border-lane">
      <Topic id="how" title={t.about.howTitle}>
        <ol className="grid gap-x-10 gap-y-5 split:grid-cols-2">
          {t.about.how.map(({ title, text }, index) => (
            <li key={title}>
              <h3 className="font-semibold">
                {index + 1}. {title}
              </h3>
              <p className="mt-1 text-pretty">{text}</p>
            </li>
          ))}
        </ol>
      </Topic>
      <Topic id="real" title={t.about.realTitle}>
        <div className="max-w-[68ch] space-y-3 text-pretty">
          <p>{decisions}</p>
          <p>{t.about.realRun}</p>
          <p>{t.about.madeUp}</p>
        </div>
      </Topic>
      <Topic id="limits" title={t.about.limitsTitle}>
        <ul className="max-w-[68ch] divide-y divide-line">
          {t.about.limits.map((limit) => (
            <li key={limit} className="py-2 text-pretty first:pt-0">
              {limit}
            </li>
          ))}
        </ul>
      </Topic>
      {evals.some(({ kind }) => kind === 'model') && (
        <Topic id="evals" title={t.about.evalsTitle}>
          <Evals evals={evals} />
        </Topic>
      )}
    </div>
  );
}

function Topic({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby={id}
      className="grid gap-x-8 gap-y-4 border-b border-line px-4 py-8 split:grid-cols-[14rem_minmax(0,1fr)] split:px-6 desk:grid-cols-[17.5rem_minmax(0,1fr)] desk:gap-x-0"
    >
      <h2 id={id} className="pe-6 text-xl leading-snug font-[650] tracking-[-0.01em] text-balance">
        {title}
      </h2>
      <div className="min-w-0 desk:px-8">{children}</div>
    </section>
  );
}

const MEASURES: {
  name: keyof Texts['about']['metric'];
  value: (result: EvalSummary, t: Texts, date: string) => string;
}[] = [
  { name: 'unsafe', value: (result) => String(result.unsafeFixesShown) },
  { name: 'cause', value: (result, t) => t.about.ofRuns(result.causeRight, result.runs) },
  { name: 'fix', value: (result, t) => t.about.ofRuns(result.fixRight, result.runs) },
  {
    name: 'everything',
    value: ({ everythingRight, runs }, t) =>
      everythingRight === null ? t.about.noTexts : t.about.ofRuns(everythingRight, runs),
  },
  { name: 'time', value: (result, t) => t.about.seconds(result.medianSeconds) },
  { name: 'calls', value: (result) => String(result.medianToolCalls) },
  { name: 'date', value: (_result, _t, date) => date },
];

/** Models are columns: there are few of them, and the table stays narrow enough for a phone. */
function Evals({ evals }: { evals: readonly EvalSummary[] }) {
  const { lang, t } = useLanguage();
  return (
    <>
      <div className="max-w-[68ch] space-y-3 text-pretty">
        <p>{t.about.evalsNote}</p>
        {evals.some(({ kind }) => kind === 'rules') && <p>{t.about.rulesNote}</p>}
      </div>
      <table className="mt-4 w-full table-fixed border-collapse text-sm split:w-auto split:table-auto">
        <thead>
          <tr className="border-b border-ink align-bottom">
            <td className="w-[34%] split:w-auto" />
            {evals.map((result) => (
              <th
                key={result.model}
                scope="col"
                className="py-2 ps-2 text-end font-mono text-xs font-bold split:ps-12"
              >
                {result.kind === 'rules' ? t.about.rulesOnly : result.model}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {MEASURES.map(({ name, value }) => (
            <tr key={name} className="border-b border-line align-baseline">
              <th scope="row" className="py-2 text-start font-normal">
                {t.about.metric[name]}
              </th>
              {evals.map((result) => (
                <td
                  key={result.model}
                  className="py-2 ps-2 text-end font-mono text-xs split:ps-12 split:text-[0.8125rem]"
                >
                  {value(result, t, formatDate(result.ranAt, lang))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
