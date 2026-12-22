import type { Settings, SyncStatus } from '@/shared/types';

/**
 * An entry's or reminder's link to its Google Calendar event. The app writes
 * it, not the user, so it merges by its own stamp (spec 019): otherwise the
 * bookkeeping write that follows a calendar call would look like a newer edit
 * and undo a real edit made on another device.
 */
export interface CalendarLink {
  googleEventId: string | null;
  syncStatus: SyncStatus;
  syncError: string | null;
  /** ISO time of the last bookkeeping write; absent on rows not stamped since spec 019. */
  calendarStampedAt?: string;
}

function isLinked(row: object): row is CalendarLink {
  return 'googleEventId' in row;
}

/**
 * `winner` (the row chosen by `updatedAt`) with the newer of the two calendar
 * links. Returns `winner` itself when its link stands: on a tie, on rows with
 * no stamps, and on rows that have no calendar link at all.
 */
export function withNewestLink<T extends object>(winner: T, other: T): T {
  if (!isLinked(winner) || !isLinked(other)) return winner;
  if ((other.calendarStampedAt ?? '') <= (winner.calendarStampedAt ?? '')) return winner;
  return {
    ...winner,
    // A device that never learned the id says `null` too, but only an event
    // known to be gone is stamped 'synced' without one.
    googleEventId:
      other.googleEventId ?? (other.syncStatus === 'synced' ? null : winner.googleEventId),
    syncStatus: other.syncStatus,
    syncError: other.syncError,
    calendarStampedAt: other.calendarStampedAt,
  };
}

type CalendarRef = Pick<Settings, 'hourtrackCalendarId' | 'calendarIdStampedAt'>;

/**
 * Which calendar this device should use: its own, unless it has none or the
 * other side found a newer one (the old calendar was deleted and replaced). A
 * missing id never wins (S31: it used to wipe a good one).
 */
export function newestCalendar(local: CalendarRef, other: CalendarRef): CalendarRef {
  const takeOther =
    other.hourtrackCalendarId !== null &&
    (local.hourtrackCalendarId === null ||
      (other.calendarIdStampedAt ?? '') > (local.calendarIdStampedAt ?? ''));
  const { hourtrackCalendarId, calendarIdStampedAt } = takeOther ? other : local;
  return { hourtrackCalendarId, calendarIdStampedAt };
}
