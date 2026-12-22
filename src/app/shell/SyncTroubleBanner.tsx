import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/authContext';
import { getSyncManager } from '@/features/sync/SyncManager';
import { syncErrorDetail } from '@/features/sync/syncErrorMessage';
import { isUserCancelledSignIn } from '@/lib/google/gisClient';

import { useSyncTrouble } from './useSyncTrouble';

/**
 * Spec 022 — says in words that this device stopped syncing. The status dot
 * stays in Settings (UR-19-10); this shows only while something needs the user.
 */
export function SyncTroubleBanner() {
  const { t } = useTranslation();
  const { signIn } = useAuth();
  const trouble = useSyncTrouble();
  const [busy, setBusy] = useState(false);

  if (!trouble) return null;
  const needsSignIn = trouble.kind === 'sign-in-lost' || trouble.signInHelps;

  const handleClick = async () => {
    setBusy(true);
    try {
      if (needsSignIn) await signIn();
      const manager = getSyncManager();
      await manager.flushNow();
      await manager.pullNow({ force: true });
    } catch (err) {
      if (isUserCancelledSignIn(err)) return;
      console.warn('[SyncTroubleBanner] action failed', err);
      toast.error(t(needsSignIn ? 'auth.login.error' : 'sync.status.error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="border-destructive/30 bg-destructive/5 mx-auto mt-4 flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 rounded-md border px-4 py-3"
      role="status"
      data-testid="sync-trouble-banner"
    >
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold">
          {t(trouble.kind === 'sign-in-lost' ? 'sync.trouble.signInLost' : 'sync.trouble.failing')}
        </p>
        <p className="text-muted-foreground break-words">{t('sync.trouble.safe')}</p>
        {trouble.kind === 'failing' && trouble.error && !needsSignIn && (
          <p className="text-muted-foreground text-xs break-words">
            {syncErrorDetail(t, trouble.error)}
          </p>
        )}
      </div>
      <Button type="button" size="sm" disabled={busy} onClick={() => void handleClick()}>
        {t(needsSignIn ? 'sync.trouble.signIn' : 'sync.trouble.retry')}
      </Button>
    </div>
  );
}
