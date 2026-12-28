import 'fake-indexeddb/auto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Card, DriveSnapshot, Entry, PastRate } from '@/shared/types';
import { changeRate } from '@/shared/utils';

import { HourTrackDB } from '@/lib/db/schema';
import {
  createCard,
  createEntry,
  createReminder,
  deleteEntry,
  getSettings,
  initDB,
  updateCard,
  updateEntry,
  updateReminder,
  updateSettings,
} from '@/lib/db/queries';
import { SCOPE_CALENDAR_APP_CREATED, SCOPE_DRIVE_APPDATA } from '@/lib/google/config';

import { applySnapshot, buildSnapshot } from '@/lib/sync/snapshot';
import { validateSnapshot } from '@/lib/sync/validateSnapshot';

import { FakeCalendar } from './fakeCalendar';
import { FakeDrive } from './fakeDrive';
import { SyncManager } from './SyncManager';

/** Spec 019 — two devices, one Drive, one Google Calendar. */

const ENTRY_ID = '0b8f7c1e-5d2a-4e63-9a41-3f1c2d4b5a69';
const EVENT_ID = '0b8f7c1e5d2a4e639a413f1c2d4b5a69';

type Op = Parameters<SyncManager['enqueue']>[0];

interface Device {
  db: HourTrackDB;
  manager: SyncManager;
  /** Queue the ops plus a data push, as a mutation hook does, and drain. */
  run: (...ops: Op[]) => Promise<void>;
  pull: () => Promise<void>;
  entry: () => Promise<Entry | undefined>;
}

let drive: FakeDrive;
let calendar: FakeCalendar;
const devices: Device[] = [];

/** One in-process Web Locks queue per lock name. */
function fakeLocks(): LockManager {
  const tails = new Map<string, Promise<unknown>>();
  return {
    request: (name: string, task: () => Promise<unknown>) => {
      const run = (tails.get(name) ?? Promise.resolve()).then(task, task);
      tails.set(
        name,
        run.catch(() => undefined),
      );
      return run;
    },
  } as unknown as LockManager;
}

async function device(sharedDb?: HourTrackDB, locks?: LockManager): Promise<Device> {
  const db = sharedDb ?? new HourTrackDB(`hourtrack-cal-${crypto.randomUUID()}`);
  if (!sharedDb) {
    await db.open();
    await initDB(db);
  }
  const manager = new SyncManager({
    database: db,
    debounceMs: 60_000,
    fetchImpl: ((input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes('/calendar/v3')
        ? calendar.fetchImpl(input, init)
        : drive.fetchImpl(input, init)) as typeof fetch,
    getAccessToken: async () => 'token',
    isSignedIn: async () => true,
    forceRenewAccessToken: async () => null,
    getGrantedScopes: async () => `${SCOPE_DRIVE_APPDATA} ${SCOPE_CALENDAR_APP_CREATED}`,
    attachWindowListeners: false,
    computeRetryDelay: () => 0,
    locks,
  });
  const self: Device = {
    db,
    manager,
    run: async (...ops) => {
      await manager.enqueue({ op: 'pushDataJson' });
      for (const op of ops) await manager.enqueue(op);
      await manager.flushNow();
    },
    pull: async () => {
      const result = await manager.pullNow();
      expect(result.error).toBeUndefined();
    },
    entry: () => db.entries.get(ENTRY_ID),
  };
  devices.push(self);
  return self;
}

const created: Op = { op: 'createCalendarEvent', entityType: 'entry', entityId: ENTRY_ID };
const updated: Op = { op: 'updateCalendarEvent', entityType: 'entry', entityId: ENTRY_ID };
const deleted = (googleEventId: string): Op => ({
  op: 'deleteCalendarEvent',
  entityType: 'entry',
  entityId: ENTRY_ID,
  payload: { googleEventId },
});

async function addCardAndEntry(db: HourTrackDB): Promise<void> {
  await createCard(db, {
    id: 'card-1',
    name: 'Client',
    color: '#2563EB',
    position: 0,
    defaultDurationMin: 60,
    defaultStartMinutes: 600,
    rateType: 'hourly',
    hourlyRate: 20,
    fixedTotal: null,
    monthlyTotal: null,
    defaultNote: null,
    isArchived: false,
    archivedAt: null,
  });
  await createEntry(db, {
    id: ENTRY_ID,
    cardId: 'card-1',
    date: '2026-12-10',
    startMinutes: 600,
    durationMin: 60,
    useCustomPayment: false,
    customPayment: null,
    note: null,
    googleEventId: null,
    syncStatus: 'pending',
    syncError: null,
  });
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 3));

