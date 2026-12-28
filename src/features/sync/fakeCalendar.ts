import { CALENDAR_API_BASE } from '@/lib/google/calendar';

/**
 * An in-memory Google Calendar exposed as a `fetch`, the counterpart of
 * `FakeDrive` for the two-device tests. Models only the requests
 * `lib/google/calendar.ts` sends; anything else is 400.
 *
 * A deleted event stays as `cancelled`, as in Google: its id cannot be
 * inserted again (409), and patching it answers 200 but leaves it deleted,
 * unless the patch sets `status: 'confirmed'`, which restores it. Both were
 * checked against the real API (2026-12-28); `patchesDeleted = false` and
 * `refuseRestore` model the opposite answers.
 */

export interface FakeEvent {
  calendarId: string;
  id: string;
  status: 'confirmed' | 'cancelled';
  body: Record<string, unknown>;
}

export class FakeCalendar {
  readonly calendars = new Map<string, string>();
  private readonly events: FakeEvent[] = [];
  private counter = 0;
  /** `METHOD path` of every request. */
  readonly calls: string[] = [];
  /** Answer `calendarList` with this status instead of the list. */
  listStatus = 200;
  listError = '';
  refuseRestore = false;
  /** Answer a patch of a deleted event with 200, leaving it deleted, instead of 404. */
  patchesDeleted = true;
  /** Apply the next insert but lose its answer, as a dropped connection does. */
  loseNextInsertAnswer = false;

  /** Events a user would see. */
  live(): FakeEvent[] {
    return this.events.filter((e) => e.status === 'confirmed' && this.calendars.has(e.calendarId));
  }

  /** Delete the calendar on Google's side. */
  removeCalendar(id: string): void {
    this.calendars.delete(id);
  }

  readonly fetchImpl: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    // Requests from two managers interleave only if the fake is really async.
    await new Promise((resolve) => setTimeout(resolve, 1));
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const path = `${url.origin}${url.pathname}`.slice(CALENDAR_API_BASE.length);
    this.calls.push(`${method} ${path}`);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};

    if (method === 'GET' && path === '/users/me/calendarList') {
      if (this.listStatus !== 200) return reply(this.listStatus, { error: this.listError });
      return reply(200, {
        items: [...this.calendars].map(([id, summary]) => ({ id, summary })),
      });
    }
    if (method === 'POST' && path === '/calendars') {
      const id = `cal-${++this.counter}`;
      this.calendars.set(id, String(body.summary));
      return reply(200, { id, summary: body.summary });
    }

    const single = path.match(/^\/calendars\/([^/]+)$/);
    if (method === 'GET' && single) {
      const id = decodeURIComponent(single[1]!);
      return this.calendars.has(id) ? reply(200, { id }) : reply(404, {});
    }

    const match = path.match(/^\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/);
    if (!match) return reply(400, {});
    const calendarId = decodeURIComponent(match[1]!);
    if (!this.calendars.has(calendarId)) return reply(404, {});
    if (method === 'POST') return this.insert(calendarId, body);

    const event = this.events.find(
      (e) => e.calendarId === calendarId && e.id === decodeURIComponent(match[2] ?? ''),
    );
    if (!event) return reply(404, {});
    if (method === 'DELETE') {
      if (event.status === 'cancelled') return reply(410, {});
      event.status = 'cancelled';
      return new Response(null, { status: 204 });
    }
    if (method === 'PATCH') {
      const restores = body.status === 'confirmed' && !this.refuseRestore;
      if (event.status === 'cancelled' && !restores) {
        return this.patchesDeleted
          ? reply(200, { id: event.id, status: 'cancelled' })
          : reply(404, {});
      }
      event.status = 'confirmed';
      event.body = { ...event.body, ...body };
      return reply(200, { id: event.id });
    }
    return reply(400, {});
  }) as typeof fetch;

  private insert(calendarId: string, body: Record<string, unknown>): Response {
    const id = typeof body.id === 'string' ? body.id : `google${++this.counter}`;
    if (this.events.some((e) => e.calendarId === calendarId && e.id === id)) return reply(409, {});
    this.events.push({ calendarId, id, status: 'confirmed', body });
    if (this.loseNextInsertAnswer) {
      this.loseNextInsertAnswer = false;
      throw new TypeError('Failed to fetch');
    }
    return reply(200, { id });
  }
}

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
