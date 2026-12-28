/**
 * Thin `fetch`-based Google Calendar v3 REST client. Scope is restricted to
 * `auth/calendar.app.created` — ALL operations target the HourTrack
 * app-created calendar, NEVER the user's primary calendar.
 *
 * Authentication: every call takes the access token as a parameter (rather
 * than reading the token store directly) so consumers can pass a freshly
 * refreshed token. Mirrors the `drive.ts` pattern from S10.
 *
 * Error model:
 *   - 200/204     -> resolve normally
 *   - 401         -> throw `CalendarAuthError` (refresh + retry surfaces in
 *                    SyncManager; this layer stays pure)
 *   - 404         -> throw `CalendarNotFoundError` (calendar or event was
 *                    deleted Google-side — caller decides whether to
 *                    re-create the calendar or treat the event as already
 *                    gone)
 *   - 410         -> throw `CalendarNotFoundError` (event was previously
 *                    deleted; Google sometimes returns 410 Gone instead of
 *                    404 for explicitly DELETEd events)
 *   - other       -> throw `CalendarApiError`
 */

export const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3' as const;

/** Calendar list entry as returned by `calendarList.list`. */
export interface CalendarListEntry {
  id: string;
  summary: string;
}

/** Single event payload — minimal shape needed by HourTrack.
 *
 * S16b: switched from all-day (`{ date }`) to time-bound (`{ dateTime, timeZone }`).
 * `dateTime` is a floating wall-clock RFC3339 string with NO `Z` suffix and NO
 * offset (e.g. `'2026-05-15T10:00:00'`); `timeZone` carries the IANA zone name
 * so Google interprets the wall-clock against that zone. See `buildEvent.ts`
 * for the RFC3339 discipline notes — mixing `Z`-suffixed dateTime with
 * `timeZone` causes silent ±Nh drift bugs.
 */
export interface CalendarEventInput {
  /** Insert only: an id chosen by the app (see `calendarEventIdFor`); 409 when taken. */
  id?: string;
  /** Patch only: `'confirmed'` brings back an event deleted earlier. */
  status?: 'confirmed';
  summary: string;
  /** Time-bound event start (floating wall-clock + explicit timeZone). */
  start: { dateTime: string; timeZone: string };
  /** Time-bound event end. */
  end: { dateTime: string; timeZone: string };
  description: string;
  /** Google's named colorId, `'1'`..`'11'`. */
  colorId: string;
  /**
   * S28: optional per-event notification overrides. HourTrack sets this only
   * for reminder events (`buildReminderEvent`) — a single `popup` at minute 0.
   * It is free upside if the user's Calendar app chooses to notify; HourTrack
   * does NOT verify or depend on it. Entry events omit it (Calendar applies the
   * calendar's default reminders, which HourTrack's calendar has none of).
   */
  reminders?: {
    useDefault: boolean;
    overrides: Array<{ method: 'popup' | 'email'; minutes: number }>;
  };
}

/** Event response — `id` is what we persist as `Entry.googleEventId`. */
export interface CalendarEventResponse {
  id: string;
  /** `cancelled` = deleted. */
  status?: string;
  summary?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
  htmlLink?: string;
}

export class CalendarApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly statusText: string,
    public readonly body?: string,
  ) {
    super(`Calendar API error ${status} ${statusText}${body ? `: ${body.slice(0, 200)}` : ''}`);
    this.name = 'CalendarApiError';
  }
}

export class CalendarAuthError extends CalendarApiError {
  constructor(body?: string) {
    super(401, 'Unauthorized', body);
    this.name = 'CalendarAuthError';
  }
}

/**
 * Thrown for BOTH 404 (calendar / event not found) and 410 (event was
 * previously deleted). Callers want to react to both identically: "the
 * remote resource is gone, decide whether to recreate or accept the gap".
 */
export class CalendarNotFoundError extends CalendarApiError {
  constructor(status: number, body?: string) {
    super(status, status === 410 ? 'Gone' : 'Not Found', body);
    this.name = 'CalendarNotFoundError';
  }
}

