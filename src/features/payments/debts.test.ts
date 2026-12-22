import { describe, expect, it } from 'vitest';

import type { Card, Entry, Payment } from '@/shared/types';

import { computeDebts } from './debts';

const card = (id: string, over: Partial<Card> = {}) =>
  ({ id, name: id, rateType: 'hourly', hourlyRate: 10, isArchived: false, ...over }) as Card;
const entry = (cardId: string, date: string, hours: number) =>
  ({ id: cardId + date, cardId, date, durationMin: hours * 60, useCustomPayment: false }) as Entry;
const payment = (cardId: string, period: string, amount: number) =>
  ({ id: cardId + period, cardId, period, amount }) as Payment;

describe('computeDebts (spec 023)', () => {
  it('lists every past month not fully paid, largest debtor first', () => {
    const debts = computeDebts(
      [card('a'), card('b', { isArchived: true })],
      [
        entry('a', '2026-10-05', 3),
        entry('a', '2026-09-05', 1),
        entry('b', '2026-10-06', 9),
        entry('b', '2026-12-01', 5),
      ],
      [payment('a', '2026-10', 10)],
      [],
      '2026-12',
    );
    expect(debts.map((d) => [d.card.id, d.total, d.months])).toEqual([
      ['b', 90, [{ period: '2026-10', amount: 90 }]],
      [
        'a',
        30,
        [
          { period: '2026-09', amount: 10 },
          { period: '2026-10', amount: 20 },
        ],
      ],
    ]);
  });

  it('an overpaid month does not pay for another, and a paid one is not listed', () => {
    const entries = [entry('a', '2026-09-05', 1), entry('a', '2026-10-05', 1)];
    const debts = computeDebts([card('a')], entries, [payment('a', '2026-09', 50)], [], '2026-12');
    expect(debts[0]?.months).toEqual([{ period: '2026-10', amount: 10 }]);
  });

  it('uses the hand-set amount of a month and the rate of the day', () => {
    const past = { rateType: 'hourly', hourlyRate: 4, fixedTotal: null, monthlyTotal: null };
    const withHistory = card('a', {
      previousRates: [{ ...past, before: '2026-10-01' }] as Card['previousRates'],
    });
    const entries = [entry('a', '2026-09-05', 1), entry('a', '2026-10-05', 1)];
    const adjustment = { id: 'x', cardId: 'a', period: '2026-10', amount: 7 };
    const debts = computeDebts([withHistory], entries, [], [adjustment as never], '2026-12');
    expect(debts[0]?.months.map((m) => m.amount)).toEqual([4, 7]);
  });
});
