# Plan

| Part | Where |
| --- | --- |
| Link merge (`calendarStampedAt`) | `lib/sync/calendarLink.ts`, used by `lwwMerge`, `snapshot.applySnapshot`, `snapshotFingerprint` |
| Stamp without `updatedAt` | `lib/db/repos/calendarLink.ts`; `calendarOps`, `useEntries` |
| Derived event ids, 409 → adopt | `features/calendar-sync/calendarEventId.ts`, `calendarOps.insertOrAdopt` |
| Calendar lookup | `ensureCalendar`: list errors throw; recreate looks up first; `findCalendar` never creates |
| Push after id change, cross-tab lock, held ops | `SyncManager` |
| Off switch | `Settings.calendarOff`, `CalendarSection`, `useCalendarConnection` |
| Harness | `features/sync/fakeCalendar.ts`, `calendarSync.e2e.test.ts` |

**Trade-offs decided**

- The data push stays BEFORE calendar ops (a closed phone must not lose data), so a flush that
  changes an event id makes a second Drive write.
- Event ids set by older versions stay; only new events use derived ids.
- `disconnectCalendar` / `resetCalendarSyncFields` are removed: clearing ids caused duplicates.
