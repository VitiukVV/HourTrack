import { useMutation, type UseMutationResult } from '@tanstack/react-query';
import { toast } from 'sonner';

import type { Entry } from '@/shared/types';

import {
  createEntries,
  createEntry,
  db,
  deleteEntry,
  getEntriesByCardId,
  getEntriesByDate,
  getEntryById,
  stampCalendarLink,
  updateEntry,
} from '@/lib/db';
import { useLiveRead, type LiveRead } from '@/lib/db/useLiveRead';
import i18n from '@/lib/i18n/i18n';
import { enqueueSync } from '@/features/sync/enqueueSync';
import { useCalendarCardFilter } from '@/features/cards/calendarCardFilterStore';

/**
 * Notify the SyncManager that an entry change should be pushed to Drive.
 * Fire-and-forget — the manager handles debounce + retry + offline + lock.
 */
function enqueueEntryPush(mutation: 'create' | 'update' | 'delete', entryId: string): void {
  enqueueSync(
    {
      op: 'pushDataJson',
      mutation,
      entityType: 'entry',
      entityId: entryId,
    },
    'useEntries',
  );
}

/**
 * A Calendar op that never reached the queue leaves the entry `pending` with
 * nothing left to sync it. Marking it `error` brings up the editor's
 * "retry sync" button, which re-queues it.
 */
function markCalendarSyncLost(entryId: string): (err: unknown) => void {
  return (err) => {
    const syncError = err instanceof Error ? err.message : String(err);
    stampCalendarLink(db, 'entries', entryId, { syncStatus: 'error', syncError }).catch(
      (stampErr: unknown) => {
        console.error('[useEntries] could not mark the entry unsynced:', stampErr);
      },
    );
  };
}

/**
 * Enqueue the Calendar op for a saved entry. Create: S12 wires the real
 * Calendar API insert — the handler stamps `googleEventId` on success.
 * Update: a PATCH; if the entry has no `googleEventId` yet, the handler
 * falls back to a create.
 */
function enqueueCalendarUpsert(
  op: 'createCalendarEvent' | 'updateCalendarEvent',
  entryId: string,
): void {
  enqueueSync({ op, entityType: 'entry', entityId: entryId }, 'useEntries', {
    onFailure: markCalendarSyncLost(entryId),
  });
}

/**
 * Enqueue the cascade-delete-calendar-event op for a deleted entry. The
 * entry row has already been removed from Dexie by the time this fires;
 * we capture the `googleEventId` via the payload so the handler doesn't
 * need to look it up after the row is gone (it can't — the row is gone).
 * `null` still goes out: another device may have made the event before this one
 * heard of it, and the manager can derive its id (spec 019).
 */
function enqueueDeleteCalendarEvent(entryId: string, googleEventId: string | null): void {
  enqueueSync(
    {
      op: 'deleteCalendarEvent',
      entityType: 'entry',
      entityId: entryId,
      payload: { googleEventId },
    },
    'useEntries',
  );
}

/**
 * Hooks for Entry CRUD, mirroring the S03 cards-hook conventions: each hook
 * wraps a pure DB helper and passes the singleton `db`. Reads are live
 * (spec 006) — the calendar range, the day list, the per-card history and the
 * edit modal all re-read after any entry write, including a date move that
 * leaves one day and lands on another. Mutations only write and enqueue sync.
 */

export function useEntriesByDateQuery(date: string): LiveRead<Entry[]> {
  return useLiveRead(`entries:date:${date}`, () => getEntriesByDate(db, date));
}

/**
 * S17 — single-entry read used by `EntryEditModal` to load the entry the
 * user clicked from the calendar surface. Disabled until an `id` is supplied
 * so the hook can be called unconditionally with `null` (idle modal state).
 */
export function useEntryByIdQuery(id: string | null | undefined): LiveRead<Entry | undefined> {
  return useLiveRead(`entries:id:${id ?? ''}`, () => getEntryById(db, id!), !!id);
}

/**
 * Every entry of one card, across the whole DB. `EntryEditor` needs the full
 * per-card set for the fixed-rate proportional earnings split (DayPage and
 * EntryEditModal).
 */
export function useEntriesByCardQuery(cardId: string | null | undefined): LiveRead<Entry[]> {
  return useLiveRead(
    `entries:card:${cardId ?? ''}`,
    () => getEntriesByCardId(db, cardId!),
    !!cardId,
  );
}

type EntryCreateInput = Omit<Entry, 'createdAt' | 'updatedAt'>;

/** After a new entry is saved: show it and queue its sync. */
function afterCreate(created: Entry): void {
  // Spec 017 — a new entry must not vanish behind the calendar filter.
  // First: a local state update that cannot fail.
  useCalendarCardFilter.getState().reveal(created.cardId);
  enqueueEntryPush('create', created.id);
  enqueueCalendarUpsert('createCalendarEvent', created.id);
}

/** Spec 025 — several entries at once, all or none. */
export function useCreateEntriesMutation(): UseMutationResult<Entry[], Error, EntryCreateInput[]> {
  return useMutation({
    mutationFn: (inputs: EntryCreateInput[]) => createEntries(db, inputs),
    onSuccess: (created) => created.forEach(afterCreate),
    onError: (err) => {
      console.error('[useEntries] createEntries failed:', err);
      toast.error(i18n.t('entries.saveFailed'));
    },
  });
}

export function useCreateEntryMutation(): UseMutationResult<Entry, Error, EntryCreateInput> {
  return useMutation({
    mutationFn: (input: EntryCreateInput) => createEntry(db, input),
    onSuccess: afterCreate,
    // Hook-level (spec 009): a per-call `onError` only runs for the LATEST
    // `mutate` on the observer, so rapid taps used to lose all but one.
    onError: (err) => {
      console.error('[useEntries] createEntry failed:', err);
      toast.error(i18n.t('entries.saveFailed'));
    },
  });
}

interface UpdateEntryArgs {
  id: string;
  patch: Partial<Omit<Entry, 'id' | 'createdAt' | 'updatedAt'>>;
}

export function useUpdateEntryMutation(): UseMutationResult<Entry, Error, UpdateEntryArgs> {
  return useMutation({
    mutationFn: ({ id, patch }: UpdateEntryArgs) => updateEntry(db, id, patch),
    onSuccess: (updated) => {
      enqueueEntryPush('update', updated.id);
      // S12: also reflect the change in Google Calendar. The handler picks
      // the right path (create vs PATCH) based on whether `googleEventId`
      // is already populated.
      enqueueCalendarUpsert('updateCalendarEvent', updated.id);
    },
  });
}

type DeletedEntryMeta = Awaited<ReturnType<typeof deleteEntry>>;

export function useDeleteEntryMutation(): UseMutationResult<DeletedEntryMeta, Error, string> {
  return useMutation({
    mutationFn: (id: string) => deleteEntry(db, id),
    onSuccess: (deleted) => {
      // `null` = the entry was already gone (idempotent delete): nothing to sync.
      if (!deleted) return;
      // Drive snapshot push — the tombstone written by `deleteEntry` will
      // propagate the delete to other devices.
      enqueueEntryPush('delete', deleted.id);
      enqueueDeleteCalendarEvent(deleted.id, deleted.googleEventId);
    },
    onError: (err) => {
      console.error('[useEntries] deleteEntry failed:', err);
      toast.error(i18n.t('entries.deleteFailed'));
    },
  });
}
