import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import '@/lib/i18n/i18n';
import { SCOPE_DRIVE_APPDATA } from '@/lib/google/config';

const h = vi.hoisted(() => ({
  tokens: null as Record<string, unknown> | null,
  sync: { status: 'idle', lastError: undefined as string | undefined },
  lastSyncAt: null as string | null,
  signIn: vi.fn(() => Promise.resolve()),
  flushNow: vi.fn(() => Promise.resolve()),
  pullNow: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/features/auth/authContext', () => ({
  useAuth: () => ({ tokens: h.tokens, signIn: h.signIn }),
}));
vi.mock('@/features/sync/useSyncStatus', () => ({ useSyncStatus: () => h.sync }));
vi.mock('@/features/settings/useSettings', () => ({
  useSettingsQuery: () => ({ data: { lastSyncAt: h.lastSyncAt } }),
}));
vi.mock('@/features/sync/SyncManager', () => ({
  getSyncManager: () => ({ flushNow: h.flushNow, pullNow: h.pullNow }),
}));

import { SyncTroubleBanner } from './SyncTroubleBanner';

/** Spec 022 US2/US3 — the banner shows only for trouble that needs the user. */

const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const banner = () => screen.queryByTestId('sync-trouble-banner');

beforeEach(() => {
  vi.useFakeTimers();
  h.tokens = { accessTokenExpiresAt: Date.now() + 2 * HOUR, scope: SCOPE_DRIVE_APPDATA };
  h.sync = { status: 'error', lastError: 'Drive API error 500' };
  h.lastSyncAt = ago(2 * HOUR);
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

function renderFor(ms: number) {
  const view = render(<SyncTroubleBanner />);
  act(() => void vi.advanceTimersByTime(ms));
  return view;
}

describe('SyncTroubleBanner', () => {
  it('a lost sign-in shows at once; signing in again resumes sync', async () => {
    h.tokens = { ...h.tokens, signInLost: true };
    h.sync = { status: 'idle', lastError: undefined };
    renderFor(0);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }));
      await Promise.resolve();
    });
    expect(h.signIn).toHaveBeenCalledTimes(1);
    expect(h.flushNow).toHaveBeenCalledTimes(1);
    expect(h.pullNow).toHaveBeenCalledWith({ force: true });
  });

  it('a failure shows only once it has lasted, also across retries', () => {
    const { rerender } = renderFor(30_000);
    expect(banner()).toBeNull();
    h.sync = { status: 'syncing', lastError: undefined };
    rerender(<SyncTroubleBanner />);
    h.sync = { status: 'error', lastError: 'Drive API error 500' };
    rerender(<SyncTroubleBanner />);
    act(() => void vi.advanceTimersByTime(31_000));
    expect(banner()).toHaveTextContent('Drive API error 500');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();

    h.sync = { status: 'idle', lastError: undefined };
    rerender(<SyncTroubleBanner />);
    expect(banner()).toBeNull();
  });

  it('offers a sign-in when the token has expired', () => {
    h.tokens = { ...h.tokens, accessTokenExpiresAt: Date.now() - 1 };
    renderFor(61_000);
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeInTheDocument();
  });

  it('an expired token does not wait an hour: signing in is the only way out', () => {
    h.tokens = { ...h.tokens, accessTokenExpiresAt: Date.now() - 1 };
    h.lastSyncAt = ago(HOUR / 60);
    renderFor(30_000);
    expect(banner()).toBeNull();
    act(() => void vi.advanceTimersByTime(31_000));
    expect(banner()).not.toHaveTextContent('Drive API error 500');
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeInTheDocument();
  });

  it.each([
    ['synced within the hour', () => (h.lastSyncAt = ago(HOUR / 2))],
    ['offline', () => (h.sync = { status: 'offline', lastError: undefined })],
    ['an update is required', () => (h.sync.lastError = 'SYNC_UPDATE_REQUIRED')],
    ['signed out', () => (h.tokens = null)],
  ])('stays hidden: %s', (_name, arrange) => {
    arrange();
    renderFor(61_000);
    expect(banner()).toBeNull();
  });
});
