# Plan

- The existing `bulkUpdateCardEvents` op with `payload.recreateMissing`: `handleBulkUpdateCardEvents`
  also takes entries without an event id, through `insertOrAdopt` (ids come from the entry, so no doubles).
- "Has no event" is `googleEventId: null` with `syncStatus: 'synced'` — the state archiving leaves.
- `features/cards/ReturnEventsButton.tsx` in the card editor.