/**
 * Google refused the call because of the granted scopes, not a rate limit or a
 * passing fault: retrying cannot help.
 */
export function isScopeRefusal(err: unknown): boolean {
  return (
    err instanceof CalendarApiError &&
    err.status === 403 &&
    /insufficient|SCOPE/.test(err.body ?? '')
  );
}

interface CalendarCallOptions {
  accessToken: string;
  fetchImpl?: typeof fetch;
}

/**
 * S29 (UR-29-6): bound every Calendar request with a 30s abort so a hung
 * connection can't freeze sync for the rest of the session. Mirrors the
 * `drive.ts` timeout wrapper. An abort surfaces as a normal rejected fetch and
 * enters the existing retry path.
 */
const FETCH_TIMEOUT_MS = 30_000;

function withTimeout(fetchImpl: typeof fetch = fetch): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) =>
    fetchImpl(input, {
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })) as typeof fetch;
}

function authHeaders(accessToken: string): Record<string, string> {
  return { Authorization: `Bearer ${accessToken}` };
}

async function rejectFromResponse(res: Response): Promise<never> {
  const body = await res.text().catch(() => '');
  if (res.status === 401) throw new CalendarAuthError(body);
  if (res.status === 404 || res.status === 410) {
    throw new CalendarNotFoundError(res.status, body);
  }
  throw new CalendarApiError(res.status, res.statusText, body);
}

/**
 * List calendars accessible to the OAuth client. Under
 * `calendar.app.created` scope this returns ONLY calendars the app itself
 * created (Google enforces this — the scope cannot read primary or
 * user-created calendars).
 */
export async function listCalendars(opts: CalendarCallOptions): Promise<CalendarListEntry[]> {
  const fetchImpl = withTimeout(opts.fetchImpl);
  const url = new URL(`${CALENDAR_API_BASE}/users/me/calendarList`);
  url.searchParams.set('fields', 'items(id,summary)');
  url.searchParams.set('maxResults', '250');
  const res = await fetchImpl(url.toString(), {
    method: 'GET',
    headers: authHeaders(opts.accessToken),
  });
  if (!res.ok) {
    return rejectFromResponse(res);
  }
  const body = (await res.json()) as { items?: CalendarListEntry[] };
  return body.items ?? [];
}

/**
 * Whether the calendar still exists. An event call answers 404 both for a
 * missing event and for a missing calendar; this tells them apart.
 */
export async function calendarExists(
  calendarId: string,
  opts: CalendarCallOptions,
): Promise<boolean> {
  const fetchImpl = withTimeout(opts.fetchImpl);
  const res = await fetchImpl(
    `${CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}?fields=id`,
    { method: 'GET', headers: authHeaders(opts.accessToken) },
  );
  if (res.ok) return true;
  if (res.status === 404 || res.status === 410) return false;
  return rejectFromResponse(res);
}

/**
 * Create a new calendar with the given summary. Used once on first sync —
 * `ensureCalendar` is the canonical entry point and caches the resulting id
 * in `Settings.hourtrackCalendarId`.
 */
export async function createCalendar(
  input: { summary: string; description?: string; timeZone?: string },
  opts: CalendarCallOptions,
): Promise<CalendarListEntry> {
  const fetchImpl = withTimeout(opts.fetchImpl);
  const url = new URL(`${CALENDAR_API_BASE}/calendars`);
  const res = await fetchImpl(url.toString(), {
    method: 'POST',
    headers: {
      ...authHeaders(opts.accessToken),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      summary: input.summary,
      description: input.description,
      timeZone: input.timeZone,
    }),
  });
  if (!res.ok) {
    return rejectFromResponse(res);
  }
  const body = (await res.json()) as CalendarListEntry;
  // Defensive: Calendar API has been known to return `id` without `summary`
  // on some account configurations. Fall back to the requested summary.
  return { id: body.id, summary: body.summary ?? input.summary };
}

