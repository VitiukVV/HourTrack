# Plan

- `features/payments/debts.ts`: `computeDebts` runs `computeMonthLedger` for every past month.
- `useDebts` in `usePayments.ts`: live reads of all entries, payments, adjustments and cards.
- `DebtsList.tsx` under the Payments header, in the shared `Disclosure`.
