import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import {
  getUserInfo,
  normalizeExpiresIn,
  revoke as revokeGoogleToken,
  signIn as gisSignIn,
} from '@/lib/google/gisClient';
import {
  clearTokens,
  setTokens,
  setUserProfile,
  subscribe as subscribeTokens,
  type AuthTokens,
} from '@/lib/google/tokenStore';
import { startTokenRefresh } from '@/lib/google/tokenRefresh';
import {
  claimData,
  db,
  getDataOwner,
  getSettings,
  replaceDataOwner,
  summarizeLocalData,
  updateSettings,
  watchDataOwner,
} from '@/lib/db';

import { AuthContext, type AuthContextValue, type AuthStatus, type AuthUser } from './authContext';
import { OtherAccountDialog, type OtherAccountQuestion } from './OtherAccountDialog';

interface AuthProviderProps {
  children: ReactNode;
  /** Runs a task while no sync is running (the sync lock). */
  exclusive?: <T>(task: () => Promise<T>) => Promise<T>;
}

const runNow = <T,>(task: () => Promise<T>): Promise<T> => task();

/**
 * Note whose data this is, and the first login ever: S13 onboarding uses the
 * marker to decide whether to launch the tour.
 */
async function recordSignIn(email: string): Promise<void> {
  await claimData(db, email);
  const settings = await getSettings(db);
  if (settings && !settings.firstLoginAt) {
    await updateSettings(db, { firstLoginAt: new Date().toISOString() });
  }
}

/**
 * React provider for the auth state machine. Subscribes to the token store
 * for cross-component updates, starts the refresh worker when authed, and
 * exposes `signIn` / `signOut` callbacks.
 *
 * Logout flow per spec (PROJECT_PLAN section 9.1):
 *   1. Revoke the access token at Google (best-effort, may fail offline)
 *   2. Clear the Dexie `authTokens` row
 *   3. Invalidate every protected TanStack Query so the next render does not
 *      flash stale user-scoped data
 *   4. Status transitions to `'anonymous'` via the tokenStore subscription
 */
