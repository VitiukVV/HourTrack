# Feature Specification: Month summary for a client

**Feature Branch**: `feature/gap-analysis-fixes` · **Created**: 2026-12-22 · **Status**: Implemented

**Input**: product idea «Підсумок місяця для клієнта», `docs/audit/2026-12-22-gap-analysis.md`.

## User Scenarios & Testing

1. **Given** a client worked for in the month, **When** the user taps «Summary for the client» in the
   Payments row, **Then** a ready text shows: the month, each day with its hours, the total hours and
   amount, and what was received and is left when part is paid.
2. The text can be edited before it goes out: shared through the system menu, or copied.
3. Closing the system menu is not an error. A failed copy or share says so.

## Requirements

- **FR-001**: Nothing private goes into the text: no card name (a personal label) and no entry notes.
- **FR-002**: The total is the row's expected amount, a hand-set one included.
- **FR-003**: The text is in the app's language. It is a message, not a table export (V2 #3 stands).
