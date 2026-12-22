# Plan

- Owner: a second row (`key: 'owner'`) in the `authTokens` store, `lib/db/repos/dataOwner.ts`. Not in
  `settings`, which travel in the snapshot. No Dexie version change.
- `AuthProvider.signIn` reads the profile before storing the session; `OtherAccountDialog` asks. The
  sync lock comes in as the `exclusive` prop (features stay acyclic). The page reloads after a switch.
- Lost sign-in: `AuthTokens.signInLost`. The row stays, so routes stay open and work is queued;
  `getFreshAccessToken` returns null and the renewal loop stops.
- `app/shell/SyncTroubleBanner.tsx` with `useSyncTrouble`.
- `lib/utils/persistentStorage.ts`, called by `SyncOrchestrator`; shown in `BackupSection`.
