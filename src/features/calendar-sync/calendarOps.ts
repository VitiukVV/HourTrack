import type { Card, Entry } from '@/shared/types';
import type { CalendarLink } from '@/lib/sync/calendarLink';

import {
  db as defaultDb,
  getCardById,
  getEntriesByCardId,
  getReminderById,
  stampCalendarLink,
  type HourTrackDB,
  getSettings,
} from '@/lib/db';
import {
  CalendarApiError,
  CalendarNotFoundError,
  calendarExists,
  deleteEvent,
  insertEvent,
  patchEvent,
  type CalendarEventInput,
  type CalendarEventResponse,
} from '@/lib/google/calendar';

import { buildEvent, ENTRY_NOT_SYNCABLE, UnsyncableEntryError } from './buildEvent';
import { buildReminderEvent } from './buildReminderEvent';
import { calendarEventIdFor } from './calendarEventId';
import { ensureCalendar, findCalendar } from './ensureCalendar';

/**
 * Calendar operation handlers consumed by the SyncManager.
 *
 * Each handler is async + idempotent, takes the same options bag
 * (`accessToken`, `database`, `fetchImpl`), and is responsible for:
 *   - resolving the HourTrack calendar id (via `ensureCalendar`)
 *   - mapping the queued op into one or more Calendar API calls
 *   - persisting `syncStatus` / `syncError` / `googleEventId` back to Dexie
 *
 * Concurrency on bulk ops uses a small (3-in-flight) Promise pool — Calendar
 * API's published per-user QPS is ~5 (well below the project-wide quota).
 * Three concurrent requests stays comfortably under that envelope while
 * still completing a 50-event bulk PATCH in ~17 batches instead of 50.
 *
 * Error policy:
 *   - `CalendarNotFoundError` on a 404/410 from `insertEvent` indicates the
 *     calendar itself was deleted Google-side. The handler re-runs
 *     `ensureCalendar({ forceRecreate: true })` and retries the insert
 *     ONCE. A second failure surfaces to the SyncManager as a retryable
 *     error.
 *   - `CalendarNotFoundError` from `patchEvent` / `deleteEvent` is treated
 *     as "the event is already gone" — the handler marks the entry's
 *     `googleEventId = null` (PATCH path only — if the event was deleted
 *     externally, we drop the local id so the next mutation re-creates the
 *     event) and resolves successfully.
 *   - 409 on an insert means the event already exists (made by another device,
 *     or by an attempt whose answer was lost): it is updated and adopted.
 *   - All other errors propagate; SyncManager applies the standard backoff
 *     policy.
 */

export interface CalendarOpOptions {
  accessToken: string;
  database?: HourTrackDB;
  fetchImpl?: typeof fetch;
  /** An entry or reminder gained or lost its event id: Drive needs a new upload. */
  onEventIdChange?: () => void;
}

/**
 * Bound payloads stored in `SyncQueueRow.payload` for the new calendar ops.
 * These shapes are validated by the SyncManager dispatch layer; the handlers
 * assume well-formed input.
 */
export interface DeleteCalendarEventPayload {
  googleEventId: string;
}

export interface BulkUpdateCardEventsPayload {
  cardId: string;
}

const BULK_CONCURRENCY = 3 as const;

async function withDb<T>(opts: CalendarOpOptions, fn: (db: HourTrackDB) => Promise<T>): Promise<T> {
  return fn(opts.database ?? defaultDb);
}

/**
 * Record a calendar call's outcome on an entry or reminder. A row deleted
 * between the call and this stamp is skipped; its tombstone and its own delete
 * op cover it.
 */
async function stamp(
  db: HourTrackDB,
  store: 'entries' | 'reminders',
  rowId: string,
  patch: Parameters<typeof stampCalendarLink>[3],
  opts: CalendarOpOptions,
): Promise<void> {
  if (await stampCalendarLink(db, store, rowId, patch)) opts.onEventIdChange?.();
}

/**
 * Insert an event under the id derived from its row. When that id is taken the
 * event is ours: update it, bringing it back if it had been deleted.
 */
