# Plan

- `createEntries` in the entries repository: one transaction. `useCreateEntriesMutation` queues sync
  for each entry through the same code as a single create.
- `features/calendar/repeatWeek.ts` (pure candidates) and `RepeatWeekDialog.tsx`, opened from `WeekView`.
- `fitsInDay` is taken out of `quickAddEntry` and shared.
