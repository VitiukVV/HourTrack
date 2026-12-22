# Feature Specification: Debts for past months

**Feature Branch**: `feature/gap-analysis-fixes` · **Created**: 2026-12-22 · **Status**: Implemented

**Input**: product idea «Борги за всі місяці», `docs/audit/2026-12-22-gap-analysis.md`.

## User Scenarios & Testing

1. **Given** past months are not fully paid, **Then** Payments shows one line with their total; opening
   it lists each client with the owed months and amounts, oldest month first.
2. **When** the user taps a month, **Then** the page switches to it.
3. The current month is not a debt yet. With no debts the line is absent.
4. Archived cards count: money is owed regardless.

## Requirements

- **FR-001**: An amount owed is the same number the month's own row shows (rate history, adjustments,
  half-a-cent tolerance); one month's overpayment never reduces another month's debt.
- **FR-002**: View only. No balance is carried over (excluded by S27).
