import type { ReactNode } from 'react';
import { useLanguage } from '../i18n/language.tsx';
import type { Problem } from '../lib/api.ts';

interface NoticeProps {
  title?: string;
  children: ReactNode;
  action?: string;
  onAction?: () => void;
  /** true: nothing is broken, the visitor only has to know it. */
  isCalm?: boolean;
}

/** Something the visitor has to know, with a way out if there is one. */
export function Notice({ title, children, action, onAction, isCalm = false }: NoticeProps) {
  return (
    <div
      role={isCalm ? 'status' : 'alert'}
      className={`border-y py-3 font-sans text-[0.9375rem] leading-normal ${isCalm ? 'border-lane' : 'border-bad'}`}
    >
      {title && <p className="font-semibold text-bad">{title}</p>}
      <p>{children}</p>
      {action && (
        <button type="button" className="link font-semibold" onClick={onAction}>
          {action}
        </button>
      )}
    </div>
  );
}

/** A failed request. An expired copy of the demo cannot be repaired, only replaced. */
export function ProblemNotice({ problem, onRenew }: { problem: Problem; onRenew: () => void }) {
  const { say, t } = useLanguage();
  if (problem.kind === 'expired') {
    return (
      <Notice action={t.problem.fresh} onAction={onRenew}>
        {t.problem.expired}
      </Notice>
    );
  }
  return <Notice isCalm={problem.kind === 'not_recorded'}>{problemText(problem, say, t.problem)}</Notice>;
}

export function problemText(
  problem: Problem,
  say: ReturnType<typeof useLanguage>['say'],
  texts: { network: string; unexpected: string },
): string {
  if (problem.text) return say(problem.text);
  return problem.kind === 'network' ? texts.network : texts.unexpected;
}
