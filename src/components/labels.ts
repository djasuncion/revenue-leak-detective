import type { Centavos } from '@/engine/money';
import { formatPesos } from '@/engine/money';
import type { Kind } from '@/engine/rules';
import type { Mark } from './marks';

export const KIND_LABEL: Record<Kind, string> = {
  unbilled_hours: 'Unbilled hours',
  over_retainer: 'Over the retainer',
  wrong_rate: 'Wrong rate',
  missed_increase: 'Missed price increase',
  unbilled_extra: 'Unbilled extra',
  duplicate_bill: 'Billed twice',
};

export function markLabel(mark: Mark, direction: 'under' | 'over'): string {
  if (mark === 'bill') return direction === 'over' ? 'Correct it' : 'Bill it';
  return { settled: 'Already settled', not_billable: 'Not billable', unsure: 'Not sure' }[mark];
}

export function monthLabel(month: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
}

export const pesos = (amount: number) => formatPesos(amount as Centavos);
export const sumPesos = (items: { amount: number }[]) => items.reduce((a, f) => a + f.amount, 0);
