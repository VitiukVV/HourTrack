import 'fake-indexeddb/auto';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type * as dbModule from '@/lib/db';
import { getSettings, HourTrackDB, initDB, updateSettings } from '@/lib/db';
import i18n from '@/lib/i18n/i18n';
import { SCOPE_CALENDAR_APP_CREATED } from '@/lib/google/config';

let testDb: HourTrackDB;
vi.mock('@/lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof dbModule>()),
  get db() {
    return testDb;
  },
}));
vi.mock('@/features/auth/authContext', () => ({
  useAuth: () => ({ status: 'authed', tokens: { scope: SCOPE_CALENDAR_APP_CREATED } }),
}));
const enqueueSync = vi.hoisted(() => vi.fn());
vi.mock('@/features/sync/enqueueSync', () => ({ enqueueSync }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { CalendarSection } from './CalendarSection';

beforeEach(async () => {
  await i18n.changeLanguage('en');
  testDb = new HourTrackDB(`hourtrack-calsection-${crypto.randomUUID()}`);
  await testDb.open();
  await initDB(testDb);
  await updateSettings(testDb, { hourtrackCalendarId: 'cal-1' });
  enqueueSync.mockClear();
});

afterEach(async () => {
  await testDb.delete();
});

it('turns the calendar off after a confirmation and on again, keeping its id (spec 019)', async () => {
  // The closing dialog keeps `pointer-events: none` on the body for a moment.
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CalendarSection />
    </QueryClientProvider>,
  );
  await screen.findByTestId('settings-calendar-open-link');

  await user.click(screen.getByTestId('settings-calendar-switch'));
  expect((await getSettings(testDb))?.calendarOff).toBeUndefined();
  await user.click(
    screen.getByRole('button', { name: i18n.t('googleCalendar.disconnectConfirmCta') }),
  );

  await waitFor(() =>
    expect(screen.getByTestId('settings-calendar-status')).toHaveTextContent(
      i18n.t('googleCalendar.off'),
    ),
  );
  expect(await getSettings(testDb)).toMatchObject({
    calendarOff: true,
    hourtrackCalendarId: 'cal-1',
  });
  expect(screen.getByTestId('settings-calendar-resync')).toBeDisabled();
  expect(enqueueSync).toHaveBeenCalledWith({ op: 'pushDataJson' }, 'CalendarSection');

  await user.click(screen.getByTestId('settings-calendar-switch'));
  await screen.findByTestId('settings-calendar-open-link');
  expect((await getSettings(testDb))?.calendarOff).toBe(false);
});

it('says it is connected before the first entry has created the calendar', async () => {
  await updateSettings(testDb, { hourtrackCalendarId: null });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CalendarSection />
    </QueryClientProvider>,
  );

  expect(await screen.findByTestId('settings-calendar-status')).toHaveTextContent(
    'Connected. The “HourTrack” calendar will appear after your first entry.',
  );
  expect(screen.queryByTestId('settings-calendar-open-link')).toBeNull();
});
