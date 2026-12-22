# Feature Specification: Return a card's events to the calendar

**Feature Branch**: `feature/gap-analysis-fixes` · **Created**: 2026-12-22 · **Status**: Implemented

**Input**: product idea «Повернути події після розархівування», `docs/audit/2026-12-22-gap-analysis.md`.

## User Scenarios & Testing

1. **Given** a card taken out of the archive (archiving removed its events), **When** the user opens it,
   **Then** a button offers to return its events and says how many entries have none.
2. **When** they tap it, **Then** every entry of the card gets exactly one event; existing events are
   updated, not doubled. Repeating it is safe.
3. The button is absent when every entry has its event or is still waiting for one, and while the
   calendar is off or not allowed.

## Requirements

- **FR-001**: Never automatic: archiving by mistake and undoing it must not cost hundreds of calls.
- **FR-002**: Tapping it also brings back events the user removed in Google by hand. Such events alone do
  not make the button appear: the app does not know they are gone until it next updates them.
