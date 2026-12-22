# Feature Specification: A restore other devices cannot undo

**Feature Branch**: `feature/gap-analysis-fixes` · **Created**: 2026-12-22 · **Status**: Implemented

**Input**: finding №1 of `docs/audit/2026-12-22-gap-analysis.md`.

## User Scenarios & Testing (P1)

1. **Given** two synced devices, **When** A restores an older backup and B then syncs, **Then** both
   hold exactly the backup's rows: B's newer edits do not come back, and rows the backup lacks are
   gone on both.
2. **Given** B has an edit made before the restore and not uploaded, **When** it syncs, **Then** the
   restored version of that row wins. An edit made after the restore wins as usual.
3. **Given** entries with calendar events, **When** a backup is restored, **Then** the calendar
   follows: changed entries update their event, removed ones lose it, returned ones get it back,
   once each.
4. **Given** delete work still queued for an entry the backup brings back, **Then** it does not
   remove the entry's event later.

## Requirements

- **FR-001**: Every restored row counts as edited at the restore, later than anything this device knows.
- **FR-002**: Every synced row the backup lacks gets a tombstone at that moment.
- **FR-003**: Rows, tombstones, settings and queued calendar work change in one transaction.
- **FR-004**: Restored preferences reach the other devices; «calendar off» keeps its current value.
- **FR-005**: The page reload after a restore does not wait for calendar calls; they continue after it.
- **FR-006**: Work left in the queue by an earlier session runs after the next successful pull.

## Assumptions

- A row created on another device before the restore and never uploaded is unknown here, so it
  appears after that device syncs. Losing it would be worse.
