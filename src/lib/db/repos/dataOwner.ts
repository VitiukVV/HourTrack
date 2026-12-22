import { liveQuery, type EntityTable } from 'dexie';

import type { HourTrackDB } from '../schema';
import { defaultSettings, getSettings } from './settings';

/**
 * Spec 022 — the Google account this device's data belongs to. It lives next to
 * the session, not in `settings`: those travel in the Drive snapshot.
 */
interface DataOwnerRow {
  key: 'owner';
  email: string;
}

const owners = (db: HourTrackDB) => db.authTokens as unknown as EntityTable<DataOwnerRow, 'key'>;

export async function getDataOwner(db: HourTrackDB): Promise<string | null> {
  return (await owners(db).get('owner'))?.email ?? null;
}

/** Calls `onChange` when the data passes to another account, in any tab. */
export function watchDataOwner(db: HourTrackDB, onChange: () => void): () => void {
  let known: string | null = null;
  const live = liveQuery(() => getDataOwner(db)).subscribe({
    next: (owner) => {
      if (known !== null && owner !== null && owner !== known) onChange();
      known = owner ?? known;
    },
    error: (err: unknown) => {
      console.error('[dataOwner] could not watch the data owner', err);
    },
  });
  return () => live.unsubscribe();
}

/** Record the owner unless there already is one. */
export async function claimData(db: HourTrackDB, email: string): Promise<void> {
  await db.transaction('rw', db.authTokens, async () => {
    if ((await getDataOwner(db)) === null) await owners(db).put({ key: 'owner', email });
  });
}

const dataTables = (db: HourTrackDB) => [
  db.cards,
  db.entries,
  db.payments,
  db.reminders,
  db.monthAdjustments,
  db.shoppingItems,
  db.tombstones,
];

export interface LocalDataSummary {
  isEmpty: boolean;
  /** Changed rows still waiting to be uploaded. */
  pendingChanges: number;
}

export async function summarizeLocalData(db: HourTrackDB): Promise<LocalDataSummary> {
  const counts = await Promise.all(dataTables(db).map((table) => table.count()));
  const queued = await db.syncQueue.toArray();
  const changed = new Set(queued.map((row) => row.entityId ?? `op-${row.id}`));
  return {
    isEmpty: queued.length === 0 && counts.every((count) => count === 0),
    pendingChanges: changed.size,
  };
}

/**
 * Remove everything that belongs to the current owner and give the device to
 * `email`. Only this device's looks and its id stay.
 */
export async function replaceDataOwner(db: HourTrackDB, email: string): Promise<void> {
  const tables = [...dataTables(db), db.syncQueue, db.authTokens];
  await db.transaction('rw', [...tables, db.settings], async () => {
    const { language, theme, defaultView, deviceId, onboardingSeen } =
      (await getSettings(db)) ?? defaultSettings();
    await Promise.all(tables.map((table) => table.clear()));
    await db.settings.put({
      key: 'current',
      ...defaultSettings(),
      language,
      theme,
      defaultView,
      deviceId,
      onboardingSeen,
    });
    await owners(db).put({ key: 'owner', email });
  });
}
