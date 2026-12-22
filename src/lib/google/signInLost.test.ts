import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as gisClientModule from './gisClient';

vi.mock('./gisClient', async (importOriginal) => ({
  ...(await importOriginal<typeof gisClientModule>()),
  silentReauth: vi.fn(),
}));

import { silentReauth } from './gisClient';
import { forceRenewAccessToken, getFreshAccessToken } from './tokenRefresh';
import { clearTokens, getTokens, markSignInLost, setTokens } from './tokenStore';

/** Spec 022 — a sign-in Google ended keeps the session row but is never used. */
describe('a lost sign-in', () => {
  const session = { accessToken: 'AT', accessTokenExpiresAt: Date.now() + 3_600_000, scope: 's' };
  afterEach(() => clearTokens());

  it('hands out no token and opens no pop-up', async () => {
    await setTokens(session);
    await markSignInLost('AT');
    expect((await getTokens())?.signInLost).toBe(true);
    expect(await getFreshAccessToken()).toBeNull();
    expect(await forceRenewAccessToken()).toBeNull();
    expect(silentReauth).not.toHaveBeenCalled();
  });

  it('ends with the next sign-in', async () => {
    await setTokens(session);
    await markSignInLost('AT');
    await setTokens({ ...session, accessToken: 'AT2' });
    expect(await getFreshAccessToken()).toBe('AT2');
  });

  it('does nothing when signed out', async () => {
    await markSignInLost('AT');
    expect(await getTokens()).toBeNull();
  });
});
