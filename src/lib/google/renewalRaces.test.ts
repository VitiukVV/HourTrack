/** Spec 022 — the session changes while Google is still answering a renewal. */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type * as g from './gisClient';
vi.mock('./gisClient', async (o) => ({
  ...(await o<typeof g>()),
  silentReauth: vi.fn(),
  getUserInfo: vi.fn(),
}));
import { GisFlowError, getUserInfo, silentReauth } from './gisClient';
import { forceRenewAccessToken, performRefresh, startTokenRefresh } from './tokenRefresh';
import { clearTokens, getTokens, setTokens } from './tokenStore';
import { db, getDataOwner, replaceDataOwner } from '@/lib/db';
const far = () => Date.now() + 3_600_000;
const A = { accessToken: 'AT-A', accessTokenExpiresAt: Date.now(), scope: 's', email: 'a@x.com' };
let resolve!: (v: never) => void, reject!: (e: unknown) => void;
beforeEach(() => {
  vi.mocked(silentReauth)
    .mockReset()
    .mockImplementation(
      () =>
        new Promise((a, b) => {
          resolve = a as never;
          reject = b;
        }),
    );
  vi.mocked(getUserInfo).mockResolvedValue({ sub: 'a', email: 'a@x.com' });
});
afterEach(() => clearTokens());
const tokenA2 = {
  access_token: 'AT-A2',
  expires_in: 3600,
  scope: 's',
  token_type: 'Bearer',
} as never;
it('a renewal of A that ends after the switch to B is thrown away', async () => {
  await setTokens(A);
  const p = performRefresh();
  await vi.waitFor(() => expect(silentReauth).toHaveBeenCalled());
  await replaceDataOwner(db, 'b@x.com');
  await setTokens({
    accessToken: 'AT-B',
    accessTokenExpiresAt: far(),
    scope: 's',
    email: 'b@x.com',
  });
  resolve(tokenA2);
  await p;
  const t = await getTokens();
  expect({ owner: await getDataOwner(db), email: t?.email, token: t?.accessToken }).toEqual({
    owner: 'b@x.com',
    email: 'b@x.com',
    token: 'AT-B',
  });
});
it('a renewal that ends after «Log out» does not sign in again', async () => {
  await setTokens(A);
  const p = performRefresh();
  await vi.waitFor(() => expect(silentReauth).toHaveBeenCalled());
  await clearTokens();
  resolve(tokenA2);
  await p;
  expect(await getTokens()).toBeNull();
});
it('a refusal on demand marks the sign-in lost: one pop-up, not one per sync', async () => {
  await setTokens({ ...A, accessTokenExpiresAt: far() });
  vi.mocked(silentReauth).mockRejectedValue(
    new GisFlowError('interaction_required', 'interaction_required'),
  );
  for (let i = 0; i < 5; i++) await forceRenewAccessToken();
  expect({
    popups: vi.mocked(silentReauth).mock.calls.length,
    lost: (await getTokens())?.signInLost,
  }).toEqual({ popups: 1, lost: true });
});
it('a late refusal does not touch a newer sign-in', async () => {
  await setTokens(A);
  const stop = startTokenRefresh({ computeDelay: () => 0 });
  await vi.waitFor(() => expect(silentReauth).toHaveBeenCalled());
  await setTokens({ ...A, accessToken: 'FRESH', accessTokenExpiresAt: far() });
  reject(new GisFlowError('interaction_required', 'interaction_required'));
  await new Promise((r) => setTimeout(r, 50));
  stop();
  expect(await getTokens()).toMatchObject({ accessToken: 'FRESH', signInLost: false });
});
