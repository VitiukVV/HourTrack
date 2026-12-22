# Feature Specification: Repeat last week

**Feature Branch**: `feature/gap-analysis-fixes` · **Created**: 2026-12-22 · **Status**: Implemented

**Input**: product idea «Повторити тиждень», `docs/audit/2026-12-22-gap-analysis.md`.

## User Scenarios & Testing

1. **Given** the calendar shows a week, **When** the user taps «Repeat last week», **Then** a list shows
   the entries of the week before it on their new dates, with time, duration, own payment and note.
   Nothing is saved yet.
2. **When** they confirm, **Then** the ticked entries are created, all or none, each on the same
   weekday, and go to Drive and the calendar like any new entry.
3. An entry whose client already has one on the new date is listed unticked, with a remark.
4. Archived cards, and old entries that can never become an event (no duration, past midnight), are
   left out. With nothing to repeat the dialog says so.

## Requirements

- **FR-001**: The copy keeps the time, duration, note and own payment; whether it was paid is not copied.
- **FR-002**: The list ignores the calendar's card filter; a repeated card becomes visible.
