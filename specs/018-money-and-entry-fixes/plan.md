# Plan: Small money, entry and backup fixes

- **FR-001** `ledgerTotals` accumulates the per-row remainder.
- **FR-002** `cardSchema`: `min(1)` + an overflow `superRefine` on `defaultStartMinutes`. The form
  still opens at 0 h 0 min; validation runs on submit only. `assertCardShape` and
  `validateSnapshot` are deliberately NOT tightened (FR-004).
- **FR-003** `features/entries/quickAdd.ts` builds the entry from card defaults (replaces two copies
  in `useDayClickFlow` and `useDayPageController`) and returns `null` after a toast.
- **FR-005** `buildEvent` throws `UnsyncableEntryError`; handlers stamp the stable code
  `ENTRY_NOT_SYNCABLE`; `SyncManager` drops the queue row; a bulk card update skips such entries.
  `syncErrorMessage` maps the code to a localized hint.
- **FR-006** `rotateBackups` sorts by the digits of the name's timestamp.
- **Rejected**: clamping a bad duration (invents hours); migrating old cards (guesses a value).
