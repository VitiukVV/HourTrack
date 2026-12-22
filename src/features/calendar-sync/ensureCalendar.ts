import { db as defaultDb, getSettings, updateSettings, type HourTrackDB } from '@/lib/db';
import {
  createCalendar,
  isScopeRefusal,
  listCalendars,
  type CalendarListEntry,
} from '@/lib/google/calendar';

/**
 * Ensure the user has a "HourTrack" calendar and return its id.
 *
 * Resolution order (per sprint spec task #2):
 *   1. If `Settings.hourtrackCalendarId` is cached, return it directly (fast
 *      path — no Google API call).
 *   2. List app-created calendars and look for one whose `summary === 'HourTrack'`
 *      (the canonical name). If found, cache + return.
 *   3. Otherwise, create a new calendar with `summary: 'HourTrack'`, cache +
 *      return.
 *
 * The function is idempotent — running it twice yields the same id without
 * creating a second calendar (steps 1-2 catch the existing one).
 *
 * The `forceRecreate` option treats the cached calendar as gone. Used by the
 * handler layer when `insertEvent` returned 404 (user deleted the calendar
 * Google-side): another device may already have made its replacement, so the
 * lookup still runs before a new one is created (spec 019).
 *
 * A failed lookup throws and the op retries later: creating a calendar without
 * knowing what exists would leave the user with two. The exception is a refusal
 * for lack of scope, which a retry cannot fix (Google's docs do not list
 * `calendar.app.created` for this call). Then the id another device sent
 * through Drive, already in the settings, is all there is to go by.
 */

export const HOURTRACK_CALENDAR_SUMMARY = 'HourTrack' as const;

export interface EnsureCalendarOptions {
  accessToken: string;
  database?: HourTrackDB;
  fetchImpl?: typeof fetch;
  /**
   * The cached calendar is gone (404 from insertEvent): use another HourTrack
   * calendar if there is one, else create it.
   */
  forceRecreate?: boolean;
}

export interface EnsureCalendarResult {
  calendarId: string;
  /** Whether a new calendar was created (vs reused from cache or list). */
  created: boolean;
}

export async function ensureCalendar(opts: EnsureCalendarOptions): Promise<EnsureCalendarResult> {
  const database = opts.database ?? defaultDb;

  const existing = await findCalendar(opts);
  if (existing) return { calendarId: existing, created: false };

  // 3. Create fresh.
  const created = await createCalendar(
    { summary: HOURTRACK_CALENDAR_SUMMARY },
    { accessToken: opts.accessToken, fetchImpl: opts.fetchImpl },
  );
  await rememberCalendar(database, created.id);
  return { calendarId: created.id, created: true };
}

/**
 * Steps 1-2 of `ensureCalendar`: the calendar's id, or `null` when the user has
 * none. Never creates one — deletes use it directly.
 */
export async function findCalendar(opts: EnsureCalendarOptions): Promise<string | null> {
  const database = opts.database ?? defaultDb;
  const cached = (await getSettings(database))?.hourtrackCalendarId ?? null;
  if (cached && !opts.forceRecreate) return cached;

  // Under `calendar.app.created` scope this returns only calendars THIS app
  // created — safe to filter by summary.
  let calendars: CalendarListEntry[];
  try {
    calendars = await listCalendars({
      accessToken: opts.accessToken,
      fetchImpl: opts.fetchImpl,
    });
  } catch (err) {
    if (!isScopeRefusal(err)) throw err;
    console.warn('[ensureCalendar] Google does not let this app list calendars:', err);
    return null;
  }
  const found = calendars.find((c) => c.summary === HOURTRACK_CALENDAR_SUMMARY && c.id !== cached);
  if (!found) return null;
  await rememberCalendar(database, found.id);
  return found.id;
}

/** Stamped, so a replacement calendar beats the old id on other devices (`lwwMerge`). */
function rememberCalendar(database: HourTrackDB, id: string): Promise<unknown> {
  return updateSettings(database, {
    hourtrackCalendarId: id,
    calendarIdStampedAt: new Date().toISOString(),
  });
}