async function insertOrAdopt(
  calendarId: string,
  rowId: string,
  payload: CalendarEventInput,
  opts: CalendarOpOptions,
): Promise<CalendarEventResponse> {
  const api = { accessToken: opts.accessToken, fetchImpl: opts.fetchImpl };
  const id = calendarEventIdFor(rowId);
  try {
    return await insertEvent(calendarId, { ...payload, id }, api);
  } catch (err) {
    if (!id || !(err instanceof CalendarApiError) || err.status !== 409) throw err;
  }
  try {
    return await patchEvent(calendarId, id, { ...payload, status: 'confirmed' }, api);
  } catch (err) {
    if (!(err instanceof CalendarNotFoundError)) throw err;
    // Google keeps the deleted event's id but will not restore it.
    return insertEvent(calendarId, payload, api);
  }
}

/**
 * Run an `insertEvent` call, recovering from `CalendarNotFoundError` (which
 * means the calendar itself was deleted) by recreating the calendar and
 * retrying ONCE.
 */
async function insertEventWithRecovery(
  calendarId: string,
  rowId: string,
  payload: CalendarEventInput,
  opts: CalendarOpOptions,
): Promise<CalendarEventResponse> {
  try {
    return await insertOrAdopt(calendarId, rowId, payload, opts);
  } catch (err) {
    if (!(err instanceof CalendarNotFoundError)) throw err;
    // The calendar itself was deleted Google-side. Replace it, then retry the
    // insert exactly once.
    const recovered = await ensureCalendar({ ...opts, forceRecreate: true });
    return insertOrAdopt(recovered.calendarId, rowId, payload, opts);
  }
}

/**
 * Whether an event Google does not find should be added again. Not when the
 * user removed it there by hand: only when the row's last call failed, or when
 * its link is older than the calendar, i.e. the event went down with the
 * calendar this one replaced (spec 019).
 */
async function shouldReplaceEvent(db: HourTrackDB, row: CalendarLink): Promise<boolean> {
  const { calendarIdStampedAt } = (await getSettings(db)) ?? {};
  return row.syncStatus === 'error' || (row.calendarStampedAt ?? '') < (calendarIdStampedAt ?? '');
}

/**
 * Update a known event. A 404 may mean this device still points at a calendar
 * that was deleted and replaced (spec 019): then update the event in the
 * replacement, or add it there. Returns the event's id. Throws
 * `CalendarNotFoundError` when only the event is gone — unless `mustExist`, or
 * `shouldReplaceEvent`, says to add it again.
 */
async function patchEventWithRecovery(
  calendarId: string,
  eventId: string,
  row: CalendarLink & { id: string },
  payload: CalendarEventInput,
  opts: CalendarOpOptions & { database: HourTrackDB },
  mustExist: boolean,
): Promise<string> {
  const api = { accessToken: opts.accessToken, fetchImpl: opts.fetchImpl };
  try {
    await patchEvent(calendarId, eventId, payload, api);
    return eventId;
  } catch (err) {
    if (!(err instanceof CalendarNotFoundError)) throw err;
    if (await calendarExists(calendarId, api)) {
      if (!mustExist && !(await shouldReplaceEvent(opts.database, row))) throw err;
      return (await insertOrAdopt(calendarId, row.id, payload, opts)).id;
    }
  }
  const replacement = (await ensureCalendar({ ...opts, forceRecreate: true })).calendarId;
  try {
    await patchEvent(replacement, eventId, payload, api);
    return eventId;
  } catch (err) {
    if (!(err instanceof CalendarNotFoundError)) throw err;
    return (await insertOrAdopt(replacement, row.id, payload, opts)).id;
  }
}

/**
 * Build event payload for the given entry. Returns null when the entry was
 * deleted or its card was hard-deleted — caller treats both as "skip".
 */
async function resolveEventInputs(
  db: HourTrackDB,
  entryId: string,
): Promise<{ entry: Entry; card: Card; allCardEntries: Entry[] } | null> {
  const entry = await db.entries.get(entryId);
  if (!entry) return null;
  const card = await getCardById(db, entry.cardId);
  if (!card) return null;
  const allCardEntries = await getEntriesByCardId(db, card.id);
  return { entry, card, allCardEntries };
}

