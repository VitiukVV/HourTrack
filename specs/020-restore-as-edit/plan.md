# Plan

- `lib/sync/replaceWithSnapshot.ts`: the `'replace'` branch of `applySnapshot`. One stamp, later than
  every stamp in the database, goes on restored rows, tombstones and preferences.
- Calendar: keep the live event link of a row that still exists; a row that comes back starts
  without one (its event was deleted; the derived id restores it, spec 019). Per-entry ops are
  queued only when the device has a calendar, a few seconds ahead so the push goes first.
- `SyncManager.runPull`: after success arm the retry timer for whatever is still queued.
- No schema or snapshot format change.