beforeEach(() => {
  drive = new FakeDrive();
  calendar = new FakeCalendar();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  for (const d of devices.splice(0)) {
    d.manager.dispose();
    await d.db.delete();
  }
  vi.restoreAllMocks();
});

describe('US1 — bookkeeping never undoes an edit', () => {
  it('keeps an edit made before the other device stamped the entry', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run();
    const b = await device();
    await b.pull();

    await tick();
    await updateEntry(b.db, ENTRY_ID, { durationMin: 240, note: 'offline edit' });
    await tick();
    await a.run(created);
    await b.run();
    await a.pull();

    for (const d of [a, b]) {
      expect(await d.entry()).toMatchObject({
        durationMin: 240,
        note: 'offline edit',
        googleEventId: EVENT_ID,
        syncStatus: 'synced',
      });
    }
  });

  it('does the same for a reminder', async () => {
    const id = crypto.randomUUID();
    const a = await device();
    await createReminder(a.db, {
      id,
      text: 'call',
      dueDate: '2026-12-30',
      dueMinutes: 540,
      doneAt: null,
      googleEventId: null,
      syncStatus: 'pending',
      syncError: null,
      notifiedAt: null,
    });
    await a.run();
    const b = await device();
    await b.pull();

    await tick();
    await updateReminder(b.db, id, { text: 'call back' });
    await tick();
    await a.run({ op: 'createReminderEvent', entityType: 'reminder', entityId: id });
    await b.run();

    expect(await b.db.reminders.get(id)).toMatchObject({
      text: 'call back',
      googleEventId: id.replace(/-/g, ''),
    });
  });
});

