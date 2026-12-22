import Dexie, { type EntityTable } from 'dexie';

import {
  CARD_POSITION_SPACING,
  CORRECTED_SKY_BLUE,
  RETIRED_SKY_BLUE,
  compareCardIds,
} from './constants';
import { dbInterrupted } from './dbStatus';

import type {
  Card,
  Entry,
  MonthAdjustment,
  ShoppingItem,
  Payment,
  Reminder,
  Settings,
  Tombstone,
  TombstoneEntityType,
} from '@/shared/types';

/**
 * Dexie schema for HourTrack. v1 ships in S02; bump the version and add a
 * migration via `.upgrade()` for ANY structural change after S02 lands.
 *
 * Stores (per sprint spec):
 *
 *   cards       -- primary key `id`. Indexes: `name`, `isArchived`, `updatedAt`.
 *   entries     -- primary key `id`. Indexes: `cardId`, `date`, `syncStatus`,
 *                  `updatedAt`, compound `[cardId+date]` for fast day lookups.
 *   settings    -- primary key `key`. Holds a single row with key='current'.
 *   syncQueue   -- auto-increment `id`. Holds pending operations for S10. The
 *                  schema lives here from day 1 so we never need a Dexie
 *                  version bump just to introduce the queue.
 *
 * v2 (S09): adds `authTokens` store, holding a single row keyed `'current'`
 * that carries the Google access token, optional refresh token, expiry, and
 * cached user-profile fields. The migration is additive — existing v1 rows
 * are unchanged.
 *
 * S31 (Security L2 correction): tokens live in IndexedDB for STRUCTURED
 * storage, NOT for "XSS containment". IndexedDB gives NO XSS isolation over
 * localStorage — both are fully readable by same-origin JavaScript, so an
 * injected script could read either. The actual XSS mitigations are (1) a
 * strict CSP with no `script-src 'unsafe-inline'` (S29), (2) zero HTML-
 * injection sinks (no `dangerouslySetInnerHTML` / `innerHTML`), and (3)
 * short-lived (~1h) access tokens with no long-lived refresh-token grant at
 * runtime under GIS. See PROJECT_PLAN.md section 9.1.
 *
 * v3 (S10): adds `tombstones` store. Each row records that an entity was
 * deleted on this device — the SyncManager includes them in the next Drive
 * snapshot so other devices see the delete instead of treating the absence
 * as "not synced yet". Pruned after 30 days. v3 also extends Settings rows
 * (additive only — `deviceId`, `driveDataFileId`, `driveDataEtag` are
 * forward-compatible nullable fields with default `null` filled by the
 * upgrade callback).
 *
 * v4 (S13): extends Settings with `onboardingSeen: boolean` for the 3-step
 * onboarding tour gate. Additive only — the upgrade callback fills `false`
 * for any row that predates v4. No new stores; no index changes.
 *
 * v5 (S16): time-bound tracking lands. Card grows `defaultStartMinutes`,
 * Entry grows `startMinutes`, DriveSnapshot bumps to schemaVersion 2. Per
 * V2_FEATURE_PLAN decision #2 this is a DESTRUCTIVE migration — pre-v5
 * cards/entries cannot be back-filled with a meaningful start-time, so we
 * wipe them. See the inline comment on the `.version(5)` upgrade callback
 * for the full preserve/clear matrix and the rationale.
 *
 * v6 (S21): adds `monthlyTotal: number | null` to Card. Additive, non-
 * destructive — the upgrade callback backfills `monthlyTotal: null` on every
 * existing card row. RateType stays `'hourly'` / `'fixed'` for existing rows;
 * users opt into `'monthly'` explicitly by editing a card. DriveSnapshot
 * bumps to schemaVersion 3 in lockstep — see `validateSnapshot.ts` and
 * `backupService.ts` for the wire-side bump.
 *
 * v7 (S27): adds the `payments` store (per-card monthly paid/not-paid
 * ledger). Additive, non-destructive — a brand-new store needs no data
 * migration. Indexes: `cardId`, `period`, compound `[cardId+period]` (the
 * hot lookup for "this card's payments this month"), and `updatedAt` (Drive
 * LWW). DriveSnapshot bumps to schemaVersion 4 in lockstep — see
 * `validateSnapshot.ts` and `backupService.ts` for the wire-side bump.
 * Payment deletes ride the existing `tombstones` store with
 * `entityType: 'payment'` (no schema change to tombstones needed).
 *
 * v8 (S28): adds the `reminders` store (dated in-app + Calendar reminders).
 * Additive, non-destructive — a brand-new store needs no data migration.
 * Indexes: `dueDate` (the "due reminders as of now" scan), `doneAt` (open vs
 * done filter), and `updatedAt` (Drive LWW). DriveSnapshot bumps to
 * schemaVersion 5 in lockstep — see `validateSnapshot.ts` and
 * `backupService.ts` for the wire-side bump. Reminder deletes ride the
 * existing `tombstones` store with `entityType: 'reminder'` (no schema
 * change to tombstones needed).
 *
 * v10 (spec 011): adds the `monthAdjustments` store — a hand-set expected
 * amount per card+month on the Payments page. Additive, non-destructive.
 * Indexes: `cardId` (card hard-delete cascade), `period` (the Payments
 * month and the Reports month range) and `updatedAt` (Drive LWW).
 * DriveSnapshot bumps to schemaVersion 7 in lockstep. Resets ride the
 * `tombstones` store with `entityType: 'monthAdjustment'`.
 *
 * v11 (spec 015): adds the `shoppingItems` store — a house's shopping list.
 * Additive. Indexes: `cardId` (card hard-delete cascade) and `updatedAt`
 * (Drive LWW); the page reads the whole (small) table and derives the month
 * in memory. DriveSnapshot bumps to schemaVersion 8 in lockstep. Deletes ride
 * the `tombstones` store with `entityType: 'shoppingItem'`.
 */

