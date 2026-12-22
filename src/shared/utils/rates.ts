import type { Card, CardRate, PastRate } from '@/shared/types';

/**
 * Spec 021 — a card's rate over time. The card's own rate fields are its latest
 * rate; `previousRates` holds the earlier ones, oldest first.
 */

type RatedCard = CardRate & Pick<Card, 'previousRates'>;

/** The rate in effect on a `YYYY-MM-DD` day. */
export function rateOn(card: RatedCard, date: string): CardRate {
  return card.previousRates?.find((past) => date < past.before) ?? card;
}

/** The amount of the active rate type, or null when it is not set. */
export function rateAmount(rate: CardRate): number | null {
  if (rate.rateType === 'hourly') return rate.hourlyRate;
  return rate.rateType === 'monthly' ? rate.monthlyTotal : rate.fixedTotal;
}

export function sameRate(a: CardRate, b: CardRate): boolean {
  return a.rateType === b.rateType && rateAmount(a) === rateAmount(b);
}

/** The same rate on every day. */
export function sameRateHistory(a: RatedCard, b: RatedCard): boolean {
  const [pastA, pastB] = [a.previousRates ?? [], b.previousRates ?? []];
  return (
    sameRate(a, b) &&
    pastA.length === pastB.length &&
    pastA.every((past, i) => past.before === pastB[i]!.before && sameRate(past, pastB[i]!))
  );
}

/**
 * The day a new rate really starts. A monthly rate covers whole months, so a
 * change from or to one moves to the 1st: a month never has two retainers.
 */
export function rateStart(card: RatedCard, next: CardRate, from: string): string {
  const monthStart = `${from.slice(0, 7)}-01`;
  const monthly = [next, rateOn(card, from), rateOn(card, monthStart)].some(
    (rate) => rate.rateType === 'monthly',
  );
  return monthly ? monthStart : from;
}

/**
 * The card fields after giving it the rate `next` from the day `from`, or for
 * all time when `from` is null. Changes on or after the start are replaced.
 */
export function changeRate(
  card: RatedCard,
  next: CardRate,
  from: string | null,
): CardRate & { previousRates: PastRate[] } {
  const latest = pickRate(next);
  if (from === null) return { ...latest, previousRates: [] };

  const start = rateStart(card, next, from);
  const history = card.previousRates ?? [];
  const earlier = history.filter((past) => past.before < start);
  const replaced = history.find((past) => past.before >= start) ?? card;
  if (sameRate(replaced, next)) return { ...latest, previousRates: earlier };
  return {
    ...latest,
    previousRates: [...earlier, { ...pickRate(replaced), before: start }],
  };
}

function pickRate({ rateType, hourlyRate, fixedTotal, monthlyTotal }: CardRate): CardRate {
  return { rateType, hourlyRate, fixedTotal, monthlyTotal };
}