/**
 * Insert (create) an event in the given calendar. Returns the new event's
 * id — callers persist it as `Entry.googleEventId` so future PATCH/DELETE
 * calls can target it.
 *
 * If the calendar itself has been deleted Google-side, this returns 404 —
 * the handler layer detects this and re-runs `ensureCalendar` to recreate
 * the calendar before retrying the insert.
 */
export async function insertEvent(
  calendarId: string,
  event: CalendarEventInput,
  opts: CalendarCallOptions,
): Promise<CalendarEventResponse> {
  const fetchImpl = withTimeout(opts.fetchImpl);
  const url = new URL(`${CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events`);
  const res = await fetchImpl(url.toString(), {
    method: 'POST',
    headers: {
      ...authHeaders(opts.accessToken),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(event),
  });
  if (!res.ok) {
    return rejectFromResponse(res);
  }
  return (await res.json()) as CalendarEventResponse;
}

/**
 * Patch an existing event. Uses PATCH (not PUT) so unspecified fields are
 * preserved — important if a future event field is added without bumping
 * this client.
 *
 * All-day → time-bound conversion: when the patch carries a time-bound
 * `start` / `end` (i.e. `dateTime` + `timeZone`), we ALWAYS inject `date:
 * null` into both blocks before serialising. Rationale: events created
 * pre-S16b were all-day (`start.date` + `end.date` populated). Patching
 * such an event with only `start.dateTime` leaves the existing `date`
 * field untouched on the remote, and Google rejects the resulting mixed
 * shape with `400 "Invalid start time."` on the very next read/write.
 * Explicit `null` clears the legacy field. Events created post-S16b never
 * had `date` set, so the `null` is a harmless no-op for them.
 *
 * A deleted event: Google accepts the patch with 200 and leaves the event
 * `cancelled`, so that answer throws `CalendarNotFoundError` like a 410.
 *
 * Locked by a regression test in `calendar.test.ts`
 * ("clears legacy all-day date fields"). Do NOT remove the null injection
 * without also fixing the pre-S16b → post-S16b conversion path.
 */
export async function patchEvent(
  calendarId: string,
  eventId: string,
  patch: Partial<CalendarEventInput>,
  opts: CalendarCallOptions,
): Promise<CalendarEventResponse> {
  const fetchImpl = withTimeout(opts.fetchImpl);
  const url = new URL(
    `${CALENDAR_API_BASE}/calendars/${encodeURIComponent(
      calendarId,
    )}/events/${encodeURIComponent(eventId)}`,
  );

  const wireBody: Record<string, unknown> = { ...patch };
  if (patch.start) {
    wireBody.start = { ...patch.start, date: null };
  }
  if (patch.end) {
    wireBody.end = { ...patch.end, date: null };
  }

  const res = await fetchImpl(url.toString(), {
    method: 'PATCH',
    headers: {
      ...authHeaders(opts.accessToken),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(wireBody),
  });
  if (!res.ok) {
    return rejectFromResponse(res);
  }
  const event = (await res.json()) as CalendarEventResponse;
  if (event.status === 'cancelled') throw new CalendarNotFoundError(410);
  return event;
}

/**
 * Delete an event. Idempotent on 404/410 (already gone — that's fine; the
 * caller's goal of "this event must not exist remotely" is satisfied). Returns
 * `false` in that case, `true` when this call deleted it.
 */
export async function deleteEvent(
  calendarId: string,
  eventId: string,
  opts: CalendarCallOptions,
): Promise<boolean> {
  const fetchImpl = withTimeout(opts.fetchImpl);
  const url = new URL(
    `${CALENDAR_API_BASE}/calendars/${encodeURIComponent(
      calendarId,
    )}/events/${encodeURIComponent(eventId)}`,
  );
  const res = await fetchImpl(url.toString(), {
    method: 'DELETE',
    headers: authHeaders(opts.accessToken),
  });
  // Calendar returns 204 No Content on success.
  if (res.ok) return true;
  // Treat 404 + 410 as idempotent: event is already gone.
  if (res.status === 404 || res.status === 410) return false;
  return rejectFromResponse(res);
}