export function AuthProvider({ children, exclusive = runNow }: AuthProviderProps) {
  const [question, setQuestion] = useState<OtherAccountQuestion | null>(null);
  const [tokens, setTokensState] = useState<AuthTokens | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const qc = useQueryClient();
  const { t } = useTranslation();
  // We need a stable reference to the refresh-loop disposer so we can stop
  // the previous loop when tokens change or on unmount.
  const stopRefreshRef = useRef<(() => void) | null>(null);

  // Subscribe to tokenStore changes. The subscribe helper fires the listener
  // immediately with the current snapshot, so we don't need a separate
  // initial read.
  useEffect(() => {
    const unsub = subscribeTokens((next) => {
      setTokensState(next);
      if (next) {
        setStatus('authed');
      } else {
        setStatus('anonymous');
        setUser(null);
      }
    });
    return unsub;
  }, []);

  // Another tab switched accounts: this one still shows the previous account's
  // state, and an open form could save into the new one's data.
  const switchingRef = useRef(false);
  useEffect(
    () =>
      watchDataOwner(db, () => {
        if (!switchingRef.current) window.location.reload();
      }),
    [],
  );

  // Fetch user-info on first authed transition. The result is also cached
  // into the tokenStore row so a page reload doesn't trigger a fresh fetch.
  useEffect(() => {
    if (!tokens) return;
    // If we already have cached profile data, use it without re-fetching.
    if (tokens.email) {
      setUser({
        email: tokens.email,
        name: tokens.name,
        picture: tokens.picture,
      });
      recordSignIn(tokens.email).catch((err: unknown) => {
        console.error('[auth] could not record the sign-in', err);
      });
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const info = await getUserInfo(tokens.accessToken);
        if (cancelled) return;
        const next: AuthUser = {
          email: info.email,
          name: info.name ?? null,
          picture: info.picture ?? null,
        };
        setUser(next);
        await setUserProfile({
          email: next.email,
          name: next.name,
          picture: next.picture,
        });
        await recordSignIn(info.email);
      } catch (err) {
        // Surface to console; the AuthProvider still considers the user
        // authed (access token works for protected calls), only the profile
        // display is missing.
        console.warn('[auth] getUserInfo failed', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tokens]);

  // Manage the refresh loop. Start on transition into `authed`; stop when
  // tokens go away or component unmounts.
  useEffect(() => {
    if (!tokens) {
      if (stopRefreshRef.current) {
        stopRefreshRef.current();
        stopRefreshRef.current = null;
      }
      return;
    }
    // Stop any previous loop before starting a new one (idempotent).
    if (stopRefreshRef.current) {
      stopRefreshRef.current();
    }
    stopRefreshRef.current = startTokenRefresh({
      onAuthLost: () => {
        // Surfaced through the tokenStore subscription: the worker marked the
        // session `signInLost`, and the shell shows a banner.
      },
      onScopeNarrowed: () => {
        // Drive access removed at myaccount.google.com WHILE the session is
        // running. The bootstrap toast (app/providers/SyncOrchestrator) only fires at sign-in, so without
        // this the sync badge stays green over a Drive nobody is writing to.
        toast.error(t('sync.reconsentRequired'));
      },
    });
    return () => {
      if (stopRefreshRef.current) {
        stopRefreshRef.current();
        stopRefreshRef.current = null;
      }
    };
    // We deliberately re-run only when the access token identity changes —
    // not on every cached profile re-write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokens?.accessToken]);

  // Signing in again after Google ended the session: preselect the account.
  const accountHint = tokens?.email ?? undefined;
  const signIn = useMemo(
    () => async (): Promise<void> => {
      const res = await gisSignIn({ hint: accountHint });
      const owner = await getDataOwner(db);
      // A failure ends the sign-in: whose data this is must never be a guess.
      const info = await getUserInfo(res.access_token);
      const session = {
        accessToken: res.access_token,
        accessTokenExpiresAt: Date.now() + normalizeExpiresIn(res.expires_in) * 1000,
        refreshToken: res.refresh_token ?? null,
        idToken: res.id_token ?? null,
        scope: res.scope,
        email: info.email,
        name: info.name ?? null,
        picture: info.picture ?? null,
      };

      if (owner && owner.toLowerCase() !== info.email.toLowerCase()) {
        const { isEmpty, pendingChanges } = await summarizeLocalData(db);
        const replace =
          isEmpty ||
          (await new Promise<boolean>((answer) => {
            setQuestion({ owner, email: info.email, pendingChanges, answer });
          }).finally(() => setQuestion(null)));
        if (!replace) return;
        switchingRef.current = true;
        await exclusive(async () => {
          await replaceDataOwner(db, info.email);
          await setTokens(session);
        }).catch((err: unknown) => {
          switchingRef.current = false;
          throw err;
        });
        // Stores and the sync manager still hold the other account's state.
        window.location.reload();
        return;
      }
      await setTokens(session);
    },
    [accountHint, exclusive],
  );

  const signOut = useMemo(
    () => async (): Promise<void> => {
      const current = tokens;
      if (current) {
        // Revoke is best-effort. We do not block local sign-out on its
        // success — offline users should still be able to log out.
        await revokeGoogleToken(current.accessToken).catch(() => {
          /* swallow */
        });
      }
      await clearTokens();
      // Drop every cached server read (the Drive backup list): the next
      // account must not see the previous one's data. Dexie reads are live
      // and not cached here (spec 006).
      qc.clear();
    },
    // qc is stable across renders; tokens reference is the live snapshot we
    // want at signOut call time. The closure capture is intentional.
    [tokens, qc],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, tokens, signIn, signOut }),
    [status, user, tokens, signIn, signOut],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      <OtherAccountDialog question={question} />
    </AuthContext.Provider>
  );
}

// `useAuth` and the auth types live in `./authContext` so that this module
// only exports React components (Fast Refresh constraint). Consumers should
// import from `@/features/auth/authContext`.
