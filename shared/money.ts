import type { Money } from './types.ts';

/** 4900 USD is "49.00 USD". All currencies of the demo have two digits after the point. */
export function formatMoney({ minor, currency }: Money): string {
  return `${formatAmount(minor)} ${currency}`;
}

export function formatAmount(minor: number): string {
  return `${Math.trunc(minor / 100)}.${String(minor % 100).padStart(2, '0')}`;
}
