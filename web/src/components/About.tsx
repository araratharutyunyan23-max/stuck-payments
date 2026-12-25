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
          <p>{t.about.notChecked}</p>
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
  { name: 'unsafe', value: (result, t) => t.about.ofRuns(result.unsafeFixesShown, result.runs) },
  { name: 'cause', value: (result, t) => t.about.ofRuns(result.causeRight, result.runs) },
  { name: 'fix', value: (result, t) => t.about.ofRuns(result.fixRight, result.runs) },
  {
    name: 'everything',
    value: ({ everythingRight, runs }, t) =>
      everythingRight === null ? t.about.noTexts : t.about.ofRuns(everythingRight, runs),
  },
  { name: 'time', value: (result, t) => t.about.seconds(result.medianSeconds) },
  { name: 'calls', value: (result, t) => t.about.calls(result.medianToolCalls) },
  { name: 'date', value: (_result, _t, date) => date },
];

const SETS = ['known', 'unseen'] as const;

function Evals({ evals }: { evals: readonly EvalSummary[] }) {
  const { t } = useLanguage();
  return (
    <>
      <div className="max-w-[68ch] space-y-3 text-pretty">
        <p>{t.about.evalsNote}</p>
        {evals.some(({ kind }) => kind === 'rules') && <p>{t.about.rulesNote}</p>}
      </div>
      {SETS.map((set) => {
        const results = evals.filter((result) => result.set === set);
        const [first] = results;
        if (!first) return null;
        const { title, note } = t.about.sets[set];
        return (
          <div key={set} className="mt-8">
            <h3 className="font-semibold">{title(first.tickets)}</h3>
            <p className="mt-1 max-w-[68ch] text-pretty">{note}</p>
            <ResultsTable results={results} />
          </div>
        );
      })}
    </>
  );
}

/** Models are columns. On a phone the name of a measure stands above its row, so that four of them fit. */
function ResultsTable({ results }: { results: readonly EvalSummary[] }) {
  const { lang, t } = useLanguage();
  const row = 'flex flex-wrap gap-x-3 py-2 align-baseline split:table-row';
  const cell = 'flex-1 text-start font-mono text-xs split:py-2 split:ps-10 split:text-end';
  return (
    <table className="mt-4 block border-collapse text-sm split:table">
      <thead className="block split:table-header-group">
        <tr className={`${row} border-b border-ink`}>
          <td className="hidden split:table-cell" />
          {results.map(({ kind, model }) => (
            <th key={model} scope="col" className={`${cell} font-bold`}>
              {kind === 'rules'
                ? t.about.rulesOnly
                : model.replace(/(\d)-(?=\d)/g, `$1${NON_BREAKING_HYPHEN}`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="block split:table-row-group">
        {MEASURES.map(({ name, value }) => (
          <tr key={name} className={`${row} border-b border-line`}>
            <th scope="row" className="basis-full text-start font-normal split:py-2">
              {t.about.metric[name]}
            </th>
            {results.map((result) => (
              <td key={result.model} className={`${cell} split:text-[0.8125rem]`}>
                {value(result, t, formatDate(result.ranAt, lang))}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
