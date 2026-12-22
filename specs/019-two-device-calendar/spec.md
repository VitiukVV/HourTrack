# Feature Specification: Two devices, one calendar

**Feature Branch**: `feature/gap-analysis-fixes` · **Created**: 2026-12-22 · **Status**: Implemented

**Input**: findings №2, 4, 5 (protection only: the user has one calendar), 6, 9 and 12 of
`docs/audit/2026-12-22-gap-analysis.md`.

## User Scenarios & Testing

### US1 — A calendar bookkeeping write never undoes an edit (P1)

1. **Given** an entry edited on B at 10:00 (not uploaded), **When** A's calendar sync stamps the same
   entry at 10:05 and uploads, **Then** after B syncs both devices hold B's edit AND A's event id.
2. The same holds for reminders.

### US2 — One entry, one event (P1)

1. **Given** A created an entry and its event, **When** B pulls and edits it — whether or not B has
   learned the event id — **Then** the calendar holds one event, with B's values.
2. **Given** B does not know the calendar's id, **When** B deletes an entry, **Then** the event goes.
3. **Given** an insert whose answer was lost, **When** it is retried, **Then** no second event.
4. **Given** the calendar was deleted in Google, **When** both devices sync, **Then** one new calendar.
5. **Given** the calendar list cannot be read for now, **Then** no calendar is created; the op
   retries. **Given** Google refuses the list for lack of scope, **Then** the id known through
   Drive is used and a calendar is created only when there is none.
6. **Given** a device still points at a deleted and replaced calendar, **When** it edits or deletes
   an entry, **Then** the event in the replacement changes.

### US3 — Two tabs do not run the same queue twice (P2)

1. **Given** two tabs on one database, **When** both flush, **Then** each op reaches Google once.

### US4 — «Turn off» stays off (P1)

1. **Given** the calendar is turned off, **When** entries are added, edited or deleted, **Then**
   nothing is sent to Google Calendar, no error shows, and Drive sync goes on.
2. **When** it is turned on again (here or on another device), **Then** the changes made meanwhile
   reach the calendar, without duplicates.

## Requirements

- **FR-001**: Event id, sync status and sync error merge by their own time stamp, apart from the row.
- **FR-002**: A new event's id is derived from the entry/reminder id, so every device names the same event.
- **FR-003**: A learned or dropped event id is uploaded in the same flush, and survives a crash.
- **FR-004**: The calendar id travels through Drive to a device that has none or an older one; a
  missing id never replaces a known one.
- **FR-005**: Queue work is exclusive across tabs; without Web Locks support it works as before.
- **FR-006**: «Off» is a synced preference; event ids and the calendar id are kept; queued calendar
  work is held, not dropped.
- **FR-007**: Snapshot stays v8; rows and files without the new optional fields keep today's behaviour.

## Assumptions

- Google restores a deleted event when it is patched with `status: 'confirmed'`. If it answers
  404/410 instead, the event is inserted again under an id Google picks. Not checked live.
- `Reminder.notifiedAt` still counts as an edit; out of scope.
