import type { Card, Entry, MonthAdjustment, Payment } from '@/shared/types';

import { computeMonthLedger } from './monthLedger';
import { paymentStatus } from './paymentStatus';

export interface CardDebt {
  card: Card;
  /** Months not fully paid, oldest first. */
  months: { period: string; amount: number }[];
  total: number;
}

/**
 * Spec 023 — what each card still owes for the months before `currentPeriod`.
 * Every amount comes from that month's own ledger, so the list and the month's
 * page always agree. View only: a debt never moves into another month.
 */
export function computeDebts(
  cards: Card[],
  entries: Entry[],
  payments: Payment[],
  adjustments: MonthAdjustment[],
  currentPeriod: string,
): CardDebt[] {
  const periods = new Set([
    ...entries.map((entry) => entry.date.slice(0, 7)),
    ...payments.map((payment) => payment.period),
  ]);
  const debts = new Map<string, CardDebt>();
  for (const period of [...periods].filter((p) => p < currentPeriod).sort()) {
    for (const row of computeMonthLedger(cards, entries, payments, period, adjustments)) {
      if (paymentStatus(row.expected, row.received) === 'paid') continue;
      const amount = toCents(row.expected - row.received);
      const debt = debts.get(row.card.id) ?? { card: row.card, months: [], total: 0 };
      debt.months.push({ period, amount });
      debt.total = toCents(debt.total + amount);
      debts.set(row.card.id, debt);
    }
  }
  return [...debts.values()].sort((a, b) => b.total - a.total);
}

/** Drops the dust that adding and subtracting floats leaves. */
export function toCents(value: number): number {
  return Math.round(value * 100) / 100;
}