describe('US2 — one entry, one event', () => {
  it('uploads the event id in the flush that learned it', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    const b = await device();
    await b.pull();

    expect((await b.entry())?.googleEventId).toBe(EVENT_ID);
    expect((await getSettings(b.db))?.hourtrackCalendarId).toBe('cal-1');
    expect(await a.db.syncQueue.count()).toBe(0);
  });

  it('an edit on a device that never learned the id updates the same event', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run();
    const b = await device();
    await b.pull();
    await a.run(created);

    await tick();
    await updateEntry(b.db, ENTRY_ID, { durationMin: 120 });
    // Straight to the calendar op, as if the pull inside the push had not run.
    await b.manager.enqueue(updated);
    await b.manager.flushNow();

    expect(calendar.live()).toHaveLength(1);
    expect(calendar.live()[0]?.body.summary).toBe('Client | 2h 0m | 40 EUR');
    expect(calendar.calendars.size).toBe(1);
  });

  it('a delete finds the calendar on a device that does not know it', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    const b = await device();
    await b.pull();
    await updateSettings(b.db, { hourtrackCalendarId: null });

    await deleteEntry(b.db, ENTRY_ID);
    await b.run(deleted(EVENT_ID));

    expect(calendar.live()).toHaveLength(0);
    expect(calendar.calendars.size).toBe(1);
  });

  it('an insert whose answer was lost is adopted on retry', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    calendar.loseNextInsertAnswer = true;
    await a.run(created);
    expect((await a.entry())?.syncStatus).toBe('error');

    await a.manager.flushNow();

    expect(calendar.live()).toHaveLength(1);
    expect(await a.entry()).toMatchObject({ googleEventId: EVENT_ID, syncStatus: 'synced' });
  });

  it.each([
    ['restores', false],
    ['replaces', true],
  ])('%s an event deleted earlier under the same id', async (_name, refuseRestore) => {
    calendar.refuseRestore = refuseRestore;
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    await updateCard(a.db, 'card-1', { isArchived: true });
    const bulk: Op = { op: 'bulkUpdateCardEvents', entityType: 'card', entityId: 'card-1' };
    await a.run(bulk);
    expect(calendar.live()).toHaveLength(0);
    expect((await a.entry())?.googleEventId).toBeNull();

    await updateCard(a.db, 'card-1', { isArchived: false });
    await a.run(updated);

    expect(calendar.live()).toHaveLength(1);
    expect((await a.entry())?.googleEventId).toBe(calendar.live()[0]?.id);
  });

  it('two devices replace a deleted calendar with one', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    const b = await device();
    await b.pull();
    calendar.removeCalendar('cal-1');

    const second = { ...(await a.entry())!, googleEventId: null };
    await createEntry(a.db, { ...second, id: crypto.randomUUID() });
    const third = crypto.randomUUID();
    await createEntry(b.db, { ...second, id: third });
    const [newOnA] = await a.db.entries.where('id').notEqual(ENTRY_ID).toArray();
    await a.run({ ...created, entityId: newOnA!.id });
    await b.run({ ...created, entityId: third });

    expect(calendar.calendars.size).toBe(1);
    expect(calendar.live()).toHaveLength(2);
  });

  it('creates no calendar while the list cannot be read, then recovers', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    calendar.listStatus = 503;
    await a.run(created);
    expect(calendar.calendars.size).toBe(0);
    expect(a.manager.getStatus()).toBe('error');

    calendar.listStatus = 200;
    await a.manager.flushNow();
    expect(calendar.live()).toHaveLength(1);
  });
});

describe('US2 — review findings', () => {
  it('creates the calendar when Google never lets the app list them', async () => {
    calendar.listStatus = 403;
    calendar.listError = 'ACCESS_TOKEN_SCOPE_INSUFFICIENT';
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    const b = await device();
    await b.pull();
    await updateEntry(b.db, ENTRY_ID, { durationMin: 120 });
    await b.run(updated);

    expect(calendar.calendars.size).toBe(1);
    expect(calendar.live()).toHaveLength(1);
  });

  /** cal-1 was deleted; A moved to cal-2; B still points at cal-1. */
  async function staleDevice() {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    const b = await device();
    await b.pull();
    calendar.removeCalendar('cal-1');
    await tick();
    await updateEntry(a.db, ENTRY_ID, { durationMin: 120 });
    await a.run(updated);
    expect(calendar.live().map((e) => e.calendarId)).toEqual(['cal-2']);
    return { a, b };
  }

  it('an edit from a device with the old calendar reaches the new one', async () => {
    const { b } = await staleDevice();
    await updateEntry(b.db, ENTRY_ID, { durationMin: 180 });
    await b.manager.enqueue(updated);
    await b.manager.flushNow();
    expect(calendar.live().map((e) => e.body.summary)).toEqual(['Client | 3h 0m | 60 EUR']);
    expect((await b.entry())?.googleEventId).toBe(EVENT_ID);
  });

  it('a delete from a device with the old calendar reaches the new one', async () => {
    const { b } = await staleDevice();
    await deleteEntry(b.db, ENTRY_ID);
    await b.manager.enqueue(deleted(EVENT_ID));
    await b.manager.flushNow();
    expect(calendar.live()).toHaveLength(0);
  });

  it('a pull brings the new calendar to the other device', async () => {
    const { b } = await staleDevice();
    await b.pull();
    expect((await getSettings(b.db))?.hourtrackCalendarId).toBe('cal-2');
  });
});

