import type { Table } from 'dexie';

import type { CalendarLink } from '@/lib/sync/calendarLink';

import type { HourTrackDB } from '../schema';
import { stampAfter } from '../mutate';
import { getSettings } from './settings';

export type CalendarLinkPatch = Partial<Omit<CalendarLink, 'calendarStampedAt'>>;

/**
 * Record the outcome of a calendar call on an entry or reminder. Stamps
 * `calendarStampedAt`, never `updatedAt`: this is bookkeeping, not an edit
 * (see `lib/sync/calendarLink.ts`). Writes nothing when nothing changed or
 * when the row was deleted meanwhile.
 *
 * The stamp says when the link was last known to be right, so a failed call
 * leaves it alone, and a success renews one older than the calendar itself: a
 * link that old means the event went down with a replaced calendar.
 *
 * Returns whether other devices need to hear of it: the event id changed, or
 * the link was confirmed in a new calendar.
 */
export async function stampCalendarLink(
  db: HourTrackDB,
  store: 'entries' | 'reminders',
  id: string,
  patch: CalendarLinkPatch,
): Promise<boolean> {
  const table = db.table(store) as Table<CalendarLink, string>;
  return db.transaction('rw', table, db.settings, async () => {
    const row = await table.get(id);
    if (!row) return false;
    const next = { ...row, ...patch };
    if (next.syncStatus === 'error') {
      await table.put(next);
      return false;
    }
    const { calendarIdStampedAt } = (await getSettings(db)) ?? {};
    const outdated = (row.calendarStampedAt ?? '') < (calendarIdStampedAt ?? '');
    const matters = next.googleEventId !== row.googleEventId || outdated;
    if (!matters && next.syncStatus === row.syncStatus && next.syncError === row.syncError) {
      return false;
    }
    await table.put({ ...next, calendarStampedAt: stampAfter(row.calendarStampedAt) });
    return matters;
  });
}