/**
 * Row shape for the `settings` store. We persist `Settings` PLUS a `key`
 * primary key so Dexie can index it. There is exactly one row at all times,
 * with `key === 'current'`.
 */
export type SettingsRow = Settings & { key: 'current' };

/**
 * Row shape for the `syncQueue` store. Filled in by S10 SyncManager.
 *
 * `op` describes the kind of work to do:
 *   - `pushDataJson`         -- rebuild snapshot from Dexie + upload to Drive
 *                               `data.json`. Idempotent: multiple queued
 *                               pushes coalesce to a single Drive write.
 *   - `createCalendarEvent`  -- create a Google Calendar event for an entry
 *                               (S12). `entityId` is the entry id.
 *   - `updateCalendarEvent`  -- PATCH an existing Calendar event (S12).
 *                               `entityId` is the entry id.
 *   - `deleteCalendarEvent`  -- DELETE a Calendar event by `googleEventId`
 *                               (S12). The entry row has already been
 *                               removed from Dexie by the time this op
 *                               runs; `payload.googleEventId` carries the
 *                               event id captured at delete time.
 *   - `bulkUpdateCardEvents` -- PATCH every synced event belonging to a
 *                               card (S12). Triggered by card rename or
 *                               recolor. `entityId` is the card id.
 *
 * `entityType` + `entityId` carry the originating change (e.g. "card abc was
 * deleted"). The legacy `'create' | 'update' | 'delete'` shape is preserved
 * via the optional `mutation` field — readers should treat both the wide
 * `op` and `mutation` fields as informational metadata; the actual work is
 * driven by `op`.
 *
 * `payload` carries op-specific extras (e.g. the Google event id for
 * `deleteCalendarEvent`). Optional and untyped for forward-compatibility.
 * `nextAttemptAt` + `attempts` drive the retry scheduler.
 *
 * NB: extending the op union does NOT require a Dexie schema version bump.
 * The `op` column is indexed by name (not by value enum), and v3's
 * declaration `syncQueue: '++id, op, entityType, entityId, createdAt,
 * nextAttemptAt'` already accommodates any string value. S12 ships the new
 * ops without a v4 migration. (Historical note: the S10 follow-up flagged
 * "bump to v4" assuming the Entry fields needed extending — those fields
 * already exist in v3, so the migration is unnecessary. Documented in the
 * S12 journal entry.)
 */
