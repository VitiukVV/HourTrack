# Plan

- `shared/utils/rates.ts`: `rateOn(card, date)`, `changeRate(card, rate, from | null)`,
  `rateStart` (snap to the 1st when a monthly rate is involved), `rateChanged`. Pure.
- `shared/utils/earnings.ts`: every branch reads `rateOn`. `entryShare` replaces the four copies of
  "monthly share, else own earnings" (Reports, Day page, entry editor, adjusted shares).
- Readers of `card.rateType`: `buildEvent`, `EntryPaymentControl`, `useReportData`, `computeReport`.
- `CardForm`: `RateChangeFields` under the rate, only in edit mode; `CardModal` merges `changeRate`.
- Card edits with a new rate queue the existing bulk calendar update.
- Dexie: the field is not indexed, so no version bump. `validateSnapshot` checks its shape.
