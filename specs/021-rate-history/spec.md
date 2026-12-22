# Feature Specification: A new rate starts on a date

**Feature Branch**: `feature/gap-analysis-fixes` · **Created**: 2026-12-22 · **Status**: Implemented

**Input**: finding №3 of `docs/audit/2026-12-22-gap-analysis.md`; the user's decision: "the new rate
applies from a chosen date, the card shows the history".

## User Scenarios & Testing (P1)

1. **Given** a card at 12 EUR/h with old entries, **When** the user saves 15 EUR/h from 1 January,
   **Then** entries before that day still earn 12 and entries from it earn 15, on every screen.
2. **Given** a rate was mistyped, **When** the user ticks «Apply to all entries», **Then** every entry
   uses the new rate and the history is empty.
3. **Given** a monthly rate before or after the change, **Then** the new rate starts on the 1st of the
   chosen month, so a month never has two retainers. The form says so before saving.
4. **Given** a start date earlier than a past change, **Then** the new rate replaces the later ones;
   the form shows the resulting history before saving.
5. **Given** the rate type changes (hourly → monthly), **Then** old entries keep the old type too.
6. **Given** the card edit does not touch the rate, **Then** no date is asked and nothing changes.
7. **Given** entries with calendar events, **When** the rate changes, **Then** the amounts in their
   titles follow.

## Requirements

- **FR-001**: The card's own rate fields are its latest rate. `Card.previousRates` lists the earlier
  ones, oldest first, each with the day it stopped applying (`before`, exclusive).
- **FR-002**: Every amount is calculated at the rate in effect on the entry's date.
- **FR-003**: A start date in the future is allowed.
- **FR-004**: The field is optional in the snapshot. No snapshot version change: older builds pass
  unknown card fields through, so nothing is lost, but they show old entries at the new rate until
  they update.
- **FR-005**: Amounts agreed for a month (spec 011) and custom payments are unaffected.
