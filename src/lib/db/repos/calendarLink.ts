import type { Table } from 'dexie';

import type { CalendarLink } from '@/lib/sync/calendarLink';

import type { HourTrackDB } from '../schema';
import { stampAfter } from '../mutate';

export type CalendarLinkPatch = Partial<Omit<CalendarLink, 'calendarStampedAt'>>;

/**
 * Record the outcome of a calendar call on an entry or reminder. Stamps
 * `calendarStampedAt`, never `updatedAt`: this is bookkeeping, not an edit
 * (see `lib/sync/calendarLink.ts`). Writes nothing when nothing changed or
 * when the row was deleted meanwhile.
 *
 * Returns whether the event id changed, i.e. other devices need to hear of it.
 */
export async function stampCalendarLink(
  db: HourTrackDB,
  store: 'entries' | 'reminders',
  id: string,
  patch: CalendarLinkPatch,
): Promise<boolean> {
  const table = db.table(store) as Table<CalendarLink, string>;
  return db.transaction('rw', table, async () => {
    const row = await table.get(id);
    if (!row) return false;
    const next = { ...row, ...patch };
    const eventIdChanged = next.googleEventId !== row.googleEventId;
    if (!eventIdChanged && next.syncStatus === row.syncStatus && next.syncError === row.syncError) {
      return false;
    }
    await table.put({ ...next, calendarStampedAt: stampAfter(row.calendarStampedAt) });
    return eventIdChanged;
  });
}