describe('US3 — two tabs', () => {
  it('run each queued op once', async () => {
    const locks = fakeLocks();
    const tab1 = await device(undefined, locks);
    const tab2 = await device(tab1.db, locks);
    await addCardAndEntry(tab1.db);
    await tab1.manager.enqueue(created);

    await Promise.all([tab1.manager.flushNow(), tab2.manager.flushNow()]);

    expect(calendar.calls.filter((c) => c === 'POST /calendars')).toHaveLength(1);
    expect(calendar.calls.filter((c) => c.endsWith('/events'))).toHaveLength(1);
  });

  it('still sync when the browser refuses the lock', async () => {
    const refused = {
      request: () => Promise.reject(new DOMException('no', 'SecurityError')),
    } as unknown as LockManager;
    const a = await device(undefined, refused);
    await addCardAndEntry(a.db);
    await a.run(created);
    expect(calendar.live()).toHaveLength(1);
  });
});

describe('US4 — calendar turned off', () => {
  it('a device that learns of it during its own push sends nothing', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    const b = await device();
    await b.pull();
    await updateSettings(a.db, { calendarOff: true });
    await a.run();
    const before = calendar.calls.length;

    await updateEntry(b.db, ENTRY_ID, { durationMin: 180 });
    await b.run(updated);

    expect(calendar.calls).toHaveLength(before);
    expect(await b.db.syncQueue.count()).toBe(1);
  });

  it('sends nothing while off and catches up once on', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    await updateSettings(a.db, { calendarOff: true });
    const before = calendar.calls.length;

    await updateEntry(a.db, ENTRY_ID, { durationMin: 180 });
    await a.run(updated);
    expect(calendar.calls).toHaveLength(before);
    expect(a.manager.getStatus()).toBe('idle');
    expect((await a.entry())?.googleEventId).toBe(EVENT_ID);

    await updateSettings(a.db, { calendarOff: false });
    await a.run();
    expect(calendar.live()).toHaveLength(1);
    expect(calendar.live()[0]?.body.summary).toBe('Client | 3h 0m | 60 EUR');
    expect(await a.db.syncQueue.count()).toBe(0);
  });

  it('is off on the other device too, which drains its queue when it is turned on', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    await updateSettings(a.db, { calendarOff: true });
    await a.run();
    const b = await device();
    await b.pull();
    expect((await getSettings(b.db))?.calendarOff).toBe(true);
    await deleteEntry(b.db, ENTRY_ID);
    await b.run(deleted(EVENT_ID));
    expect(calendar.live()).toHaveLength(1);

    await tick();
    await updateSettings(a.db, { calendarOff: false });
    await a.run();
    await b.pull();
    await b.manager.flushNow();
    expect(calendar.live()).toHaveLength(0);
  });
});

