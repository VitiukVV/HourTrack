# Feature Specification: Small money, entry and backup fixes

**Feature Branch**: `feature/gap-analysis-fixes` · **Created**: 2026-12-22 · **Status**: Implemented

**Input**: findings №7, 8, 13 and 16 of `docs/audit/2026-12-22-gap-analysis.md`.

## User Scenarios & Testing

### US1 — «Outstanding» never hides a debt (P1)

1. **Given** client A owes 100 € and paid 200 €, client B owes 100 € and paid nothing, **Then** the
   month's «Outstanding» is 100 €.
2. **Given** every client paid exactly or more, **Then** it is 0 €.

### US2 — A card always produces a usable entry (P1)

1. **Given** a new or edited card with no duration, **When** saved, **Then** the form shows the
   duration error and nothing is saved.
2. **Given** a start of 22:00 and a duration of 4 h, **When** saved, **Then** the form says the
   time runs past midnight.
3. **Given** a card saved earlier with such values, **When** the user taps a day (calendar, day
   picker or Day page), **Then** no entry is created and a message names the card to fix.
4. **Given** an old entry that cannot become a calendar event, **When** sync runs, **Then** it is
   not retried for ever, the entry explains what to change, and other entries sync normally.
   Correcting the entry syncs it.

### US3 — Regular backups are not pushed out by safety copies (P2)

1. **Given** 10 pre-restore copies, **When** a regular backup is made, **Then** the oldest copy by
   date is removed and the new backup stays.

## Requirements

- **FR-001**: Outstanding = Σ over clients of `max(expected − received, 0)`, in cents.
- **FR-002**: A card's default duration is 1..1440 min and start + duration ≤ 24:00.
- **FR-003**: Quick add refuses a card that breaks FR-002, with a localized message.
- **FR-004**: Loading, sync and restore of already stored cards that break FR-002 keep working.
- **FR-005**: An entry that cannot be a calendar event is a permanent, explained error, not a retry.
- **FR-006**: Backup rotation orders all copies by the time in their name; the picker still lists
  safety copies first.
- **FR-007**: `vite` and `cross-spawn` have no known critical advisory; README and constitution
  describe the project as it is.

## Assumptions

- Existing 0-minute entries are kept as they are; the user decides what to do with each.
- `happy-dom` 21 is a major bump and stays out (DEPENDENCY_POLICY: one PR per major).
