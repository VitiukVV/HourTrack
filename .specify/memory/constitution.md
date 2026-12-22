# HourTrack Constitution

## Core Principles

### I. Client-only, single user

No backend, accounts, teams or telemetry. All state lives in the browser (Dexie) and in the user's
own Google Drive and Calendar, with the narrowest scopes that work.

### II. User data is never lost silently

Every write, merge, restore and migration either keeps the user's edit or says that it could not.
A failure the user can act on is shown to them, not only logged.

### III. Local first

Every screen and action works offline. Sync is a queue that catches up; it never blocks the user.

### IV. Money and dates are exact

Amounts are rounded to cents at the ledger boundary, dates are local calendar days, and every page
derives the same figure from the same function.

### V. Tests first where data is at stake

A change to sync, merge, backup, migrations or earnings starts with a failing test. The gate is
`pnpm lint && pnpm typecheck && pnpm test`.

### VI. Three languages, plain words

User-visible text exists in en, uk and es with equal keys and describes what the user sees.

## Governance

A plan that breaks a principle says so and why. `CLAUDE.local.md` holds the workflow and release steps.

**Version**: 1.0.0 | **Ratified**: 2026-12-22 | **Last Amended**: 2026-12-22
