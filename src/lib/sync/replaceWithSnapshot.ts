import type { EntityTable } from 'dexie';

import type { Card, DriveSnapshot, Entry, Reminder, TombstoneEntityType } from '@/shared/types';

import { enqueueSyncOp, isReminderDue, type HourTrackDB, type SyncQueueOp } from '@/lib/db';
import type { CalendarLink } from '@/lib/sync/calendarLink';
import { sameRateHistory } from '@/shared/utils';

/** Lets the Drive push (and the reload after a restore) go before the calendar calls. */
const CALENDAR_OPS_DELAY_MS = 5_000;

const ENTRY_EVENT_FIELDS = [
  'cardId',
  'date',
  'startMinutes',
  'durationMin',
  'useCustomPayment',
  'customPayment',
  'note',
] as const satisfies readonly (keyof Entry)[];
const CARD_EVENT_FIELDS = [
  'name',
  'color',
  'isArchived',
] as const satisfies readonly (keyof Card)[];
const REMINDER_EVENT_FIELDS = [
  'text',
  'dueDate',
  'dueMinutes',
  'doneAt',
] as const satisfies readonly (keyof Reminder)[];

/**
 * Make the synced stores hold exactly the snapshot's rows — as edits made now
 * (spec 020). Restored rows keep their content but get a stamp later than
 * anything in this database, and every other row gets a tombstone. With the
 * backup's own old stamps, the next sync of another device would win the merge
 * and undo the restore.
 *
 * Runs inside the caller's transaction, which must cover the synced stores,
 * `tombstones` and `syncQueue`. Returns the stamp used.
 */
export async function replaceWithSnapshot(
  db: HourTrackDB,
  snapshot: DriveSnapshot,
  calendarInUse: boolean,
): Promise<string> {
  const stamp = await stampAfterEverything(db);

  const [liveCards, liveEntries, liveReminders] = await Promise.all([
    byId(db.cards),
    byId(db.entries),
    byId(db.reminders),
  ]);
  const cards = new Map(snapshot.cards.map((c) => [c.id, c]));
  const links = await takeOverQueuedDeletes(db, snapshot);
  const deleted = new Set((await db.tombstones.toArray()).map((t) => t.entityId));
  // The event of a row deleted here is gone, unless its delete was still queued.
  const eventIdOf = (row: CalendarLink & { id: string }): string | null =>
    links.get(row.id) ?? (deleted.has(row.id) ? null : row.googleEventId);

  const entries = snapshot.entries.map((row) =>
    relink(row, liveEntries.get(row.id), eventIdOf(row), stamp),
  );
  const reminders = (snapshot.reminders ?? []).map((row) =>
    relink(row, liveReminders.get(row.id), eventIdOf(row), stamp),
  );

  await replaceRows(db, db.cards, 'card', snapshot.cards, stamp);
  await replaceRows(db, db.payments, 'payment', snapshot.payments ?? [], stamp);
  await replaceRows(
    db,
    db.monthAdjustments,
    'monthAdjustment',
    snapshot.monthAdjustments ?? [],
    stamp,
  );
  await replaceRows(db, db.shoppingItems, 'shoppingItem', snapshot.shoppingItems ?? [], stamp);

  if (calendarInUse) {
    const queue = (
      op: SyncQueueOp,
      entityType: 'entry' | 'reminder',
      row: CalendarLink & { id: string },
    ) =>
      enqueueSyncOp(db, {
        op,
        entityType,
        entityId: row.id,
        payload: op.startsWith('delete') ? { googleEventId: row.googleEventId } : undefined,
        nextAttemptAt: Date.now() + CALENDAR_OPS_DELAY_MS,
      });

    for (const [i, entry] of entries.entries()) {
      const live = liveEntries.get(entry.id);
      const card = cards.get(entry.cardId);
      if (!card || card.isArchived) {
        // An archived client has no events.
        if (!entry.googleEventId) continue;
        await queue('deleteCalendarEvent', 'entry', entry);
        entries[i] = { ...entry, googleEventId: null, syncStatus: 'synced', syncError: null };
        continue;
      }
      const liveCard = liveCards.get(card.id);
      const changed =
        !live ||
        !liveCard ||
        links.has(entry.id) ||
        differs(live, entry, ENTRY_EVENT_FIELDS) ||
        differs(liveCard, card, CARD_EVENT_FIELDS) ||
        !sameRateHistory(liveCard, card);
      if (changed) {
        // Without an id the event is gone, whatever another device still says.
        const op = entry.googleEventId ? 'updateCalendarEvent' : 'createCalendarEvent';
        await queue(op, 'entry', entry);
      }
    }
    for (const reminder of reminders) {
      const live = liveReminders.get(reminder.id);
      // A delete cancelled above is decided anew here.
      const cancelled = links.has(reminder.id);
      if (live && !cancelled && !differs(live, reminder, REMINDER_EVENT_FIELDS)) continue;
      // A past reminder needs no event; a done one never does.
      if (reminder.doneAt !== null) {
        const googleEventId = links.get(reminder.id) ?? reminder.googleEventId;
        if (googleEventId && (cancelled || !isReminderDue(reminder, new Date()))) {
          await queue('deleteReminderEvent', 'reminder', { ...reminder, googleEventId });
        }
      } else if (live || !isReminderDue(reminder, new Date())) {
        const op = reminder.googleEventId ? 'updateReminderEvent' : 'createReminderEvent';
        await queue(op, 'reminder', reminder);
      }
    }
    const kept = new Set([...entries, ...reminders].map((row) => row.id));
    for (const row of liveEntries.values()) {
      if (!kept.has(row.id) && row.googleEventId) await queue('deleteCalendarEvent', 'entry', row);
    }
    for (const row of liveReminders.values()) {
      if (!kept.has(row.id) && row.googleEventId)
        await queue('deleteReminderEvent', 'reminder', row);
    }
  }

  await replaceRows(db, db.entries, 'entry', entries, stamp);
  await replaceRows(db, db.reminders, 'reminder', reminders, stamp);

  // Deletes the backup remembers and this device has forgotten.
  for (const tombstone of snapshot.tombstones ?? []) {
    if (!(await db.tombstones.get(tombstone.entityId))) await db.tombstones.put(tombstone);
  }
  return stamp;
}

