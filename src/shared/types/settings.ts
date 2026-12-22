/**
 * Settings -- single-row table holding user preferences plus sync/backup
 * metadata. Mirrors PROJECT_PLAN.md §7.1 verbatim.
 *
 * The Dexie store key is the literal string 'current' -- there is exactly
 * one Settings row at all times.
 */

export type Language = 'uk' | 'en' | 'es';
export type Theme = 'system' | 'light' | 'dark';
export type CalendarView = 'month' | 'week';

export interface Settings {
  language: Language;
  theme: Theme;
  /** Which calendar layout to open on app launch. */
  defaultView: CalendarView;
  /**
   * Google Calendar id for the "HourTrack" calendar created on first sync.
   * Null until S12 wires the create-calendar flow.
   */
  hourtrackCalendarId: string | null;
  /** Spec 019 — ISO time this id was found or created; the newer id wins the merge. */
  calendarIdStampedAt?: string;
  /**
   * Spec 019 — the user turned Google Calendar off. A synced preference: no
   * device calls the Calendar API while it is set; queued calendar work is
   * held until it is cleared. Absent = on.
   */
  calendarOff?: boolean;
  /** Master toggle for the 3-day auto-backup job. Default true. */
  autoBackupEnabled: boolean;
  /** Backup cadence; defaults to 3 per the spec. */
  autoBackupIntervalDays: number;
  /** ISO timestamp of the most recent successful backup; null until first run. */
  lastBackupAt: string | null;
  /** ISO timestamp of the most recent successful Drive sync push or pull. */
  lastSyncAt: string | null;
  /**
   * ISO timestamp of the user's first successful Google sign-in. S09 sets this
   * once on the initial auth; S13 uses it to decide whether to launch the
   * onboarding tour. Null until first login.
   */
  firstLoginAt: string | null;
  /**
   * Stable per-device uuid v4. Generated on first run and persisted forever.
   * Embedded into every `DriveSnapshot.deviceId` so SyncManager can recognise
   * "our last write was from THIS device" during conflict detection. Null
   * until S10 sync first runs on this device.
   */
  deviceId: string | null;
  /**
   * Drive file id of the canonical `data.json` snapshot, cached after the first
   * read/create. Lets later writes skip the find-by-name lookup. Null until
   * the first successful sync.
   */
  driveDataFileId: string | null;
  /**
   * Opaque remote revision token for `data.json` — Drive's file `version` as
   * of this device's last sync (spec 016; the name predates it, when it held
   * an ETag). `SyncManager` downloads and merges the remote copy before an
   * upload whenever the current `version` differs. Device-local bookkeeping,
   * never synced. `null` / `''` = unknown, treated as changed.
   */
  driveDataEtag: string | null;
  /**
   * Has the user already seen (or skipped) the 3-step onboarding tour? S13
   * sets this to `true` on tour completion or skip. Default `false` for new
   * Settings rows; pre-S13 Settings rows are migrated to `false` by the
   * Dexie v4 upgrade. Synced across devices via the standard "newer
   * exportedAt wins" Settings LWW path — once the user dismisses on device
   * A the dismissal propagates to device B.
   */
  onboardingSeen: boolean;
  /**
   * S29 — ISO timestamp of the most recent USER-PREFERENCE write (language,
   * theme, defaultView, autoBackup toggles). Stamped by the settings write
   * path on every preference change; NOT stamped on bookkeeping-only writes
   * (`driveDataEtag` / `lastSyncAt` / `hourtrackCalendarId` / `deviceId` /
   * `driveDataFileId` / `lastBackupAt` / `firstLoginAt`).
   *
   * Additive + optional: snapshots written before S29 omit it. A missing
   * value is treated as the epoch (`''` sorts before any ISO timestamp),
   * which preserves the pre-S29 "newer `exportedAt` wins" behaviour for old
   * data. The LWW merge (`lwwMerge.mergeSettings`) compares this field to
   * decide which side's preference fields win, so a stale snapshot with a
   * newer whole-file `exportedAt` can no longer silently revert a genuine
   * preference change made on another device.
   */
  settingsUpdatedAt?: string;
}