/** `buildEvent`, leaving a user-readable error on an entry that cannot become an event. */
async function buildEventOrStamp(
  db: HourTrackDB,
  entry: Entry,
  card: Card,
  allCardEntries: Entry[],
  opts: CalendarOpOptions,
): Promise<CalendarEventInput> {
  try {
    return buildEvent(entry, card, allCardEntries);
  } catch (err) {
    if (err instanceof UnsyncableEntryError) {
      await stamp(
        db,
        'entries',
        entry.id,
        { syncStatus: 'error', syncError: ENTRY_NOT_SYNCABLE },
        opts,
      );
    }
    throw err;
  }
}

/**
 * Create a Calendar event for an entry. Stamps `googleEventId` + flips
 * `syncStatus` to `'synced'` (or `'error'` on failure).
 */
export async function handleCreateCalendarEvent(
  entryId: string,
  opts: CalendarOpOptions,
): Promise<void> {
  return withDb(opts, async (db) => {
    const inputs = await resolveEventInputs(db, entryId);
    if (!inputs) return; // entry/card gone — nothing to sync

    const { entry, card, allCardEntries } = inputs;
    // S31 (UR-31-3): the sync queue is at-least-once — a crash between
    // the stamp and `deleteSyncQueueRow` re-dispatches this create. If the
    // entry already carries a `googleEventId`, an unconditional insert would
    // create a DUPLICATE event and overwrite the id, orphaning the first.
    // Delegate to the update handler (PATCH) instead — the mirror of the update
    // handler's no-id→create fallback. `mustExist`: a create asks for an event,
    // and the id may be a dead one another device still had (spec 020).
    if (entry.googleEventId) {
      await handleUpdateCalendarEvent(entryId, opts, true);
      return;
    }
    const payload = await buildEventOrStamp(db, entry, card, allCardEntries, opts);

    const ensured = await ensureCalendar({
      accessToken: opts.accessToken,
      database: db,
      fetchImpl: opts.fetchImpl,
    });

    try {
      const event = await insertEventWithRecovery(ensured.calendarId, entryId, payload, {
        ...opts,
        database: db,
      });
      await stamp(
        db,
        'entries',
        entryId,
        {
          googleEventId: event.id,
          syncStatus: 'synced',
          syncError: null,
        },
        opts,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await stamp(db, 'entries', entryId, { syncStatus: 'error', syncError: msg }, opts);
      throw err;
    }
  });
}

/**
 * Update an existing Calendar event for an entry. If the entry has no
 * `googleEventId` yet (e.g. an offline edit before the original create
 * synced), fall through to `handleCreateCalendarEvent` so the user's edit
 * still propagates.
 */
export async function handleUpdateCalendarEvent(
  entryId: string,
  opts: CalendarOpOptions,
  mustExist = false,
): Promise<void> {
  return withDb(opts, async (db) => {
    const inputs = await resolveEventInputs(db, entryId);
    if (!inputs) return;

    const { entry, card, allCardEntries } = inputs;
    if (!entry.googleEventId) {
      // No remote event yet — convert update into create.
      await handleCreateCalendarEvent(entryId, opts);
      return;
    }
    const payload = await buildEventOrStamp(db, entry, card, allCardEntries, opts);

    const ensured = await ensureCalendar({
      accessToken: opts.accessToken,
      database: db,
      fetchImpl: opts.fetchImpl,
    });

    try {
      const googleEventId = await patchEventWithRecovery(
        ensured.calendarId,
        entry.googleEventId,
        entry,
        payload,
        { ...opts, database: db },
        mustExist,
      );
      await stamp(
        db,
        'entries',
        entryId,
        { googleEventId, syncStatus: 'synced', syncError: null },
        opts,
      );
    } catch (err) {
      if (err instanceof CalendarNotFoundError) {
        // Event was deleted externally. Drop the stale id; the next user
        // edit will re-create. We do NOT auto-recreate here because the
        // user may have explicitly deleted the event in Google Calendar
        // — surfacing as "synced" with id=null avoids resurrecting it.
        await stamp(
          db,
          'entries',
          entryId,
          {
            googleEventId: null,
            syncStatus: 'synced',
            syncError: null,
          },
          opts,
        );
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      await stamp(db, 'entries', entryId, { syncStatus: 'error', syncError: msg }, opts);
      throw err;
    }
  });
}

/**
 * Delete a Calendar event by id. The caller has ALREADY removed the entry
 * row from Dexie (see `useEntries.ts` delete flow) and written a tombstone
 * — this handler only owns the remote-event cascade.
 *
 * Failure here is non-blocking for the user: the entry is gone locally, the
 * tombstone propagates the delete to other devices via Drive sync, and the
 * SyncManager retries this op until the remote event is also gone (or
 * Google says it's already gone, which counts as success — idempotent).
 */
export async function handleDeleteCalendarEvent(
  googleEventId: string,
  opts: CalendarOpOptions,
): Promise<void> {
  return withDb(opts, async (db) => {
    // Looked up when this device does not know it (another device made the
    // event), but never created: without a calendar there is no event.
    const calendarId = await findCalendar({ ...opts, database: db });
    if (!calendarId) return;
    // CalendarNotFoundError is already mapped to a clean resolve inside
    // `deleteEvent` itself; any other error bubbles up to SyncManager retry.
    const api = { accessToken: opts.accessToken, fetchImpl: opts.fetchImpl };
    if (await deleteEvent(calendarId, googleEventId, api)) return;
    // Already gone — or in the calendar that replaced this one.
    if (await calendarExists(calendarId, api)) return;
    const replacement = await findCalendar({ ...opts, database: db, forceRecreate: true });
    if (replacement) await deleteEvent(replacement, googleEventId, api);
  });
}

/**
 * Bulk-PATCH every synced event belonging to a card. Used when the card's
 * name or color changes — the event title and colorId must follow.
 *
 * Iterates the card's entries with a 3-in-flight concurrency pool. Per-entry
 * errors are collected; if ANY entry fails, the handler throws the first
 * error so SyncManager retries the whole op. Successfully-patched entries
 * are already stamped `synced` so the retry is largely a no-op for them.
 *
 * The optional `onProgress` callback receives `(done, total)` after each
 * entry — wired by the future `CalendarSection` "Re-sync all entries"
 * progress modal. SyncManager-driven calls pass undefined.
 */
export interface BulkOpOptions {
  /** Spec 026 — also give an event to entries that have none. */
  recreateMissing?: boolean;
  onProgress?: (done: number, total: number) => void;
}

export async function handleBulkUpdateCardEvents(
  cardId: string,
  opts: CalendarOpOptions & BulkOpOptions,
): Promise<void> {
  return withDb(opts, async (db) => {
    const card = await getCardById(db, cardId);
    if (!card) return; // Card was hard-deleted; tombstone handles cascade.
    const entries = await getEntriesByCardId(db, cardId);
    const recreateMissing = opts.recreateMissing === true && !card.isArchived;
    const targets = entries.filter((e) => recreateMissing || e.googleEventId != null);
    if (targets.length === 0) {
      opts.onProgress?.(0, 0);
      return;
    }

    // Branch on archive status:
    //   - active card  → PATCH every event so the new title/color renders
    //   - archived card → DELETE every event (cascade-on-archive per
    //     PROJECT_PLAN §3 "Card deletion: Soft delete" + spec Notes #6:
    //     "cascade delete is one-way (app → Calendar)").
    // The handler stays one op (not two) because Drive + Calendar must
    // converge regardless of the trigger; the user perceives one action.
    const mode: 'patch' | 'delete' = card.isArchived ? 'delete' : 'patch';

    // For delete-mode we do NOT need ensureCalendar to create a fresh
    // calendar — if the user never had one, there's nothing to delete.
    let calendarId: string;
    if (mode === 'delete') {
      const found = await findCalendar({ ...opts, database: db });
      if (!found) {
        // No remote calendar exists → nothing to clean up. Drop the locally
        // stored googleEventIds so a future restore-from-archive starts
        // fresh.
        for (const entry of targets) {
          await stamp(
            db,
            'entries',
            entry.id,
            {
              googleEventId: null,
              syncStatus: 'synced',
              syncError: null,
            },
            opts,
          );
        }
        opts.onProgress?.(targets.length, targets.length);
        return;
      }
      calendarId = found;
    } else {
      const ensured = await ensureCalendar({
        accessToken: opts.accessToken,
        database: db,
        fetchImpl: opts.fetchImpl,
      });
      calendarId = ensured.calendarId;
    }

    // One check for the whole card, so its events are not all reported missing
    // when it is the calendar that was deleted (spec 019).
    const api = { accessToken: opts.accessToken, fetchImpl: opts.fetchImpl };
    const replaced = !(await calendarExists(calendarId, api));
    if (replaced) {
      const lookup = { ...opts, database: db, forceRecreate: true };
      calendarId =
        mode === 'patch'
          ? (await ensureCalendar(lookup)).calendarId
          : ((await findCalendar(lookup)) ?? calendarId);
    }

    let cursor = 0;
    let done = 0;
    let firstError: unknown = null;

    const runOne = async (entry: Entry): Promise<void> => {
      try {
        if (mode === 'patch') {
          const payload = buildEvent(entry, card, entries);
          let googleEventId = entry.googleEventId;
          try {
            if (googleEventId === null) throw new CalendarNotFoundError(404);
            await patchEvent(calendarId, googleEventId, payload, api);
          } catch (err) {
            // The old calendar took its events with it: add them to the new one.
            if (!(err instanceof CalendarNotFoundError)) throw err;
            if (!recreateMissing && !replaced && !(await shouldReplaceEvent(db, entry))) throw err;
            googleEventId = (await insertOrAdopt(calendarId, entry.id, payload, opts)).id;
          }
          await stamp(
            db,
            'entries',
            entry.id,
            { googleEventId, syncStatus: 'synced', syncError: null },
            opts,
          );
        } else {
          await deleteEvent(calendarId, entry.googleEventId!, {
            accessToken: opts.accessToken,
            fetchImpl: opts.fetchImpl,
          });
          // After delete succeeds, drop the local id so restore-from-
          // archive doesn't try to patch a non-existent event.
          await stamp(
            db,
            'entries',
            entry.id,
            {
              googleEventId: null,
              syncStatus: 'synced',
              syncError: null,
            },
            opts,
          );
        }
      } catch (err) {
        if (err instanceof CalendarNotFoundError) {
          // Event vanished externally — drop the id but don't fail the bulk.
          await stamp(
            db,
            'entries',
            entry.id,
            {
              googleEventId: null,
              syncStatus: 'synced',
              syncError: null,
            },
            opts,
          );
          return;
        }
        if (err instanceof UnsyncableEntryError) {
          // Retrying the whole card cannot help this one entry.
          await stamp(
            db,
            'entries',
            entry.id,
            { syncStatus: 'error', syncError: ENTRY_NOT_SYNCABLE },
            opts,
          );
          return;
        }
        const msg = err instanceof Error ? err.message : String(err);
        await stamp(db, 'entries', entry.id, { syncStatus: 'error', syncError: msg }, opts);
        if (!firstError) firstError = err;
      } finally {
        done += 1;
        opts.onProgress?.(done, targets.length);
      }
    };

    // Three workers pull from a shared cursor. When the cursor reaches the
    // end, each worker exits, and `Promise.all` resolves once all three are
    // done. This is the simplest concurrency-limited pool that doesn't pull
    // in a dependency.
    const workers: Promise<void>[] = [];
    const N = Math.min(BULK_CONCURRENCY, targets.length);
    for (let i = 0; i < N; i += 1) {
      workers.push(
        (async () => {
          while (cursor < targets.length) {
            const idx = cursor;
            cursor += 1;
            await runOne(targets[idx]!);
          }
        })(),
      );
    }
    await Promise.all(workers);
    if (firstError) throw firstError;
  });
}

// ---------------------------------------------------------------------------
// Reminder calendar ops (S28)
// ---------------------------------------------------------------------------

/**
 * Create a Calendar event for a reminder. Stamps `googleEventId` + flips
 * `syncStatus` to `'synced'` (or `'error'` on failure). Mirrors
 * `handleCreateCalendarEvent` but uses `buildReminderEvent`.
 */
export async function handleCreateReminderEvent(
  reminderId: string,
  opts: CalendarOpOptions,
): Promise<void> {
  return withDb(opts, async (db) => {
    const reminder = await getReminderById(db, reminderId);
    if (!reminder) return; // reminder gone — nothing to sync
    // A done reminder that synced its delete before this create drained: the
    // create is stale, skip it (the delete op — enqueued after — will clean up
    // if an event id ever lands). Guard keeps us from resurrecting an event
    // the user already dismissed.
    if (reminder.doneAt !== null) return;
    // S31 (UR-31-3): idempotent create — a re-dispatched create for a reminder
    // that already has a `googleEventId` PATCHes instead of inserting, so a
    // crash-retry can't produce a duplicate event. Mirrors the entry handler.
    if (reminder.googleEventId) {
      await handleUpdateReminderEvent(reminderId, opts, true);
      return;
    }

    const payload = buildReminderEvent(reminder);
    const ensured = await ensureCalendar({
      accessToken: opts.accessToken,
      database: db,
      fetchImpl: opts.fetchImpl,
    });

    try {
      const event = await insertEventWithRecovery(ensured.calendarId, reminderId, payload, {
        ...opts,
        database: db,
      });
      await stamp(
        db,
        'reminders',
        reminderId,
        {
          googleEventId: event.id,
          syncStatus: 'synced',
          syncError: null,
        },
        opts,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await stamp(db, 'reminders', reminderId, { syncStatus: 'error', syncError: msg }, opts);
      throw err;
    }
  });
}

/**
 * Update an existing Calendar event for a reminder (text/date/time edit). If
 * the reminder has no `googleEventId` yet (offline edit before the create
 * synced), fall through to a create so the edit still propagates. Mirrors
 * `handleUpdateCalendarEvent`.
 */
export async function handleUpdateReminderEvent(
  reminderId: string,
  opts: CalendarOpOptions,
  mustExist = false,
): Promise<void> {
  return withDb(opts, async (db) => {
    const reminder = await getReminderById(db, reminderId);
    if (!reminder) return;
    if (!reminder.googleEventId) {
      await handleCreateReminderEvent(reminderId, opts);
      return;
    }
    const payload = buildReminderEvent(reminder);
    const ensured = await ensureCalendar({
      accessToken: opts.accessToken,
      database: db,
      fetchImpl: opts.fetchImpl,
    });

    try {
      const googleEventId = await patchEventWithRecovery(
        ensured.calendarId,
        reminder.googleEventId,
        reminder,
        payload,
        { ...opts, database: db },
        mustExist,
      );
      await stamp(
        db,
        'reminders',
        reminderId,
        { googleEventId, syncStatus: 'synced', syncError: null },
        opts,
      );
    } catch (err) {
      if (err instanceof CalendarNotFoundError) {
        // Event was deleted externally. Drop the stale id; the next edit will
        // re-create. Do NOT auto-recreate — the user may have deleted it.
        await stamp(
          db,
          'reminders',
          reminderId,
          {
            googleEventId: null,
            syncStatus: 'synced',
            syncError: null,
          },
          opts,
        );
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      await stamp(db, 'reminders', reminderId, { syncStatus: 'error', syncError: msg }, opts);
      throw err;
    }
  });
}

/**
 * Delete a reminder's Calendar event by id. The reminder row has ALREADY been
 * removed from Dexie (delete flow) OR marked done (done-before-due flow) by the
 * time this fires; the handler only owns the remote-event cascade. Identical
 * semantics to `handleDeleteCalendarEvent` (entries) — a done/deleted reminder
 * whose due time is in the future MUST NOT leave a stale event behind.
 */
export async function handleDeleteReminderEvent(
  googleEventId: string,
  opts: CalendarOpOptions,
): Promise<void> {
  return handleDeleteCalendarEvent(googleEventId, opts);
}

/**
 * Re-export the error classes so SyncManager callers can `instanceof`-narrow
 * without importing `@/lib/google/calendar` directly. Keeps the handler
 * module the single import surface for "calendar work."
 */
export { CalendarApiError, CalendarNotFoundError, UnsyncableEntryError };
