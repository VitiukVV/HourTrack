# Plan

- `MonthLedgerRow.entries`: the month's entries, already collected by `computeMonthLedger`.
- `features/payments/clientSummary.ts` builds the text; `ClientSummaryDialog.tsx` shows and sends it
  (`navigator.share` where it exists, clipboard always).
