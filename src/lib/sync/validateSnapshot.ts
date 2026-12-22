import { z } from 'zod';

import type { DriveSnapshot } from '@/shared/types';
import {
  MONTH_ADJUSTMENT_MAX,
  MONTH_PERIOD_RE,
  SHOPPING_TEXT_MAX,
  monthAdjustmentId,
} from '@/shared/utils';

import {
  CARD_POSITION_SPACING,
  CORRECTED_SKY_BLUE,
  RETIRED_SKY_BLUE,
  compareCardIds,
} from '@/lib/db/constants';

/**
 * Zod runtime validator for `DriveSnapshot`.
 *
 * Restore is destructive — we wipe local Dexie state and re-hydrate from the
 * snapshot. A malformed file (corrupted upload, wrong schemaVersion, future
 * shape we don't know how to read) MUST be rejected BEFORE the wipe. This
 * module is the gate.
 *
 * Design:
 * - Accepts the versions in `SUPPORTED_SNAPSHOT_VERSIONS` (below). Older
 *   snapshots are upgraded in-band and forward-only: e.g. every card gets
 *   `monthlyTotal: null` and a missing store array (`payments`, `reminders`, …)
 *   is backfilled to `[]` before zod validates, and the discriminator union
 *   tolerates the legacy 'hourly' / 'fixed' shape. v1
 *   snapshots (pre-S16) are rejected with the `versionMismatch` code so the
 *   Restore modal can surface a friendly "this backup is from an older app
 *   version" message. Per V2_FEATURE_PLAN decision #2 there is NO
 *   backward-compat path to v1; the user re-enters their data.
 * - For v2/v3 snapshots that pass the version gate, every card MUST have a
 *   valid `defaultStartMinutes` and every entry MUST have a valid
 *   `startMinutes` (both integers in `[0, 1439]`). Missing/invalid values
 *   surface the `missingTimeField` code — distinct from `versionMismatch`
 *   so the UI can render a different message ("snapshot is corrupted / from
 *   an unrecognised v2/v3 build").
 * - Lenient on optional fields (e.g. `tombstones`).
 * - Tolerant of unknown fields: `passthrough()` keeps unknown keys around
 *   so a snapshot written by a newer client with a forward-compatible
 *   extension still validates (extras are ignored).
 *
 * Error model: `safeParse` is used so callers receive a discriminated
 * union result rather than a thrown exception. The UI flattens issues into
 * a single human-readable line + reads `code` for branching copy.
 *
 * NOTE: We deliberately re-declare the zod shape rather than importing
 * `DriveSnapshot` and refining it — keeping the runtime check explicit
 * documents the on-disk format invariants and surfaces breaking changes
 * when a contributor edits `src/shared/types/snapshot.ts` without
 * also updating this file.
 */

/**
 * Stable, machine-readable error codes that the Restore modal branches on
 * to render the right friendly copy. Add new codes as new validation
 * branches are introduced; never change the spelling of an existing one.
 */
export type SnapshotValidationErrorCode =
  /** `schemaVersion` is not in `SUPPORTED_SNAPSHOT_VERSIONS` — old or unknown app version. */
  | 'versionMismatch'
  /** A v2 entry is missing `startMinutes` or a card is missing
   *  `defaultStartMinutes`. Indicates a corrupt or hand-edited file. */
  | 'missingTimeField'
  /** Any other zod parse failure (date format, enum, shape, etc.). */
  | 'malformed';

const rateShape = {
  rateType: z.enum(['hourly', 'fixed', 'monthly']),
  hourlyRate: z.number().nullable(),
  fixedTotal: z.number().nullable(),
  monthlyTotal: z.number().nullable(),
};

const cardSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    /**
     * 001-cards-order-colors: any `#RRGGBB`, not just the twelve presets —
     * the user can pick a custom colour. Tightened from a bare `z.string()`
     * at the same time, because every contrast calculation downstream
     * assumes the hex form.
     */
    color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, {
      message: 'card.color must be a #RRGGBB hex',
    }),
    /**
     * 001-cards-order-colors: the user's own card rank.
     *
     * `.finite()` is not decoration — `z.number()` accepts `Infinity`, and an
     * infinite rank makes `reorderCard`'s midpoint arithmetic and the whole
     * `(position, id)` comparator undefined. This is the one path into Dexie
     * that skips `assertCardShape` (`applySnapshot` writes cards with a raw
     * `bulkPut`), so it has to carry the same finiteness rule.
     *
     * Required, and safe to demand: `normaliseCardsForV6` below guarantees a
     * finite rank on every row before zod runs, whatever the input version.
     * Demanding it is what lets `parsed.data` be handed on as a
     * `DriveSnapshot`, whose `Card.position` is not optional.
     */
    position: z.number().finite(),
    defaultDurationMin: z.number().int().nonnegative(),
    /**
     * S16: required since v2. The `missingTimeField` branch below verifies
     * this AFTER the version gate so v1 inputs fail with `versionMismatch`
     * instead of leaking a confusing "missingTimeField" message.
     */
    defaultStartMinutes: z.number().int().min(0).max(1439),
    // S21: extend the rateType enum to include 'monthly'. v2 snapshots emit
    // only 'hourly' / 'fixed'; v3 may emit any of the three. The v2->v3
    // backfill (see `validateSnapshot`) injects `monthlyTotal: null` on every
    // card BEFORE validation runs, so the field is always present here.
    ...rateShape,
    /** Spec 021 — absent in files written before it. */
    previousRates: z
      .array(z.object({ ...rateShape, before: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
      .optional(),
    defaultNote: z.string().nullable(),
    isArchived: z.boolean(),
    archivedAt: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .passthrough();

const entrySchema = z
  .object({
    id: z.string().min(1),
    cardId: z.string().min(1),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, {
      message: 'entry.date must be YYYY-MM-DD',
    }),
    /** S16: required since v2. See note on `cardSchema.defaultStartMinutes`. */
    startMinutes: z.number().int().min(0).max(1439),
    durationMin: z.number().int().nonnegative(),
    useCustomPayment: z.boolean(),
    customPayment: z.number().nullable(),
    note: z.string().nullable(),
    googleEventId: z.string().nullable(),
    syncStatus: z.enum(['pending', 'synced', 'error']),
    syncError: z.string().nullable(),
    calendarStampedAt: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .passthrough();

const settingsSchema = z
  .object({
    language: z.enum(['uk', 'en', 'es']),
    theme: z.enum(['system', 'light', 'dark']),
    defaultView: z.enum(['month', 'week']),
    hourtrackCalendarId: z.string().nullable(),
    calendarIdStampedAt: z.string().optional(),
    calendarOff: z.boolean().optional(),
    autoBackupEnabled: z.boolean(),
    autoBackupIntervalDays: z.number().int().min(1).max(30),
    lastBackupAt: z.string().nullable(),
    lastSyncAt: z.string().nullable(),
    firstLoginAt: z.string().nullable(),
    deviceId: z.string().nullable(),
    driveDataFileId: z.string().nullable(),
    driveDataEtag: z.string().nullable(),
    // S13: optional because pre-S13 snapshots predate the field. Default
    // `false` filled by `applySnapshot` when the snapshot omits it (so the
    // onboarding gate can still fire on restore from an old backup).
    onboardingSeen: z.boolean().optional(),
  })
  .passthrough();

const tombstoneSchema = z
  .object({
    entityId: z.string().min(1),
    // S27: payment deletes ride the shared tombstone store. S28: reminders
    // too; spec 011: month-adjustment resets; spec 015: shopping items.
    entityType: z.enum(['card', 'entry', 'payment', 'reminder', 'monthAdjustment', 'shoppingItem']),
    deletedAt: z.string(),
  })
  .passthrough();

/**
 * S27 — payment row shape on the wire. `amount` must be a positive number;
 * `period` is `YYYY-MM`, `paidOn` is `YYYY-MM-DD`. `passthrough()` keeps
 * unknown keys so a newer client's forward-compatible extension still
 * validates.
 */
const paymentSchema = z
  .object({
    id: z.string().min(1),
    cardId: z.string().min(1),
    period: z.string().regex(/^\d{4}-\d{2}$/, { message: 'payment.period must be YYYY-MM' }),
    amount: z.number().positive(),
    paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, {
      message: 'payment.paidOn must be YYYY-MM-DD',
    }),
    note: z.string().nullable(),
    // 010: optional link to the cleaning it was recorded from.
    entryId: z.string().min(1).nullable().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .passthrough();

/**
 * S28 — reminder row shape on the wire. `dueDate` is `YYYY-MM-DD`, `dueMinutes`
 * an integer in `[0, 1439]`. `passthrough()` keeps unknown keys so a newer
 * client's forward-compatible extension still validates.
 */
const reminderSchema = z
  .object({
    id: z.string().min(1),
    text: z.string(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, {
      message: 'reminder.dueDate must be YYYY-MM-DD',
    }),
    dueMinutes: z.number().int().min(0).max(1439),
    doneAt: z.string().nullable(),
    googleEventId: z.string().nullable(),
    syncStatus: z.enum(['pending', 'synced', 'error']),
    syncError: z.string().nullable(),
    calendarStampedAt: z.string().optional(),
    notifiedAt: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .passthrough();

/**
 * Spec 011 — month-adjustment row shape on the wire: the same rules the repo
 * enforces on write (`id` is `cardId:period`, a real month, `0 ≤ amount ≤
 * MONTH_ADJUSTMENT_MAX`). A row breaking them can't have been written by the
 * app — a second id for the same month would make which amount shows depend
 * on row order, and «reset» could not remove it — so the file is reported
 * malformed rather than resolved arbitrarily.
 */
const monthAdjustmentSchema = z
  .object({
    id: z.string().min(1),
    cardId: z.string().min(1),
    period: z
      .string()
      .regex(MONTH_PERIOD_RE, { message: 'monthAdjustment.period must be YYYY-MM' }),
    amount: z.number().nonnegative().max(MONTH_ADJUSTMENT_MAX),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .passthrough()
  .refine((row) => row.id === monthAdjustmentId(row.cardId, row.period), {
    message: 'monthAdjustment.id must be cardId:period',
  });

/**
 * Spec 015 — shopping item shape on the wire: the rules the repo enforces on
 * write. `text` is trimmed before the length check, so whitespace padding
 * from an older or hand-edited file is cleaned rather than rejected.
 * `boughtAt` and `boughtPeriod` are set and cleared together — a row with
 * only one of them would be «bought» in no month at all.
 */
const shoppingItemSchema = z
  .object({
    id: z.string().min(1),
    cardId: z.string().min(1),
    text: z.string().trim().min(1).max(SHOPPING_TEXT_MAX),
    addedPeriod: z
      .string()
      .regex(MONTH_PERIOD_RE, { message: 'shoppingItem.addedPeriod must be YYYY-MM' }),
    boughtAt: z.string().nullable(),
    boughtPeriod: z
      .string()
      .regex(MONTH_PERIOD_RE, { message: 'shoppingItem.boughtPeriod must be YYYY-MM' })
      .nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .passthrough()
  .refine((row) => (row.boughtAt === null) === (row.boughtPeriod === null), {
    message: 'shoppingItem.boughtAt and boughtPeriod must be set together',
  });

/**
 * Every `schemaVersion` the restore pipeline can import, oldest first.
 *
 * This is the ONE place the supported range is written down. It is exported
 * because the UI needs it BEFORE a download: `RestoreModal` short-circuits a
 * foreign file to a friendly "version mismatch" screen using the stamped
 * `appProperties.schemaVersion`. That gate used to carry its own hardcoded
 * copy of the list, so every schema bump (S28's v5, then v6) quietly made the
 * app's own freshly-created backups unrestorable. The `schemaVersion` union in
 * `DriveSnapshotSchema` below must list exactly these values — the round-trip
 * test in `validateSnapshot.test.ts` fails if the two drift apart.
 */
export const SUPPORTED_SNAPSHOT_VERSIONS = [2, 3, 4, 5, 6, 7, 8] as const;

/**
 * The newest `schemaVersion` this build can read. A pulled `data.json` stamped
 * above it was written by a newer app (spec 016 FR-008, see
 * {@link RemoteSchemaNewerError}).
 */
export const SUPPORTED_SNAPSHOT_VERSION_MAX: number = Math.max(...SUPPORTED_SNAPSHOT_VERSIONS);

export const DriveSnapshotSchema = z
  .object({
    // Accepts schemaVersion 2 (S16) through 8 (015-shopping-list).
    // Older inputs are upgraded in-band by `validateSnapshot` (monthlyTotal
    // backfill, payments/reminders backfill, card position backfill + sky-blue
    // rewrite, monthAdjustments + shoppingItems backfill) BEFORE the zod parse
    // runs, so all inputs converge on the v8 shape at this point. v1 (pre-S16)
    // inputs are rejected at the `readSchemaVersion` gate before they reach here.
    schemaVersion: z.union(
      [
        z.literal(2),
        z.literal(3),
        z.literal(4),
        z.literal(5),
        z.literal(6),
        z.literal(7),
        z.literal(8),
      ],
      {
        error:
          'Unsupported snapshot schemaVersion. This backup was created by a different app version.',
      },
    ),
    exportedAt: z.string().min(1, 'exportedAt is required'),
    deviceId: z.string().min(1, 'deviceId is required'),
    settings: settingsSchema,
    cards: z.array(cardSchema),
    entries: z.array(entrySchema),
    payments: z.array(paymentSchema).optional(),
    reminders: z.array(reminderSchema).optional(),
    monthAdjustments: z.array(monthAdjustmentSchema).optional(),
    shoppingItems: z.array(shoppingItemSchema).optional(),
    tombstones: z.array(tombstoneSchema).optional(),
  })
  .passthrough();

export interface SnapshotValidationOk {
  ok: true;
  snapshot: DriveSnapshot;
}

export interface SnapshotValidationFail {
  ok: false;
  /** Stable error code for UI branching. See `SnapshotValidationErrorCode`. */
  code: SnapshotValidationErrorCode;
  /** Single human-readable error suitable for a toast or modal banner. */
  error: string;
  /** Zod issue list for diagnostics (logs / dev console). */
  issues: z.ZodIssue[];
}

export type SnapshotValidationResult = SnapshotValidationOk | SnapshotValidationFail;

/**
 * Pre-check the inbound value's `schemaVersion` BEFORE running the full
 * zod parse. This gives `versionMismatch` priority over any other zod
 * issue — without this guard, a v1 snapshot (which is also missing
 * `startMinutes` / `defaultStartMinutes`) would surface as
 * `missingTimeField`, which is confusing for the user. The v1 case is the
 * actionable "your backup is from an older app version" branch; surface
 * that copy first.
 */
function readSchemaVersion(input: unknown): number | undefined {
  if (input !== null && typeof input === 'object' && 'schemaVersion' in input) {
    const v = (input as { schemaVersion: unknown }).schemaVersion;
    return typeof v === 'number' ? v : undefined;
  }
  return undefined;
}

/**
 * Did the writer of this raw snapshot know about card ranks at all?
 *
 * Read from the RAW input, before the in-band upgrade stamps it v6. The merge
 * needs it: a pre-v6 file has no ranks, so the upgrade fabricates them, and a
 * fabricated rank must never outvote one the user actually chose (see
 * `MergeOptions.remoteRanksAreAuthoritative`).
 */
export function snapshotCarriesCardRanks(input: unknown): boolean {
  return (readSchemaVersion(input) ?? 0) >= 6;
}

/**
 * S21 — v2 -> v3 in-band upgrade. Clones the snapshot shallowly, sets
 * `schemaVersion: 3`, and backfills `monthlyTotal: null` on every card
 * row that is missing the field. Does NOT touch entries / settings /
 * tombstones (they're shape-stable across v2 and v3).
 *
 * Pure: the caller's input is never mutated.
 */
function upgradeSnapshotV2ToV3(input: unknown): unknown {
  if (input === null || typeof input !== 'object') return input;
  const obj = input as Record<string, unknown>;
  const cards = Array.isArray(obj.cards) ? obj.cards : [];
  const upgradedCards = cards.map((card) => {
    if (card === null || typeof card !== 'object') return card;
    const c = card as Record<string, unknown>;
    if ('monthlyTotal' in c) return c;
    return { ...c, monthlyTotal: null };
  });
  return { ...obj, schemaVersion: 3, cards: upgradedCards };
}

/**
 * S27 — v3 -> v4 in-band upgrade. Clones the snapshot shallowly, sets
 * `schemaVersion: 4`, and backfills `payments: []` when the field is absent
 * (v2/v3 snapshots predate the payments store). Forward-only, non-destructive
 * — every legacy snapshot restores with an empty payments ledger, matching the
 * S21 v2->v3 policy. Idempotent for v4 inputs (payments already present).
 *
 * Pure: the caller's input is never mutated.
 */
function upgradeSnapshotToV4(input: unknown): unknown {
  if (input === null || typeof input !== 'object') return input;
  const obj = input as Record<string, unknown>;
  const payments = Array.isArray(obj.payments) ? obj.payments : [];
  return { ...obj, schemaVersion: 4, payments };
}

/**
 * S28 — v4 -> v5 in-band upgrade. Clones the snapshot shallowly, sets
 * `schemaVersion: 5`, and backfills `reminders: []` when the field is absent
 * (v2/v3/v4 snapshots predate the reminders store). Forward-only,
 * non-destructive — every legacy snapshot restores with an empty reminders
 * list, matching the S27 v3->v4 policy. Idempotent for v5 inputs (reminders
 * already present).
 *
 * Pure: the caller's input is never mutated.
 */
function upgradeSnapshotToV5(input: unknown): unknown {
  if (input === null || typeof input !== 'object') return input;
  const obj = input as Record<string, unknown>;
  const reminders = Array.isArray(obj.reminders) ? obj.reminders : [];
  return { ...obj, schemaVersion: 5, reminders };
}

/**
 * The colour a card gets when its stored one cannot be read at all. A preset,
 * so it is a colour the user could have chosen, and visibly ordinary — the
 * point is that the card survives, not that the repair is invisible.
 */
const FALLBACK_CARD_COLOR = '#2563EB';

/**
 * 001-cards-order-colors — bring every card row up to the v6 rules.
 *
 * Runs for EVERY accepted input version, not just for an older file, because
 * a v6 file is not a guarantee of v6 data: `applySnapshot` writes cards with
 * a raw `bulkPut` that never runs `assertCardShape`, so a row that predates
 * this feature (every schema up to v5 validated `color` as a bare string) is
 * re-exported into a v6 file verbatim. Rejecting the file over it is not a
 * safety net — `validatePulledSnapshot` shares this validator, so one
 * unreadable colour would stop every pull, and the only device that could
 * write a clean file is the one whose push sits behind that failed merge.
 * The user would lose sync entirely over one field they cannot even see.
 *
 * So each row is repaired, never dropped, and each repair is deterministic:
 *
 *   1. `position` — a finite rank is kept verbatim; anything else (absent,
 *      `NaN`, `Infinity`) becomes `index * CARD_POSITION_SPACING` over the
 *      cards sorted by `id`. Sorting by `id` is not arbitrary: v5 clients
 *      rendered cards in Dexie primary-key order, so the `id` sort reproduces
 *      exactly the order the snapshot's author saw and the upgrade is
 *      invisible (spec FR-008). It also matches the Dexie v9 backfill's
 *      comparator, so a device that upgraded locally and a device that
 *      restored a backup land on identical ranks.
 *   2. `color` — the retired sky-blue preset `#0284C7` becomes `#0C74B0`
 *      (spec FR-010a, mirroring Dexie v9); a valid hex is upper-cased so the
 *      curated Calendar mapping keys still match; anything that is not a hex
 *      at all becomes `FALLBACK_CARD_COLOR` and is logged with its card id.
 *
 * A `cards` that is not an array is left exactly as it is, so zod reports the
 * truncated file instead of this function papering over it with `[]`.
 *
 * Pure: the caller's input is never mutated.
 */
function upgradeSnapshotToV6(input: unknown): unknown {
  if (input === null || typeof input !== 'object') return input;
  const obj = input as Record<string, unknown>;
  if (!Array.isArray(obj.cards)) return { ...obj, schemaVersion: 6 };
  const cards = obj.cards;
  const rows = cards.filter(
    (card): card is Record<string, unknown> => card !== null && typeof card === 'object',
  );
  const rank = new Map<unknown, number>();
  [...rows]
    .sort((a, b) => compareCardIds(String(a.id), String(b.id)))
    .forEach((card, index) => rank.set(card, index * CARD_POSITION_SPACING));

  const upgradedCards = cards.map((card) => {
    if (card === null || typeof card !== 'object') return card;
    const c = card as Record<string, unknown>;
    // `rank.get` cannot miss: the map is keyed by the very objects `rows`
    // collected, and `c` is one of them whenever it is an object.
    const position = Number.isFinite(c.position) ? c.position : rank.get(c);
    return { ...c, position, color: normaliseCardColor(c.color, c.id) };
  });
  return { ...obj, schemaVersion: 6, cards: upgradedCards };
}

/**
 * Spec 011 — v6 -> v7 in-band upgrade: sets `schemaVersion: 7` and backfills
 * `monthAdjustments: []` only when the key is ABSENT. Any other non-array is
 * left for zod to reject: a truncated v7 file must not restore as "no
 * adjustments" (replace mode would then wipe every one). Pure, idempotent.
 */
function upgradeSnapshotToV7(input: unknown): unknown {
  if (input === null || typeof input !== 'object') return input;
  const obj = input as Record<string, unknown>;
  const monthAdjustments = obj.monthAdjustments === undefined ? [] : obj.monthAdjustments;
  return { ...obj, schemaVersion: 7, monthAdjustments };
}

/**
 * Spec 015 — v7 -> v8 in-band upgrade: sets `schemaVersion: 8` and backfills
 * `shoppingItems: []` only when the key is ABSENT (same policy as v7). Any
 * other non-array — a truncated v8 file's `null` — is left for zod to
 * reject: backfilling it would read as "no items", and replace mode would then
 * wipe every one. Pure, idempotent.
 */
function upgradeSnapshotToV8(input: unknown): unknown {
  if (input === null || typeof input !== 'object') return input;
  const obj = input as Record<string, unknown>;
  const shoppingItems = obj.shoppingItems === undefined ? [] : obj.shoppingItems;
  return { ...obj, schemaVersion: 8, shoppingItems };
}

/** One card colour, brought to the v6 rules. See `upgradeSnapshotToV6`. */
function normaliseCardColor(color: unknown, cardId: unknown): unknown {
  if (typeof color === 'string') {
    const hex = color.toUpperCase();
    if (hex === RETIRED_SKY_BLUE.toUpperCase()) return CORRECTED_SKY_BLUE;
    if (/^#[0-9A-F]{6}$/.test(hex)) return hex;
  }
  // Not a hex at all — a named colour, a number, an absent field. Log the
  // value as JSON so the message says which of those it was.
  console.warn(
    `[validateSnapshot] card ${String(cardId)} has an unreadable colour ${JSON.stringify(color)} — using ${FALLBACK_CARD_COLOR}`,
  );
  return FALLBACK_CARD_COLOR;
}

/**
 * Validate an arbitrary JSON value as a `DriveSnapshot`. Returns a
 * discriminated union result; on failure, `code` lets the UI render
 * targeted copy and `error` carries a single line suitable for a toast.
 *
 * S21: v2 snapshots are upgraded in-band before validation — every card row
 * has `monthlyTotal: null` injected if missing, and `schemaVersion` is
 * coerced to `3`. v3 inputs flow through unchanged. v1 (pre-S16) inputs are
 * still hard-rejected with `versionMismatch`.
 */
export function validateSnapshot(input: unknown): SnapshotValidationResult {
  // Step 1: hard-fail anything that isn't v2, v3, or v4. We surface
  // `versionMismatch` even before zod parsing because a v1 snapshot would
  // ALSO fail the `startMinutes`/`defaultStartMinutes` shape checks below,
  // and `missingTimeField` would be the wrong story for the user.
  const version = readSchemaVersion(input);
  if (!(SUPPORTED_SNAPSHOT_VERSIONS as readonly unknown[]).includes(version)) {
    return {
      ok: false,
      code: 'versionMismatch',
      error:
        'Unsupported snapshot schemaVersion. This backup was created by a different app version.',
      issues: [],
    };
  }

  // Step 1b: in-band upgrade chain. We don't mutate the caller's input —
  // each step clones the top level. v2 -> v3 backfills `monthlyTotal: null`
  // on every card (S21); v3 -> v4 backfills `payments: []` (S27); v4 -> v5
  // backfills `reminders: []` (S28); v5 -> v6 backfills the card `position`
  // rank and rewrites the retired sky blue (001-cards-order-colors); v6 -> v7
  // backfills `monthAdjustments: []`; v7 -> v8 backfills `shoppingItems: []`
  // (spec 015). Running the chain from whatever the input version is
  // converges everything on the v8 shape so the downstream `DriveSnapshot`
  // consumer always sees the current format.
  let upgraded: unknown = input;
  if (version === 2) upgraded = upgradeSnapshotV2ToV3(upgraded);
  upgraded = upgradeSnapshotToV4(upgraded);
  upgraded = upgradeSnapshotToV5(upgraded);
  // Deliberately NOT gated on the version: a v6 stamp is not a guarantee of
  // v6 data (see `upgradeSnapshotToV6`), and refusing a whole file over one
  // repairable card field would wedge sync rather than protect it. A rank
  // that is present and finite is still kept verbatim, so a genuine v6 file
  // passes through untouched.
  upgraded = upgradeSnapshotToV6(upgraded);
  upgraded = upgradeSnapshotToV7(upgraded);
  upgraded = upgradeSnapshotToV8(upgraded);

  // Step 2: full zod parse.
  const parsed = DriveSnapshotSchema.safeParse(upgraded);
  if (parsed.success) {
    return { ok: true, snapshot: parsed.data as DriveSnapshot };
  }

  // Step 3: classify the failure. Any zod issue whose path lands on
  // `startMinutes` (entries) or `defaultStartMinutes` (cards) is a
  // missing-time-field problem; everything else is `malformed`.
  const isTimeFieldIssue = parsed.error.issues.some((iss) => {
    const path = iss.path.map(String);
    return path.includes('startMinutes') || path.includes('defaultStartMinutes');
  });
  const first = parsed.error.issues[0];
  const error = first
    ? `${first.path.length > 0 ? first.path.join('.') + ': ' : ''}${first.message}`
    : 'Invalid snapshot';
  return {
    ok: false,
    code: isTimeFieldIssue ? 'missingTimeField' : 'malformed',
    error,
    issues: parsed.error.issues,
  };
}

/**
 * Recoverable error thrown by {@link validatePulledSnapshot} when a snapshot
 * pulled from Drive fails shape / schemaVersion validation. The SyncManager /
 * bootstrap catch this like any other flush error: the push row is rescheduled
 * (retryable) and status goes to `error` — the pull is NOT applied and sync is
 * NOT permanently wedged (a subsequent, well-formed `data.json` recovers).
 */
export class InvalidSnapshotError extends Error {
  readonly code: SnapshotValidationErrorCode;
  constructor(code: SnapshotValidationErrorCode, message: string) {
    super(message);
    this.name = 'InvalidSnapshotError';
    this.code = code;
  }
}

/**
 * Thrown by {@link validatePulledSnapshot} when the pulled `data.json` was
 * written by a newer app (`schemaVersion` above
 * {@link SUPPORTED_SNAPSHOT_VERSION_MAX}). Not an `InvalidSnapshotError`: the
 * file is fine, this build is too old. The SyncManager stops uploading over it
 * until a supported file is read again (spec 016 FR-008). The restore path
 * (`validateSnapshot`) still reports such a backup as `versionMismatch`.
 */
export class RemoteSchemaNewerError extends Error {
  readonly remoteVersion: number;
  constructor(remoteVersion: number) {
    super(
      `Drive data.json has schemaVersion ${remoteVersion}; this app reads up to ${SUPPORTED_SNAPSHOT_VERSION_MAX}`,
    );
    this.name = 'RemoteSchemaNewerError';
    this.remoteVersion = remoteVersion;
  }
}

/**
 * S31 (UR-31-6): guard the pull path. A truncated / corrupt / `null`-array
 * `data.json` used to reach `lwwMerge` and throw a hard `TypeError`, which
 * wedged sync forever (412 push retries / bootstrap fails every boot with no
 * self-recovery). Validate the pulled snapshot with the SAME validator the
 * restore path uses BEFORE merging; on failure throw a recoverable
 * `InvalidSnapshotError` instead of crashing. On success returns the validated,
 * in-band-upgraded `DriveSnapshot` (missing arrays backfilled, schemaVersion
 * coerced) ready to merge.
 */
export function validatePulledSnapshot(input: unknown): DriveSnapshot {
  // Spec 016 FR-008: checked before zod — a newer file is not corrupt, and
  // the sync engine must react differently (stop uploading, ask for an update).
  const version = readSchemaVersion(input);
  if (version !== undefined && version > SUPPORTED_SNAPSHOT_VERSION_MAX) {
    throw new RemoteSchemaNewerError(version);
  }
  const result = validateSnapshot(input);
  if (!result.ok) {
    throw new InvalidSnapshotError(
      result.code,
      `Pulled Drive snapshot is invalid (${result.code}): ${result.error}`,
    );
  }
  return result.snapshot;
}
