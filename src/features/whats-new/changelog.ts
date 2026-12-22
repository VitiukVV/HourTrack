/**
 * Static, hand-maintained release list for the Settings "What's New" page
 * (S30). Newest first. Each entry's user-facing copy (title + bullet items)
 * lives in i18n under `whatsNew.releases.<i18nKey>.*` -- this file carries no
 * language strings so it never needs locale-parity edits itself.
 *
 * Convention: any sprint that ships a user-visible feature adds one entry
 * here (+ its i18n keys) as part of that sprint's own scope.
 */
export interface ChangelogRelease {
  version: string;
  /** ISO `YYYY-MM-DD`, rendered via `formatDate` (DD.MM.YYYY). */
  date: string;
  /** Segment under `whatsNew.releases.<i18nKey>.{title,items}`. */
  i18nKey: string;
}

export const CHANGELOG_RELEASES: ChangelogRelease[] = [
  { version: '1.20.0', date: '2026-12-22', i18nKey: 'v1_20_0' },
  { version: '1.19.1', date: '2026-12-22', i18nKey: 'v1_19_1' },
  { version: '1.19.0', date: '2026-12-22', i18nKey: 'v1_19_0' },
  { version: '1.18.0', date: '2026-12-22', i18nKey: 'v1_18_0' },
  { version: '1.17.0', date: '2026-12-22', i18nKey: 'v1_17_0' },
  { version: '1.16.1', date: '2026-12-22', i18nKey: 'v1_16_1' },
  { version: '1.16.0', date: '2026-12-22', i18nKey: 'v1_16_0' },
  { version: '1.15.0', date: '2026-12-22', i18nKey: 'v1_15_0' },
  { version: '1.14.1', date: '2026-12-22', i18nKey: 'v1_14_1' },
  { version: '1.14.0', date: '2026-12-22', i18nKey: 'v1_14_0' },
  { version: '1.13.1', date: '2026-12-22', i18nKey: 'v1_13_1' },
  { version: '1.13.0', date: '2026-12-07', i18nKey: 'v1_13_0' },
  { version: '1.12.1', date: '2026-11-12', i18nKey: 'v1_12_1' },
  { version: '1.12.0', date: '2026-10-30', i18nKey: 'v1_12_0' },
  { version: '1.11.1', date: '2026-10-30', i18nKey: 'v1_11_1' },
  { version: '1.11.0', date: '2026-10-20', i18nKey: 'v1_11_0' },
  { version: '1.10.1', date: '2026-10-19', i18nKey: 'v1_10_1' },
  { version: '1.10.0', date: '2026-10-19', i18nKey: 'v1_10_0' },
  { version: '1.9.0', date: '2026-10-06', i18nKey: 'v1_9_0' },
  { version: '1.8.0', date: '2026-10-06', i18nKey: 'v1_8_0' },
  { version: '1.7.2', date: '2026-10-04', i18nKey: 'v1_7_2' },
  { version: '1.7.1', date: '2026-10-04', i18nKey: 'v1_7_1' },
  { version: '1.7.0', date: '2026-09-10', i18nKey: 'v1_7_0' },
  { version: '1.6.0', date: '2026-08-30', i18nKey: 'v1_6_0' },
  { version: '1.5.0', date: '2026-08-30', i18nKey: 'v1_5_0' },
  { version: '1.4.2', date: '2026-08-30', i18nKey: 'v1_4_2' },
  { version: '1.4.1', date: '2026-08-30', i18nKey: 'v1_4_1' },
  { version: '1.4.0', date: '2026-08-30', i18nKey: 'v1_4_0' },
  { version: '1.3.9', date: '2026-08-30', i18nKey: 'v1_3_9' },
  { version: '1.3.8', date: '2026-08-30', i18nKey: 'v1_3_8' },
  { version: '1.3.7', date: '2026-08-30', i18nKey: 'v1_3_7' },
  { version: '1.3.6', date: '2026-08-30', i18nKey: 'v1_3_6' },
  { version: '1.3.5', date: '2026-08-30', i18nKey: 'v1_3_5' },
  { version: '1.3.4', date: '2026-08-30', i18nKey: 'v1_3_4' },
  { version: '1.3.3', date: '2026-08-15', i18nKey: 'v1_3_3' },
  { version: '1.3.2', date: '2026-07-17', i18nKey: 'v1_3_2' },
  { version: '1.3.1', date: '2026-07-17', i18nKey: 'v1_3_1' },
  { version: '1.3.0', date: '2026-07-17', i18nKey: 'v1_3_0' },
  { version: '1.2.0', date: '2026-07-17', i18nKey: 'v1_2_0' },
  { version: '1.1.0', date: '2026-07-16', i18nKey: 'v1_1_0' },
  { version: '1.0.1', date: '2026-07-13', i18nKey: 'v1_0_1' },
  { version: '1.0.0', date: '2026-07-12', i18nKey: 'v1_0_0' },
];

export const LATEST_CHANGELOG_VERSION = CHANGELOG_RELEASES[0]?.version ?? null;