export type SyncQueueOp =
  | 'pushDataJson'
  | 'createCalendarEvent'
  | 'updateCalendarEvent'
  | 'deleteCalendarEvent'
  | 'bulkUpdateCardEvents'
  // S28: reminder Calendar events. `createReminderEvent` / `updateReminderEvent`
  // carry the reminder id in `entityId`; `deleteReminderEvent` carries the
  // captured `payload.googleEventId` (the reminder row is gone/done by then).
  | 'createReminderEvent'
  | 'updateReminderEvent'
  | 'deleteReminderEvent';

export interface SyncQueueRow {
  id?: number;
  op: SyncQueueOp;
  /** Optional CRUD descriptor; informational only. */
  mutation?: 'create' | 'update' | 'delete';
  entityType?: 'card' | 'entry' | 'reminder';
  entityId?: string;
  /** Op-specific extras (e.g. `{ googleEventId: '...' }`). */
  payload?: Record<string, unknown>;
  createdAt: string;
  /** Number of failed attempts so far. Drives the backoff schedule. */
  attempts?: number;
  /** Epoch ms — operation is held back until `Date.now() >= nextAttemptAt`. */
  nextAttemptAt?: number;
  /** Last error message, kept for the dev-mode conflict / sync log. */
  lastError?: string | null;
}

/**
 * Row shape for the v3 `tombstones` store.
 *
 * One row per deleted entity. The `entityId` is the primary key so a
 * subsequent delete-of-the-same-id (rare but possible across restore flows)
 * idempotently overwrites the existing tombstone instead of duplicating it.
 */
export interface TombstoneRow extends Tombstone {
  // Mirror the public Tombstone shape; entityId is the Dexie primary key.
  entityId: string;
  entityType: TombstoneEntityType;
  deletedAt: string;
}

/**
 * Row shape for the v2 `authTokens` store (S09). A single row keyed
 * `'current'` carries the Google sign-in session (GIS token client). A second row,
 * `'owner'`, names the account the local data belongs to (`repos/dataOwner.ts`).
 *
 * `refreshToken` is `string | null`: the GIS token client issues none, so it
 * is normally null and silent re-auth via `prompt: 'none'` renews the access
 * token. If one is ever present it is stored here and used preferentially.
 *
 * `scope` is the space-separated string Google echoes back from the token
 * response. Surfaced in Settings -> About -> Granted scopes for transparency.
 */
export interface AuthTokensRow {
  key: 'current';
  accessToken: string;
  /** Epoch ms when `accessToken` expires. */
  accessTokenExpiresAt: number;
  refreshToken: string | null;
  /** OpenID Connect ID token (JWT). Used for silent re-auth `id_token_hint`. */
  idToken: string | null;
  /** Space-separated granted scopes echoed by Google. */
  scope: string;
  /** Cached user profile fields (filled after first `getUserInfo`). */
  email: string | null;
  name: string | null;
  picture: string | null;
  /** Spec 022 — Google refused the renewal; only a new sign-in helps. */
  signInLost?: boolean;
}

// The card rank / retired-colour constants and the id comparator live in
// `./constants` so the Drive snapshot upgrade can share them without pulling
// in Dexie; re-exported here because `from './schema'` is the established
// import path.
export {
  CARD_POSITION_SPACING,
  CORRECTED_SKY_BLUE,
  RETIRED_SKY_BLUE,
  compareCardIds,
} from './constants';

export class HourTrackDB extends Dexie {
  cards!: EntityTable<Card, 'id'>;
  entries!: EntityTable<Entry, 'id'>;
  settings!: EntityTable<SettingsRow, 'key'>;
  syncQueue!: EntityTable<SyncQueueRow, 'id'>;
  authTokens!: EntityTable<AuthTokensRow, 'key'>;
  tombstones!: EntityTable<TombstoneRow, 'entityId'>;
  payments!: EntityTable<Payment, 'id'>;
  reminders!: EntityTable<Reminder, 'id'>;
  monthAdjustments!: EntityTable<MonthAdjustment, 'id'>;
  shoppingItems!: EntityTable<ShoppingItem, 'id'>;

