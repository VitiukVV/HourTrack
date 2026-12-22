import type { Card, Entry, MonthAdjustment, Payment } from '@/shared/types';
import { calculatedMonthTotal } from '@/shared/utils';

/**
 * S27 — per-card monthly ledger for the Payments page.
 *
 * `computeMonthLedger(cards, entries, payments, period)` returns one row per
 * card that has ≥1 entry in `period` OR ≥1 payment for `period` (orphan
 * payments stay visible with `expected = 0`). Archived cards are included when
 * they match — the ledger is about money owed/received, not about whether a
 * card is still active.
 *
 * EXPECTED-AMOUNT REUSE (S0a decision): the `expected` amount routes ENTIRELY
 * through the existing pure earnings functions — zero re-implementation of
 * rate rules. A single uniform formula works for every rate type:
 *
 *     expected = monthlyEarningsForPeriod(card, monthEntries, start, end)
 *              + Σ earningsForEntry(entry, card, monthEntries)
 *
 * Why this is correct for each branch:
 *   - hourly / fixed  → `monthlyEarningsForPeriod` returns 0 (rateType guard),
 *                       so expected is the sum of per-entry earnings, matching
 *                       Reports' non-monthly `byCard` branch.
 *   - monthly         → `monthlyEarningsForPeriod` bills the retainer once for
 *                       the month (≥1 entry), and `earningsForEntry` returns 0
 *                       for non-custom monthly entries and the custom amount
 *                       for custom-payment entries — so the sum contributes
 *                       exactly the custom top-ups, matching Reports' monthly
 *                       branch (`retainer + customSum`).
 *
 * This keeps Payments and Reports numerically in lock-step (the worst failure
 * mode of this feature is divergence between the two).
 *
 * `received` = sum of the card's payments whose `period` matches — regardless
 * of `paidOn` (cash for July can arrive in August).
 *
 * Spec 011: a `MonthAdjustment` for the card+period replaces `expected`; the
 * formula above is still reported as `calculated`. An adjustment alone does
 * not create a row — rows still come from entries ∪ payments.
 *
 * The formula itself lives in `calculatedMonthTotal` (@/shared/utils) so
 * Reports uses the very same number.
 */
/**
 * Round a EUR amount to whole cents once, at the presentation boundary.
 *
 * S31 (UR-31-1): the earnings model returns raw floats (its docstring forbids
 * rounding inside `earningsForEntry`, because per-entry rounding compounds).
 * The ledger is that presentation boundary — rounding `expected` here (and the
 * derived `outstanding`) keeps `ledgerTotals.outstanding` from carrying the
 * `0.0033`-style sub-cent dust that summed across a month of fractional-rate
 * cards. This never mutates stored data; it only shapes the displayed numbers.
 */
export function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface MonthLedgerRow {
  card: Card;
  /** EUR expected for the month: the adjustment when there is one, else `calculated`. */
  expected: number;
  /** EUR the card's rate gives for the month (see module doc). */
  calculated: number;
  /** True when a month adjustment sets `expected`. */
  adjusted: boolean;
  /** EUR received = sum of this card's payments for `period`. */
  received: number;
  /** Number of entries (work sessions) for this card in the month. */
  sessions: number;
  /** Total minutes worked for this card in the month. */
  totalMinutes: number;
  /** The month's entries, in the order supplied. */
  entries: Entry[];
  /** This card's payments for `period`, in the order supplied. */
  payments: Payment[];
}

/**
 * Build the ledger for a `'YYYY-MM'` period. Pure and framework-free.
 *
 * Rows are sorted by card name (locale-insensitive, case-insensitive) with the
 * card id as a stable tiebreaker so the list order is deterministic across
 * renders and test runs.
 */
export function computeMonthLedger(
  cards: Card[],
  entries: Entry[],
  payments: Payment[],
  period: string,
  adjustments: MonthAdjustment[] = [],
): MonthLedgerRow[] {
  const adjustmentByCard = new Map(
    adjustments.filter((a) => a.period === period).map((a) => [a.cardId, a.amount] as const),
  );

  // Entries in the month, grouped by card. Month membership is the `YYYY-MM`
  // prefix of the local `date` (never toISOString slices — Entry.date is
  // already a local YYYY-MM-DD).
  const monthEntriesByCard = new Map<string, Entry[]>();
  for (const entry of entries) {
    if (entry.date.slice(0, 7) !== period) continue;
    const list = monthEntriesByCard.get(entry.cardId);
    if (list) list.push(entry);
    else monthEntriesByCard.set(entry.cardId, [entry]);
  }

  // Payments for the period, grouped by card.
  const paymentsByCard = new Map<string, Payment[]>();
  for (const payment of payments) {
    if (payment.period !== period) continue;
    const list = paymentsByCard.get(payment.cardId);
    if (list) list.push(payment);
    else paymentsByCard.set(payment.cardId, [payment]);
  }

  const cardsById = new Map(cards.map((c) => [c.id, c] as const));

  // Union of card ids with entries OR payments this month. A payment
  // referencing a card that no longer exists (hard-deleted) can't render a
  // row (no card record) — skip it; such orphans are extremely rare and
  // flagged as a followup.
  const cardIds = new Set<string>([...monthEntriesByCard.keys(), ...paymentsByCard.keys()]);

  const rows: MonthLedgerRow[] = [];
  for (const cardId of cardIds) {
    const card = cardsById.get(cardId);
    if (!card) continue;

    const monthEntries = monthEntriesByCard.get(cardId) ?? [];
    const cardPayments = paymentsByCard.get(cardId) ?? [];

    // S31: round to cents once, here at the ledger boundary (the earnings
    // model returns raw floats by contract). Status classification
    // (paymentStatus, EPS-tolerant) and the displayed totals both consume this.
    const calculated = roundCents(calculatedMonthTotal(card, monthEntries, period));
    const adjustment = adjustmentByCard.get(cardId);
    const expected = adjustment === undefined ? calculated : roundCents(adjustment);

    const received = roundCents(cardPayments.reduce((sum, p) => sum + p.amount, 0));
    const totalMinutes = monthEntries.reduce((sum, e) => sum + e.durationMin, 0);

    rows.push({
      card,
      expected,
      calculated,
      adjusted: adjustment !== undefined,
      received,
      sessions: monthEntries.length,
      totalMinutes,
      entries: monthEntries,
      payments: cardPayments,
    });
  }

  rows.sort((a, b) => {
    const byName = a.card.name.localeCompare(b.card.name, undefined, { sensitivity: 'base' });
    if (byName !== 0) return byName;
    return a.card.id < b.card.id ? -1 : a.card.id > b.card.id ? 1 : 0;
  });

  return rows;
}

/** Rollup totals for the month's ledger, consumed by the header strip. */
export interface LedgerTotals {
  expected: number;
  received: number;
  /** Σ per card of `max(expected - received, 0)` — one overpaid card never offsets another. */
  outstanding: number;
}

export function ledgerTotals(rows: MonthLedgerRow[]): LedgerTotals {
  let expected = 0;
  let received = 0;
  let outstanding = 0;
  for (const row of rows) {
    expected += row.expected;
    received += row.received;
    outstanding += Math.max(row.expected - row.received, 0);
  }
  // S31: round the accumulated sums to cents so a month of already-rounded
  // rows can't reintroduce float-addition dust (0.1 + 0.2 !== 0.3), and
  // `outstanding` reads exactly 0 when every card was paid its displayed amount.
  return {
    expected: roundCents(expected),
    received: roundCents(received),
    outstanding: roundCents(outstanding),
  };
}