async function byId<T extends { id: string }>(
  table: EntityTable<T, 'id'>,
): Promise<Map<string, T>> {
  return new Map((await table.toArray()).map((row) => [row.id, row]));
}

/** Now, or 1 ms after the latest stamp here when some device's clock runs ahead. */
async function stampAfterEverything(db: HourTrackDB): Promise<string> {
  const rows = await Promise.all([
    db.cards.toArray(),
    db.entries.toArray(),
    db.payments.toArray(),
    db.reminders.toArray(),
    db.monthAdjustments.toArray(),
    db.shoppingItems.toArray(),
  ]);
  const tombstones = await db.tombstones.toArray();
  const settings = await db.settings.get('current');
  let latest = Date.now() - 1;
  for (const iso of [
    ...rows.flat().map((row) => row.updatedAt),
    ...[...rows[1], ...rows[3]].map((row) => row.calendarStampedAt),
    ...tombstones.map((t) => t.deletedAt),
    settings?.settingsUpdatedAt,
  ]) {
    const time = iso ? Date.parse(iso) : NaN;
    if (time > latest) latest = time;
  }
  return new Date(latest + 1).toISOString();
}

/** Write `rows` with the new stamp; tombstone and delete every other row. */
async function replaceRows<T extends { id: string; updatedAt: string }>(
  db: HourTrackDB,
  table: EntityTable<T, 'id'>,
  entityType: TombstoneEntityType,
  rows: T[],
  stamp: string,
): Promise<void> {
  const restored = new Set(rows.map((row) => row.id));
  const gone = [...(await byId(table)).keys()].filter((id) => !restored.has(id));
  await table.clear();
  await table.bulkPut(rows.map((row) => ({ ...row, updatedAt: stamp })));
  await db.tombstones.bulkDelete([...restored]);
  await db.tombstones.bulkPut(gone.map((entityId) => ({ entityId, entityType, deletedAt: stamp })));
}

/**
 * The calendar knows today's events, not the backup's: a row that still exists
 * keeps its live link, one that comes back gets `eventId`.
 */
function relink<T extends CalendarLink>(
  row: T,
  live: T | undefined,
  eventId: string | null,
  stamp: string,
): T {
  const link: CalendarLink = live ?? {
    googleEventId: eventId,
    syncStatus: 'pending',
    syncError: null,
  };
  return {
    ...row,
    googleEventId: link.googleEventId,
    syncStatus: link.syncStatus,
    syncError: link.syncError,
    calendarStampedAt: stamp,
  };
}

/**
 * Cancel queued event deletes for rows the snapshot brings back — a delayed one
 * would remove the event after it was synced again. Returns the event ids they
 * were for: those events still exist.
 */
async function takeOverQueuedDeletes(
  db: HourTrackDB,
  snapshot: DriveSnapshot,
): Promise<Map<string, string>> {
  const returning = new Set([...snapshot.entries, ...(snapshot.reminders ?? [])].map((r) => r.id));
  const eventIds = new Map<string, string>();
  for (const row of await db.syncQueue.toArray()) {
    if (row.op !== 'deleteCalendarEvent' && row.op !== 'deleteReminderEvent') continue;
    if (!row.entityId || !returning.has(row.entityId)) continue;
    const eventId = row.payload?.googleEventId;
    if (typeof eventId === 'string') eventIds.set(row.entityId, eventId);
    if (row.id !== undefined) await db.syncQueue.delete(row.id);
  }
  return eventIds;
}

function differs<T>(a: T, b: T, fields: readonly (keyof T)[]): boolean {
  return fields.some((field) => a[field] !== b[field]);
}
