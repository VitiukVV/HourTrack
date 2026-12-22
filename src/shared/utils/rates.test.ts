import { describe, expect, it } from 'vitest';

import type { CardRate } from '@/shared/types';

import { changeRate, rateOn, rateStart } from './rates';

const hourly = (hourlyRate: number): CardRate => ({
  rateType: 'hourly',
  hourlyRate,
  fixedTotal: null,
  monthlyTotal: null,
});
const monthly = (monthlyTotal: number): CardRate => ({
  rateType: 'monthly',
  hourlyRate: null,
  fixedTotal: null,
  monthlyTotal,
});

describe('changeRate', () => {
  it('keeps the old rate before the start and uses the new one from it', () => {
    const card = changeRate(hourly(12), hourly(15), '2027-01-10');
    expect(rateOn(card, '2027-01-09').hourlyRate).toBe(12);
    expect(rateOn(card, '2027-01-10').hourlyRate).toBe(15);
  });

  it('keeps several changes in order', () => {
    const first = changeRate(hourly(10), hourly(12), '2026-03-01');
    const second = changeRate(first, hourly(15), '2026-06-01');
    expect(
      ['2026-02-28', '2026-03-01', '2026-06-01'].map((d) => rateOn(second, d).hourlyRate),
    ).toEqual([10, 12, 15]);
  });

  it('a start before a past change replaces the later rates', () => {
    const card = changeRate(hourly(10), hourly(12), '2026-03-01');
    const next = changeRate(card, hourly(20), '2026-02-01');
    expect(next.previousRates).toEqual([{ ...hourly(10), before: '2026-02-01' }]);
  });

  it('a start on the day of the last change corrects it', () => {
    const card = changeRate(hourly(10), hourly(12), '2026-03-01');
    expect(changeRate(card, hourly(13), '2026-03-01')).toEqual({
      ...hourly(13),
      previousRates: [{ ...hourly(10), before: '2026-03-01' }],
    });
    // Back to the old rate: the change never happened.
    expect(changeRate(card, hourly(10), '2026-03-01').previousRates).toEqual([]);
  });

  it('null applies the rate to all time', () => {
    const card = changeRate(hourly(10), hourly(12), '2026-03-01');
    expect(changeRate(card, hourly(13), null)).toEqual({ ...hourly(13), previousRates: [] });
  });
});

describe('rateStart', () => {
  it.each([
    ['hourly to hourly', hourly(1), hourly(2), '2026-03-15'],
    ['monthly to monthly', monthly(1), monthly(2), '2026-03-01'],
    ['hourly to monthly', hourly(1), monthly(2), '2026-03-01'],
    ['monthly to hourly', monthly(1), hourly(2), '2026-03-01'],
  ])('%s', (_name, from, to, expected) => {
    expect(rateStart(from, to, '2026-03-15')).toBe(expected);
  });
});