  constructor(name = 'hourtrack') {
    super(name);
    this.version(1).stores({
      cards: 'id, name, isArchived, updatedAt',
      entries: 'id, cardId, date, [cardId+date], syncStatus, updatedAt',
      settings: 'key',
      syncQueue: '++id, op, entityType, entityId, createdAt',
    });
    // v2 adds the `authTokens` store. The migration is additive — Dexie
    // implicitly carries v1 stores forward when `.stores({...})` re-declares
    // them with unchanged schemas. The `.upgrade()` callback is a no-op for
    // existing data but exists so future v3+ migrations have a hook point.
    this.version(2)
      .stores({
        cards: 'id, name, isArchived, updatedAt',
        entries: 'id, cardId, date, [cardId+date], syncStatus, updatedAt',
        settings: 'key',
        syncQueue: '++id, op, entityType, entityId, createdAt',
        authTokens: 'key',
      })
      .upgrade(async () => {
        // No data migration needed -- v2 only adds a new store. Hook is kept
        // so v3+ migrations can chain off it without a separate version bump.
      });
    // v3 (S10) adds the `tombstones` store and extends Settings with the
    // sync-bookkeeping fields. The Settings upgrade fills the new fields with
    // `null` for any row that predates v3.
    this.version(3)
      .stores({
        cards: 'id, name, isArchived, updatedAt',
        entries: 'id, cardId, date, [cardId+date], syncStatus, updatedAt',
        settings: 'key',
        syncQueue: '++id, op, entityType, entityId, createdAt, nextAttemptAt',
        authTokens: 'key',
        tombstones: 'entityId, entityType, deletedAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table<SettingsRow, 'key'>('settings')
          .toCollection()
          .modify((row) => {
            if (row.deviceId === undefined) row.deviceId = null;
            if (row.driveDataFileId === undefined) row.driveDataFileId = null;
            if (row.driveDataEtag === undefined) row.driveDataEtag = null;
          });
      });
    // v4 (S13): adds `onboardingSeen` to Settings. New users default to
    // `false` so the tour fires on first authed transition; legacy rows that
    // predate the field also default to `false`. The upgrade is intentionally
    // additive — no index changes, no new stores.
    this.version(4)
      .stores({
        cards: 'id, name, isArchived, updatedAt',
        entries: 'id, cardId, date, [cardId+date], syncStatus, updatedAt',
        settings: 'key',
        syncQueue: '++id, op, entityType, entityId, createdAt, nextAttemptAt',
        authTokens: 'key',
        tombstones: 'entityId, entityType, deletedAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table<SettingsRow, 'key'>('settings')
          .toCollection()
          .modify((row) => {
            if (row.onboardingSeen === undefined) row.onboardingSeen = false;
          });
      });
    // v5 (S16): time-bound tracking. **DESTRUCTIVE** migration — per
    // V2_FEATURE_PLAN decision #2 we deliberately drop legacy data because
    // there is no meaningful way to back-fill a start-of-day for pre-v5
    // entries (the v1 model was all-day events; there IS no original
    // start time to recover). Authorised by the project owner during V2
    // planning while the app is still pre-prod.
    //
    // CLEAR (wipe entirely):
    //   - `entries`   -- legacy rows have no `startMinutes`.
    //   - `cards`     -- legacy rows have no `defaultStartMinutes`.
    //   - `tombstones`-- they reference `entityId`s that we just wiped;
    //                    leaving them would propagate "ghost deletes" on
    //                    the next Drive snapshot push to any other device
    //                    using the same Google account.
    //   - `syncQueue` rows where `op` is one of the Calendar-flavored ops
    //     (`createCalendarEvent`, `updateCalendarEvent`,
    //     `deleteCalendarEvent`, `bulkUpdateCardEvents`) -- they reference
    //     entities that no longer exist; flushing them produces 404s
    //     against Google Calendar.
    //
    // PRESERVE:
    //   - `settings`  -- carries `deviceId`, `driveDataFileId`,
    //                    `driveDataEtag`, `onboardingSeen`, language/theme
    //                    prefs. None of these are tainted by the wipe.
    //   - `authTokens`-- the Google OAuth session is independent of the
    //                    data model.
    //   - `syncQueue` rows where `op === 'pushDataJson'` -- they're Drive
    //                    snapshot pushes and will simply push the (empty)
    //                    post-wipe state, which is the correct behavior.
    this.version(5)
      .stores({
        cards: 'id, name, isArchived, updatedAt',
        entries: 'id, cardId, date, [cardId+date], syncStatus, updatedAt',
        settings: 'key',
        syncQueue: '++id, op, entityType, entityId, createdAt, nextAttemptAt',
        authTokens: 'key',
        tombstones: 'entityId, entityType, deletedAt',
      })
      .upgrade(async (tx) => {
        await tx.table('entries').clear();
        await tx.table('cards').clear();
        await tx.table('tombstones').clear();
        // Selectively delete only the Calendar-flavored sync queue rows.
        // `pushDataJson` rows survive — they're idempotent snapshot pushes
        // that will harmlessly push the post-wipe state.
        const calendarOps: ReadonlyArray<string> = [
          'createCalendarEvent',
          'updateCalendarEvent',
          'deleteCalendarEvent',
          'bulkUpdateCardEvents',
        ];
        await tx
          .table('syncQueue')
          .filter((row: { op: string }) => calendarOps.includes(row.op))
          .delete();
      });
    // v6 (S21): adds `monthlyTotal: number | null` to Card. Additive,
    // non-destructive — the upgrade callback backfills `monthlyTotal: null`
    // on every existing card row. Existing rateType values ('hourly' /
    // 'fixed') are preserved; users opt into 'monthly' by editing a card.
    // No index changes, no new stores.
    this.version(6)
      .stores({
        cards: 'id, name, isArchived, updatedAt',
        entries: 'id, cardId, date, [cardId+date], syncStatus, updatedAt',
        settings: 'key',
        syncQueue: '++id, op, entityType, entityId, createdAt, nextAttemptAt',
        authTokens: 'key',
        tombstones: 'entityId, entityType, deletedAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table('cards')
          .toCollection()
          .modify((row: { monthlyTotal?: number | null }) => {
            if (row.monthlyTotal === undefined) row.monthlyTotal = null;
          });
      });
    // v7 (S27): adds the `payments` store. Additive, non-destructive — Dexie
    // creates the empty store; there is no data to migrate. The compound
    // `[cardId+period]` index powers the "this card's payments this month"
    // lookup; `updatedAt` feeds the Drive LWW merge; `period` powers the
    // page's month filter. All prior stores are re-declared unchanged so
    // Dexie carries them forward.
    this.version(7)
      .stores({
        cards: 'id, name, isArchived, updatedAt',
        entries: 'id, cardId, date, [cardId+date], syncStatus, updatedAt',
        settings: 'key',
        syncQueue: '++id, op, entityType, entityId, createdAt, nextAttemptAt',
        authTokens: 'key',
        tombstones: 'entityId, entityType, deletedAt',
        payments: 'id, cardId, period, [cardId+period], updatedAt',
      })
      .upgrade(async () => {
        // No data migration — v7 only adds the empty `payments` store.
      });
    // v8 (S28): adds the `reminders` store. Additive, non-destructive — Dexie
    // creates the empty store; there is no data to migrate. `dueDate` powers
    // the "due as of now" scan, `doneAt` the open/done filter, and `updatedAt`
    // feeds the Drive LWW merge. All prior stores are re-declared unchanged so
    // Dexie carries them forward.
    this.version(8)
      .stores({
        cards: 'id, name, isArchived, updatedAt',
        entries: 'id, cardId, date, [cardId+date], syncStatus, updatedAt',
        settings: 'key',
        syncQueue: '++id, op, entityType, entityId, createdAt, nextAttemptAt',
        authTokens: 'key',
        tombstones: 'entityId, entityType, deletedAt',
        payments: 'id, cardId, period, [cardId+period], updatedAt',
        reminders: 'id, dueDate, doneAt, updatedAt',
      })
      .upgrade(async () => {
        // No data migration — v8 only adds the empty `reminders` store.
      });
    // v9 (001-cards-order-colors): cards gain `position`, the user's own
    // ordering rank, and the retired sky-blue preset is corrected.
    //
    // `position` is NOT indexed. Every card query loads the whole (tiny) set
    // and sorts in memory, and an index on a value that changes on every drag
    // would cost writes for nothing.
    //
    // The backfill sorts by `id` on purpose. `db.cards…toArray()` returns
    // rows in primary-key order, so the id sort reproduces exactly the order
    // the app displayed before this version — the upgrade is invisible to the
    // user, which is the requirement (spec FR-008). Spacing of 1024 leaves
    // room for 19 midpoint inserts into any single gap (1024 halved 19 times
    // is just over the 1e-3 floor) before `reorderCard` renormalises.
    //
    // `#0284C7` → `#0C74B0` is the one deliberate colour change in this
    // feature: the old hex could not reach a 4.5:1 label contrast with either
    // label colour (spec FR-010a). Archived cards are migrated too, since
    // they reappear on restore.
    this.version(9)
      .stores({
        cards: 'id, name, isArchived, updatedAt',
        entries: 'id, cardId, date, [cardId+date], syncStatus, updatedAt',
        settings: 'key',
        syncQueue: '++id, op, entityType, entityId, createdAt, nextAttemptAt',
        authTokens: 'key',
        tombstones: 'entityId, entityType, deletedAt',
        payments: 'id, cardId, period, [cardId+period], updatedAt',
        reminders: 'id, dueDate, doneAt, updatedAt',
      })
      .upgrade(async (tx) => {
        const cards = await tx.table('cards').toArray();
        cards.sort((a, b) => compareCardIds(String(a.id), String(b.id)));
        // Per-row, and per-row tolerant. This is the first version in this
        // schema that rewrites user data rather than just adding a store, so
        // it is the first whose upgrade can fail on the contents of someone's
        // database — and a rejection here aborts the whole version
        // transaction, which rejects `db.open()`. That rejection is neither
        // 'versionchange' nor 'blocked', so `dbStatus` never fires and the
        // app renders an empty page that a reload cannot fix. One unstampable
        // row is not worth that: log it and carry on. A card left without a
        // rank still sorts deterministically (last) rather than wandering —
        // see `compareCardsForDisplay` — and `nextCardPosition` reports it.
        for (const [index, card] of cards.entries()) {
          try {
            await tx.table('cards').update(card.id, {
              position: index * CARD_POSITION_SPACING,
              ...(card.color === RETIRED_SKY_BLUE ? { color: CORRECTED_SKY_BLUE } : {}),
            });
          } catch (err) {
            console.error(`[db] v9 upgrade could not stamp card ${String(card.id)}:`, err);
          }
        }
      });
    // v10 (spec 011): adds the `monthAdjustments` store. Additive — Dexie
    // creates the empty store; all prior stores are re-declared unchanged.
    this.version(10).stores({
      cards: 'id, name, isArchived, updatedAt',
      entries: 'id, cardId, date, [cardId+date], syncStatus, updatedAt',
      settings: 'key',
      syncQueue: '++id, op, entityType, entityId, createdAt, nextAttemptAt',
      authTokens: 'key',
      tombstones: 'entityId, entityType, deletedAt',
      payments: 'id, cardId, period, [cardId+period], updatedAt',
      reminders: 'id, dueDate, doneAt, updatedAt',
      monthAdjustments: 'id, cardId, period, updatedAt',
    });
    // v11 (spec 015): adds the `shoppingItems` store. Additive.
    this.version(11).stores({
      cards: 'id, name, isArchived, updatedAt',
      entries: 'id, cardId, date, [cardId+date], syncStatus, updatedAt',
      settings: 'key',
      syncQueue: '++id, op, entityType, entityId, createdAt, nextAttemptAt',
      authTokens: 'key',
      tombstones: 'entityId, entityType, deletedAt',
      payments: 'id, cardId, period, [cardId+period], updatedAt',
      reminders: 'id, dueDate, doneAt, updatedAt',
      monthAdjustments: 'id, cardId, period, updatedAt',
      shoppingItems: 'id, cardId, updatedAt',
    });
  }
}

/** Shared singleton used by the web app at runtime. */
export const db = new HourTrackDB();

/**
 * Two tabs, two schema versions. Dexie reports it from both sides:
 *
 *   - `versionchange` — another tab started an upgrade, so THIS connection
 *     must close, otherwise it blocks that upgrade forever.
 *   - `blocked` — this tab wants to upgrade and an older tab is still holding
 *     the previous version open.
 *
 * Neither loses data and both are fixed by reloading, but without a handler
 * every query simply stops resolving and the app looks like it never booted.
 * `DbInterruptedScreen` says which one happened and offers the reload.
 */
db.on('versionchange', () => {
  dbInterrupted('versionchange');
  db.close();
});

db.on('blocked', () => {
  dbInterrupted('blocked');
});
