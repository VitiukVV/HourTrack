import type { AuthTokensRow, HourTrackDB } from '@/lib/db/schema';
import { liveQuery } from 'dexie';

import { db as singletonDb } from '@/lib/db';

/**
 * Token store backed by IndexedDB (Dexie `authTokens` v2 store).
 *
 * Public shape (`AuthTokens`) excludes the `key` discriminator that the
 * Dexie row carries; the store strips it on read and adds it on write.
 *
 * Subscribers receive the current snapshot synchronously on subscribe AND
 * on every change. Used by `AuthProvider` to drive the React `status` state
 * machine without polling Dexie.
 *
 * S31 (Security L2 correction): tokens live in IndexedDB for STRUCTURED
 * storage — this is NOT "XSS containment". IndexedDB is no safer than
 * localStorage against XSS: both are fully readable by same-origin JS. The
 * real XSS mitigations are the strict CSP (no `script-src 'unsafe-inline'`,
 * S29), zero HTML-injection sinks, and short-lived (~1h) access tokens with
 * no runtime refresh-token grant under GIS. See PROJECT_PLAN.md section 9.1.
 */

export interface AuthTokens {
  accessToken: string;
  /** Epoch ms when `accessToken` expires. */
  accessTokenExpiresAt: number;
  refreshToken: string | null;
  idToken: string | null;
  /** Space-separated granted scopes echoed by Google. */
  scope: string;
  /** Cached user profile fields. `null` until `getUserInfo` runs. */
  email: string | null;
  name: string | null;
  picture: string | null;
  /**
   * Spec 022 — Google refused to renew this sign-in. The row stays, so the app
   * keeps working on local data and queues changes, but the token is not used.
   */
  signInLost?: boolean;
}

const KEY = 'current' as const;

type Listener = (next: AuthTokens | null) => void;
const listeners = new Set<Listener>();

/** Counts this tab's writes, so a read that one overtook is not delivered. */
let writes = 0;

/** Notify all subscribers with the current snapshot. */
function emit(next: AuthTokens | null): void {
  writes += 1;
  for (const l of listeners) {
    try {
      l(next);
    } catch {
      // Listeners must not throw; swallow so one bad subscriber doesn't
      // poison the others.
    }
  }
}

function rowToTokens(row: AuthTokensRow | undefined): AuthTokens | null {
  if (!row) return null;
  const { key: _key, ...rest } = row;
  return rest;
}

/**
 * Read the current tokens, or `null` when no row exists yet.
 *
 * Takes the Dexie DB instance as the first arg (test-friendly pattern from
 * S02). Defaults to the singleton when omitted.
 */
export async function getTokens(db: HourTrackDB = singletonDb): Promise<AuthTokens | null> {
  const row = await db.authTokens.get(KEY);
  return rowToTokens(row);
}

/**
 * Persist a full or partial tokens patch. Missing fields are filled with
 * `null` (refresh/id token) or carried forward from the existing row.
 *
 * Emits to all subscribers AFTER the Dexie write resolves.
 */
export async function setTokens(
  patch: Partial<AuthTokens> & Pick<AuthTokens, 'accessToken' | 'accessTokenExpiresAt' | 'scope'>,
  db: HourTrackDB = singletonDb,
): Promise<AuthTokens> {
  const existing = await db.authTokens.get(KEY);
  const base: AuthTokens = existing
    ? rowToTokens(existing)!
    : {
        accessToken: '',
        accessTokenExpiresAt: 0,
        refreshToken: null,
        idToken: null,
        scope: '',
        email: null,
        name: null,
        picture: null,
      };
  const next: AuthTokens = {
    ...base,
    ...patch,
    signInLost: false,
  };
  const row: AuthTokensRow = { key: KEY, ...next };
  await db.authTokens.put(row);
  emit(next);
  return next;
}

/**
 * Store the result of renewing `renewed`, unless the session changed while
 * Google was answering: the user signed out, signed in again, or switched
 * accounts, here or in another tab. Then nothing is written and it returns
 * `false` — the old account's token must never reach the new one's session.
 */
export async function setRenewedTokens(
  renewed: AuthTokens,
  patch: Pick<
    AuthTokens,
    'accessToken' | 'accessTokenExpiresAt' | 'refreshToken' | 'idToken' | 'scope'
  >,
  db: HourTrackDB = singletonDb,
): Promise<boolean> {
  return updateIfCurrent(renewed.accessToken, { ...patch, signInLost: false }, db);
}

async function updateIfCurrent(
  accessToken: string,
  patch: Partial<AuthTokens>,
  db: HourTrackDB,
): Promise<boolean> {
  const next = await db.transaction('rw', db.authTokens, async () => {
    const row = await db.authTokens.get(KEY);
    if (row?.accessToken !== accessToken) return null;
    const updated: AuthTokensRow = { ...row, ...patch };
    await db.authTokens.put(updated);
    return updated;
  });
  if (next) emit(rowToTokens(next));
  return next !== null;
}

/**
 * Update the cached user profile fields (name/email/picture). Returns the
 * new merged tokens or `null` if no tokens row exists.
 */
export async function setUserProfile(
  profile: { email: string | null; name: string | null; picture: string | null },
  db: HourTrackDB = singletonDb,
): Promise<AuthTokens | null> {
  const existing = await db.authTokens.get(KEY);
  if (!existing) return null;
  const next: AuthTokensRow = {
    ...existing,
    email: profile.email,
    name: profile.name,
    picture: profile.picture,
  };
  await db.authTokens.put(next);
  const tokens = rowToTokens(next);
  emit(tokens);
  return tokens;
}

/**
 * Google ended the sign-in that `accessToken` belongs to: keep the session row
 * but mark it unusable. Returns `false`, changing nothing, when the session has
 * moved on since.
 */
export async function markSignInLost(
  accessToken: string,
  db: HourTrackDB = singletonDb,
): Promise<boolean> {
  return updateIfCurrent(accessToken, { signInLost: true }, db);
}

/**
 * Wipe the tokens row. Emits `null` to subscribers afterwards.
 */
export async function clearTokens(db: HourTrackDB = singletonDb): Promise<void> {
  await db.authTokens.delete(KEY);
  emit(null);
}

/**
 * Subscribe to token-store updates, made in this tab or another one. Returns
 * the unsubscribe function.
 *
 * The listener is invoked AFTER subscribe with the current snapshot, so
 * consumers don't need a separate initial read. Useful for the
 * `AuthProvider` effect.
 */
export function subscribe(listener: Listener, db: HourTrackDB = singletonDb): () => void {
  let last: string | undefined;
  const deliver: Listener = (next) => {
    const snapshot = JSON.stringify(next);
    if (snapshot === last) return;
    last = snapshot;
    listener(next);
  };
  listeners.add(deliver);
  // The initial snapshot, then every change, other tabs' included.
  const live = liveQuery(async () => {
    const before = writes;
    const tokens = await getTokens(db);
    return { tokens, overtaken: before !== writes };
  }).subscribe({
    next: ({ tokens, overtaken }) => {
      if (!overtaken) deliver(tokens);
    },
    error: (err: unknown) => {
      console.error('[tokenStore] could not read the session', err);
    },
  });
  return () => {
    listeners.delete(deliver);
    live.unsubscribe();
  };
}
