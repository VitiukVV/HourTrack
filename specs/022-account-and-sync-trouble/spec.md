# Feature Specification: Whose data this is, and when it stops syncing

**Feature Branch**: `feature/gap-analysis-fixes` · **Created**: 2026-12-22 · **Status**: Implemented

**Input**: findings №10, 11, 14, 15 of `docs/audit/2026-12-22-gap-analysis.md`; the user's decision on
№10: "ask before signing in".

## User Scenarios & Testing

### US1 — Another Google account (P1)

1. **Given** the device holds account A's data, **When** the user signs in as B, **Then** nothing is
   stored or sent until they choose: replace the local data with B's, or cancel. The dialog names
   both accounts and the number of changes not uploaded yet.
2. **When** they cancel, **Then** local data and the previous session stay as they were.
3. **When** they replace, **Then** A's rows, tombstones, queue and calendar link are gone from the
   device before B's session starts; A's Drive is untouched. Language, theme and view stay.
4. **Given** the account cannot be verified (network), **Then** sign-in fails, and a renewed token is not
   used. A renewal that ends after the session changed is thrown away.
7. **When** another tab switches accounts, **Then** this one reloads.
5. **Given** a device from before this release, **Then** the signed-in account becomes the owner. If
   it was signed out at the update, the next account does: the previous one is not known.
6. **Given** the device holds no rows and no queued changes, **Then** the switch needs no question.

### US2 — Google ended the sign-in (P1)

1. **Given** Google refuses the renewal, **Then** the app stays open on local data; edits are kept and
   queued, calendar work included, and a banner offers «Sign in again».
2. **Then** no further renewal is attempted (no pop-ups) until the user signs in.
3. **When** they sign in again, **Then** the queue goes out and other devices' changes come in.
4. Only «Log out» leads to the sign-in page.

### US3 — A lasting sync failure (P2)

1. **Given** sync has failed for over a minute and nothing has synced for over an hour, **Then** a
   banner says so in words, with «Sign in again» when that can help, else «Try again».
   When the access token has expired and could not be renewed, one minute is enough.
2. A short failure, being offline, or a required update (which has its own message) shows no banner.

### US4 — Persistent storage (P3)

1. **When** a signed-in session starts, **Then** the app asks the browser to keep its data.
2. Settings → Data says whether the browser agreed.

## Requirements

- **FR-001**: The owner's email stays on the device; it is not part of the Drive snapshot.
- **FR-002**: Replacing takes the sync lock, so a running sync cannot write A's rows back.
