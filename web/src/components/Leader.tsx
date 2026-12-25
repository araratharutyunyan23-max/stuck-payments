import type { ReactNode } from 'react';
import type { ReceiptLine } from '../../../shared/types.ts';

const VALUE_COLOR: Record<ReceiptLine['tone'], string> = {
  neutral: '',
  good: 'font-bold text-good',
  bad: 'font-bold text-bad',
};

interface LeaderProps {
  label: ReactNode;
  value?: ReactNode;
  tone?: ReceiptLine['tone'];
  className?: string;
}

/** A printed line with dots between its two ends: "Received ........ 49.00 USD". */
export function Leader({ label, value, tone = 'neutral', className = '' }: LeaderProps) {
  return (
    <p className={`leader ${className}`}>
      <span>{label}</span>
      <span className={VALUE_COLOR[tone]}>{value}</span>
    </p>
  );
}
