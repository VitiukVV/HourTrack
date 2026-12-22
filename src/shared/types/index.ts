// @/shared/types -- domain type definitions.
// All entities are plain `interface` / `type` exports. No runtime code lives
// in this package -- importers can use it with zero bundle impact.
//
// See `docs/PROJECT_PLAN.md` §7.1 for the canonical spec these types implement.

export type { Card, CardRate, PastRate, RateType } from './card';
export type { Entry, SyncStatus } from './entry';
export type { Settings, Language, Theme, CalendarView } from './settings';
export type { DriveSnapshot } from './snapshot';
export type { Tombstone, TombstoneEntityType } from './tombstone';
export type { Payment } from './payment';
export type { Reminder } from './reminder';
export type { MonthAdjustment } from './monthAdjustment';
export type { ShoppingItem } from './shoppingItem';
