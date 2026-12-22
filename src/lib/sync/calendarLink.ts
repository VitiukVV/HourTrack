import type { SyncStatus } from '@/shared/types';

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
    googleEventId: other.googleEventId,
    syncStatus: other.syncStatus,
    syncError: other.syncError,
    calendarStampedAt: other.calendarStampedAt,
  };
}
