import 'fake-indexeddb/auto';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import '@/lib/i18n/i18n';
import type * as gisClientModule from '@/lib/google/gisClient';

vi.mock('@/lib/google/gisClient', async (importOriginal) => ({
  ...(await importOriginal<typeof gisClientModule>()),
  signIn: vi.fn(),
  getUserInfo: vi.fn(),
}));

import {
  claimData,
  createCard,
  db,
  getDataOwner,
  getSettings,
  initDB,
  replaceDataOwner,
  updateSettings,
  enqueueSyncOp,
} from '@/lib/db';
import { getUserInfo, signIn as gisSignIn } from '@/lib/google/gisClient';
import { clearTokens, getTokens } from '@/lib/google/tokenStore';

import { AuthProvider } from './AuthProvider';
import { useAuth, type AuthContextValue } from './authContext';

/** Spec 022 US1 — signing in with an account the local data does not belong to. */

let auth: AuthContextValue;
function Probe() {
  auth = useAuth();
  return null;
}
const reload = vi.fn();
const exclusive = vi.fn((task: () => Promise<unknown>) => task());

beforeEach(async () => {
  await Promise.all(db.tables.map((table) => table.clear()));
  await initDB(db);
  vi.spyOn(window.location, 'reload').mockImplementation(reload);
  vi.mocked(gisSignIn).mockResolvedValue({
    access_token: 'AT-B',
    expires_in: 3600,
    scope: 's',
    token_type: 'Bearer',
  });
  vi.mocked(getUserInfo).mockResolvedValue({ sub: 'b', email: 'b@example.com' });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider exclusive={exclusive as never}>
        <Probe />
      </AuthProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(auth.status).toBe('anonymous'));
});

afterEach(async () => {
  await act(() => clearTokens());
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

async function dataOfA() {
  await claimData(db, 'a@example.com');
  await updateSettings(db, { theme: 'dark', hourtrackCalendarId: 'cal-a', driveDataFileId: 'f-a' });
  await createCard(db, {
    id: 'c1',
    name: 'Raquel',
    color: '#2563EB',
    defaultDurationMin: 60,
    defaultStartMinutes: 540,
    rateType: 'hourly',
    hourlyRate: 10,
    fixedTotal: null,
    monthlyTotal: null,
    defaultNote: null,
    isArchived: false,
    archivedAt: null,
  });
  await enqueueSyncOp(db, { op: 'pushDataJson', entityType: 'card', entityId: 'c1' });
}

/** Starts the sign-in and waits for the question; `done` settles after the answer. */
async function startSignIn(): Promise<{ done: Promise<void> }> {
  let done!: Promise<void>;
  act(() => {
    done = auth.signIn();
  });
  await screen.findByTestId('other-account-dialog');
  return { done };
}
const answer = (name: string) => userEvent.click(screen.getByRole('button', { name }));

describe('signing in with another account', () => {
  it('names both accounts and the pending changes, and stores nothing yet', async () => {
    await dataOfA();
    const { done } = await startSignIn();
    const dialog = screen.getByTestId('other-account-dialog');
    expect(dialog).toHaveTextContent('a@example.com');
    expect(dialog).toHaveTextContent('b@example.com');
    expect(screen.getByRole('alert')).toHaveTextContent('1');
    expect(await getTokens()).toBeNull();
    await answer('Cancel sign-in');
    await done;
  });

  it('cancel keeps the data and stays signed out', async () => {
    await dataOfA();
    const { done } = await startSignIn();
    await answer('Cancel sign-in');
    await done;
    expect(await getTokens()).toBeNull();
    expect(await db.cards.count()).toBe(1);
    expect(await db.syncQueue.count()).toBe(1);
    expect(await getDataOwner(db)).toBe('a@example.com');
    expect(reload).not.toHaveBeenCalled();
  });

  it('replace clears the data under the sync lock, keeps the looks and signs in', async () => {
    await dataOfA();
    const { done } = await startSignIn();
    await answer('Replace data');
    await done;
    expect(exclusive).toHaveBeenCalledTimes(1);
    expect(await db.cards.count()).toBe(0);
    expect(await db.syncQueue.count()).toBe(0);
    expect(await getDataOwner(db)).toBe('b@example.com');
    expect((await getTokens())?.accessToken).toBe('AT-B');
    expect(await getSettings(db)).toMatchObject({
      theme: 'dark',
      hourtrackCalendarId: null,
      driveDataFileId: null,
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('an account that cannot be verified is refused', async () => {
    await dataOfA();
    vi.mocked(getUserInfo).mockRejectedValue(new Error('offline'));
    await expect(auth.signIn()).rejects.toThrow('offline');
    expect(await getTokens()).toBeNull();
  });

  it('the owner signs in without a question, whatever the letter case', async () => {
    await dataOfA();
    vi.mocked(getUserInfo).mockResolvedValue({ sub: 'a', email: 'A@example.com' });
    await act(() => auth.signIn());
    expect((await getTokens())?.accessToken).toBe('AT-B');
    expect(await db.cards.count()).toBe(1);
  });

  it('a new device asks nothing and remembers the account', async () => {
    await act(() => auth.signIn());
    await waitFor(async () => expect(await getDataOwner(db)).toBe('b@example.com'));
    expect((await getTokens())?.email).toBe('b@example.com');
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('whose data this is, when it cannot be told', () => {
  it('an account that cannot be verified is not signed in, owner known or not', async () => {
    vi.mocked(getUserInfo).mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(auth.signIn()).rejects.toThrow('Failed to fetch');
    expect(await getTokens()).toBeNull();
  });

  it('a switch made in another tab reloads this one', async () => {
    await claimData(db, 'a@example.com');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(reload).not.toHaveBeenCalled();
    await replaceDataOwner(db, 'b@example.com');
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });
});
