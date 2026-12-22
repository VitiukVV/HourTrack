import { createBrowserRouter, RouterProvider, type RouteObject } from 'react-router-dom';

import { AuthProvider } from '@/features/auth/AuthProvider';
import { AutoBackupScheduler } from '@/features/backup/AutoBackupScheduler';
import { SyncOrchestrator } from '@/app/providers/SyncOrchestrator';
import { getSyncManager } from '@/features/sync/SyncManager';
import { OnboardingProvider } from '@/features/onboarding/OnboardingProvider';

import { ROUTES, type RouteConfig } from './routes';

/**
 * Convert the shared `RouteConfig` tree (also consumed by tests under
 * `MemoryRouter`) into the `RouteObject` shape expected by
 * `createBrowserRouter`. `index: true` and `path` are mutually exclusive in
 * react-router's typings, so we collapse `{ index: true, path: '/' }` into a
 * pure `{ index: true }` object before handing it over.
 */
function toRouteObject(cfg: RouteConfig): RouteObject {
  const { index, path, element, children, errorElement } = cfg;
  if (index) {
    return {
      index: true,
      element,
    } satisfies RouteObject;
  }
  return {
    path,
    element,
    errorElement,
    children: children?.map(toRouteObject),
  } as RouteObject;
}

const router = createBrowserRouter(ROUTES.map(toRouteObject));

/**
 * Composition order matters:
 *   1. (`<QueryClientProvider>` is supplied by `App.tsx` one level up so
 *      `ThemeManager`'s `useSettingsQuery` resolves before the router
 *      mounts — see App.tsx for the why.)
 *   2. AuthProvider        -- provides `useAuth()` to RequireAuth, LoginPage,
 *      and ProfileMenu — all of which sit inside the router tree below.
 *      Uses TanStack Query for cache invalidation on signOut.
 *   3. SyncOrchestrator (Drive bootstrap per session), AutoBackupScheduler and
 *      OnboardingProvider — siblings/wrappers that need useAuth(),
 *      before the route tree mounts.
 *   4. RouterProvider      -- mounts the route tree last.
 */
const exclusiveOfSync = <T,>(task: () => Promise<T>): Promise<T> =>
  getSyncManager().runExclusive(task);

export function AppRouter() {
  return (
    <AuthProvider exclusive={exclusiveOfSync}>
      <SyncOrchestrator />
      <AutoBackupScheduler />
      <OnboardingProvider>
        <RouterProvider router={router} />
      </OnboardingProvider>
    </AuthProvider>
  );
}
