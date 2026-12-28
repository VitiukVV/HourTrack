import { useEffect, useState } from 'react';

import { useAuth } from '@/features/auth/authContext';
import { useSettingsQuery } from '@/features/settings/useSettings';
import { SYNC_UPDATE_REQUIRED } from '@/features/sync/syncErrorMessage';
import { useSyncStatus } from '@/features/sync/useSyncStatus';
import { SCOPE_DRIVE_APPDATA } from '@/lib/google/config';

/** Retries usually win within this time. */
const FAILING_MS = 60_000;
/** Nothing exchanged with Drive for this long. Not waited for once the token has expired. */
const STALE_MS = 60 * 60_000;

export type SyncTrouble =
  { kind: 'sign-in-lost' } | { kind: 'failing'; error: string | undefined; signInHelps: boolean };

/** Spec 022 — a sync problem that will not pass by itself, or null. */
export function useSyncTrouble(): SyncTrouble | null {
  const { tokens } = useAuth();
  const { status, lastError } = useSyncStatus();
  const lastSyncAt = useSettingsQuery().data?.lastSyncAt ?? null;
  const [failingLong, setFailingLong] = useState(false);

  // A retry shows as 'syncing' in between, so only success or going offline ends
  // the failure.
  const recovered = status === 'idle' || status === 'offline';
  const [failing, setFailing] = useState(false);
  useEffect(() => {
    if (status === 'error') setFailing(true);
    else if (recovered) setFailing(false);
  }, [status, recovered]);
  useEffect(() => {
    if (!failing) {
      setFailingLong(false);
      return;
    }
    const timer = setTimeout(() => setFailingLong(true), FAILING_MS);
    return () => clearTimeout(timer);
  }, [failing]);

  if (!tokens || status === 'offline') return null;
  if (tokens.signInLost) return { kind: 'sign-in-lost' };
  if (!failingLong || recovered || lastError === SYNC_UPDATE_REQUIRED) return null;
  // An expired token that could not be renewed will not pass by itself.
  if (tokens.accessTokenExpiresAt < Date.now()) return { kind: 'sign-in-lost' };
  if (lastSyncAt && Date.now() - Date.parse(lastSyncAt) < STALE_MS) return null;
  return {
    kind: 'failing',
    error: lastError,
    signInHelps: !tokens.scope.split(' ').includes(SCOPE_DRIVE_APPDATA),
  };
}