describe('spec 020 — a restore other devices cannot undo', () => {
  /** A and B in sync: the backup's entry edited since, plus an entry the backup lacks. */
  async function restoredWorld() {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    const backup = JSON.parse(JSON.stringify(await buildSnapshot(a.db))) as DriveSnapshot;
    await tick();
    await updateEntry(a.db, ENTRY_ID, { durationMin: 300 });
    const extra = crypto.randomUUID();
    await createEntry(a.db, { ...(await a.entry())!, id: extra, googleEventId: null });
    await a.run(updated, { ...created, entityId: extra });
    const b = await device();
    await b.pull();
    await tick();
    const restore = async () => {
      await a.pull();
      await applySnapshot(backup, a.db);
      // The calendar ops wait a few seconds for the push; the test does not.
      await a.db.syncQueue.toCollection().modify({ nextAttemptAt: 0 });
      await a.run();
    };
    return { a, b, extra, restore };
  }
  const state = async (d: Device) =>
    (await d.db.entries.toArray()).map((e) => [e.id, e.durationMin]);

  it('both devices end with exactly the backup, and the calendar follows', async () => {
    const { a, b, restore } = await restoredWorld();
    expect(calendar.live()).toHaveLength(2);

    await restore();
    await b.pull();
    await a.pull();

    expect(await state(a)).toEqual([[ENTRY_ID, 60]]);
    expect(await state(b)).toEqual([[ENTRY_ID, 60]]);
    expect(calendar.live().map((e) => e.body.summary)).toEqual(['Client | 1h 0m | 20 EUR']);
  });

  it('beats an edit made before it, loses to one made after', async () => {
    const { b, restore } = await restoredWorld();
    await updateEntry(b.db, ENTRY_ID, { durationMin: 420 });
    await tick();
    await restore();
    await b.run();
    expect(await state(b)).toEqual([[ENTRY_ID, 60]]);

    await tick();
    await updateEntry(b.db, ENTRY_ID, { durationMin: 90 });
    await b.run();
    expect(await state(b)).toEqual([[ENTRY_ID, 90]]);
  });

  it('brings back a deleted entry with one event, even with its delete still queued', async () => {
    const { a, b, restore } = await restoredWorld();
    await deleteEntry(a.db, ENTRY_ID);
    await a.run();
    await a.manager.enqueue(deleted(EVENT_ID));

    await restore();
    await b.pull();

    expect(await state(b)).toEqual([[ENTRY_ID, 60]]);
    expect(calendar.live().map((e) => e.id)).toEqual([EVENT_ID]);
    expect(await a.entry()).toMatchObject({ googleEventId: EVENT_ID, syncStatus: 'synced' });
  });

  it('wins over a device whose clock runs ahead', async () => {
    const { a, b, restore } = await restoredWorld();
    const ahead = new Date(Date.now() + 3_600_000).toISOString();
    await b.db.entries.update(ENTRY_ID, { durationMin: 480, updatedAt: ahead });
    await b.run();
    await restore();
    await b.pull();
    expect(await state(a)).toEqual([[ENTRY_ID, 60]]);
    expect(await state(b)).toEqual([[ENTRY_ID, 60]]);

    // Every restored row now carries a stamp ahead of the clock; later writes still win.
    await updateEntry(a.db, ENTRY_ID, { durationMin: 90 });
    await a.run();
    await b.pull();
    expect(await state(b)).toEqual([[ENTRY_ID, 90]]);
    await deleteEntry(b.db, ENTRY_ID);
    await b.run();
    await a.pull();
    expect(await state(a)).toEqual([]);
    expect(await state(b)).toEqual([]);
  });

  it('keeps the event when the other device still had its delete queued', async () => {
    const { b, restore } = await restoredWorld();
    await deleteEntry(b.db, ENTRY_ID);
    await tick();
    await restore();
    await b.run(deleted(EVENT_ID));
    expect(await state(b)).toEqual([[ENTRY_ID, 60]]);
    expect(calendar.live().map((e) => e.id)).toEqual([EVENT_ID]);
  });

  it('sends nothing for a card whose rate history did not change', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await updateCard(a.db, 'card-1', { previousRates: [] });
    await a.run(created);
    const past = { rateType: 'hourly', hourlyRate: 10, fixedTotal: null, monthlyTotal: null };
    for (const previousRates of [[], [{ ...past, before: '2026-01-01' }]] as PastRate[][]) {
      await updateCard(a.db, 'card-1', { previousRates });
      const same = JSON.parse(JSON.stringify(await buildSnapshot(a.db))) as DriveSnapshot;
      const checked = validateSnapshot(same);
      if (!checked.ok) throw new Error('invalid snapshot');
      await applySnapshot(checked.snapshot, a.db);
      expect(await a.db.syncQueue.count()).toBe(0);
      expect((await a.db.cards.get('card-1'))?.previousRates).toEqual(previousRates);
    }
  });

  it('still removes the event of a reminder that is done', async () => {
    const a = await device();
    await updateSettings(a.db, { hourtrackCalendarId: 'cal-1' });
    await createReminder(a.db, {
      id: 'r1',
      text: 'Pay',
      dueDate: '2099-01-01',
      dueMinutes: 600,
      doneAt: '2026-12-01T00:00:00.000Z',
      googleEventId: 'ev-r1',
      syncStatus: 'synced',
      syncError: null,
      notifiedAt: null,
    });
    const op = { op: 'deleteReminderEvent', entityType: 'reminder', entityId: 'r1' } as const;
    await a.manager.enqueue({ ...op, payload: { googleEventId: 'ev-r1' } });
    await applySnapshot(await buildSnapshot(a.db), a.db);
    expect(await a.db.syncQueue.toArray()).toMatchObject([
      { ...op, payload: { googleEventId: 'ev-r1' } },
    ]);
  });
});

describe('spec 021 — a new rate reaches the calendar', () => {
  const bulk: Op = { op: 'bulkUpdateCardEvents', entityType: 'card', entityId: 'card-1' };
  const newRate = (card: Card) => changeRate(card, { ...card, hourlyRate: 50 }, '2026-12-11');

  it('each event shows the amount at the rate of its day', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    const later = crypto.randomUUID();
    await createEntry(a.db, { ...(await a.entry())!, id: later, date: '2026-12-11' });
    await a.run(created, { ...created, entityId: later });
    await updateCard(a.db, 'card-1', newRate);
    await a.run(bulk);
    expect(calendar.live().map((e) => e.body.summary)).toEqual([
      'Client | 1h 0m | 20 EUR',
      'Client | 1h 0m | 50 EUR',
    ]);
  });

  it('puts the events into a new calendar when the old one was deleted', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    calendar.removeCalendar('cal-1');
    await a.run(bulk);
    expect(calendar.live().map((e) => e.calendarId)).toEqual(['cal-2']);
    expect(await a.entry()).toMatchObject({ googleEventId: EVENT_ID, syncStatus: 'synced' });
  });
});

describe('an event that must not get lost', () => {
  const bulk: Op = { op: 'bulkUpdateCardEvents', entityType: 'card', entityId: 'card-1' };
  it('a card update after another op replaced the calendar keeps its events', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    calendar.removeCalendar('cal-1');
    const x = crypto.randomUUID();
    await createEntry(a.db, {
      ...(await a.entry())!,
      id: x,
      googleEventId: null,
      syncStatus: 'pending',
    });
    await a.run({ ...created, entityId: x }, bulk);
    expect(await a.entry()).toMatchObject({ googleEventId: EVENT_ID, syncStatus: 'synced' });
    expect(calendar.live()).toHaveLength(2);
  });
  it('a card update into a new calendar survives a failed insert', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    calendar.removeCalendar('cal-1');
    const real = calendar.fetchImpl;
    let failed = false;
    vi.spyOn(calendar, 'fetchImpl').mockImplementation(async (i, init) => {
      if (!failed && init?.method === 'POST' && String(i).includes('/events')) {
        failed = true;
        return new Response('{}', { status: 503 });
      }
      return real(i, init);
    });
    await a.run(bulk);
    await a.manager.flushNow();
    expect(failed).toBe(true);
    expect(await a.entry()).toMatchObject({ googleEventId: EVENT_ID, syncStatus: 'synced' });
    expect(calendar.live()).toHaveLength(1);
  });
  it('a restored entry gets its event though another device still had the dead id', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    const backup = JSON.parse(JSON.stringify(await buildSnapshot(a.db))) as DriveSnapshot;
    const b = await device();
    await b.pull();
    await tick();
    await deleteEntry(a.db, ENTRY_ID);
    await a.run(deleted(EVENT_ID));
    expect(calendar.live()).toHaveLength(0);
    await tick();
    await a.pull();
    await applySnapshot(backup, a.db);
    await a.run(); // the push only: calendar ops wait 5 s
    await b.pull();
    await updateCard(b.db, 'card-1', { defaultNote: 'n' });
    await b.run();
    await a.db.syncQueue.toCollection().modify({ nextAttemptAt: 0 });
    await a.run();
    expect(calendar.live().map((e) => e.id)).toEqual([EVENT_ID]);
    expect((await a.entry())?.googleEventId).toBe(EVENT_ID);
  });

  it('a card out of the archive gets its events back only when asked (spec 026)', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    await updateCard(a.db, 'card-1', { isArchived: true });
    await a.run(bulk);
    expect(calendar.live()).toHaveLength(0);
    await updateCard(a.db, 'card-1', { isArchived: false });
    await a.run(bulk);
    expect(calendar.live()).toHaveLength(0);

    const ask: Op = { ...bulk, payload: { recreateMissing: true } };
    await a.run(ask);
    await a.run(ask);
    expect(calendar.live().map((e) => e.id)).toEqual([EVENT_ID]);
    expect(await a.entry()).toMatchObject({ googleEventId: EVENT_ID, syncStatus: 'synced' });
  });

  it('asking for events also revives one deleted by hand, whatever Google answers', async () => {
    for (const patchesDeleted of [false, true]) {
      calendar = new FakeCalendar();
      drive = new FakeDrive();
      calendar.patchesDeleted = patchesDeleted;
      const a = await device();
      await addCardAndEntry(a.db);
      await a.run(created);
      calendar.live()[0]!.status = 'cancelled';
      await a.run({ ...bulk, payload: { recreateMissing: true } });
      expect(calendar.live()).toHaveLength(1);
    }
  });

  it.each([true, false])(
    'the second edit after a removal by hand returns the event (Google answers 200: %s)',
    async (patchesDeleted) => {
      calendar.patchesDeleted = patchesDeleted;
      const a = await device();
      await addCardAndEntry(a.db);
      await a.run(created);
      calendar.live()[0]!.status = 'cancelled';

      await updateEntry(a.db, ENTRY_ID, { durationMin: 90 });
      await a.run(updated);
      expect(calendar.live()).toHaveLength(0);
      expect(await a.entry()).toMatchObject({ googleEventId: null, syncStatus: 'synced' });

      await updateEntry(a.db, ENTRY_ID, { durationMin: 120 });
      await a.run(updated);
      expect(calendar.live().map((e) => e.body.summary)).toEqual(['Client | 2h 0m | 40 EUR']);
      expect(await a.entry()).toMatchObject({ googleEventId: EVENT_ID });
    },
  );

  it('a restore after the calendar was replaced brings the event to the new one', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    const backup = JSON.parse(JSON.stringify(await buildSnapshot(a.db))) as DriveSnapshot;
    await updateEntry(a.db, ENTRY_ID, { durationMin: 90 });
    await a.run(updated);
    calendar.removeCalendar('cal-1');
    const other = crypto.randomUUID();
    await createEntry(a.db, { ...(await a.entry())!, id: other, googleEventId: null });
    await a.run({ ...created, entityId: other });
    await tick();
    await applySnapshot(backup, a.db);
    await a.db.syncQueue.toCollection().modify({ nextAttemptAt: 0 });
    await a.run();
    expect(calendar.live().map((e) => e.id)).toEqual([EVENT_ID]);
  });

  it('an event removed by hand stays removed after a failed call', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    calendar.live()[0]!.status = 'cancelled';
    const real = calendar.fetchImpl;
    let failed = false;
    vi.spyOn(calendar, 'fetchImpl').mockImplementation(async (i, init) => {
      if (!failed && init?.method === 'PATCH') {
        failed = true;
        return new Response('{}', { status: 503 });
      }
      return real(i, init);
    });
    await a.run(updated);
    await a.manager.flushNow();
    expect(failed).toBe(true);
    expect(calendar.live()).toHaveLength(0);
  });

  it('an event removed by hand stays removed though its calendar was once replaced', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    await tick();
    calendar.removeCalendar('cal-1');
    await a.run(bulk);
    expect(calendar.live()).toHaveLength(1);
    await tick();
    calendar.live()[0]!.status = 'cancelled';
    await a.run(updated);
    expect(calendar.live()).toHaveLength(0);
  });

  it('an event the user removed in Google is not added again', async () => {
    const a = await device();
    await addCardAndEntry(a.db);
    await a.run(created);
    calendar.live()[0]!.status = 'cancelled';
    await a.run(bulk);
    expect(calendar.live()).toHaveLength(0);
    expect(await a.entry()).toMatchObject({ googleEventId: null, syncStatus: 'synced' });
  });
});
