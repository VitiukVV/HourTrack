/**
 * Spec 022 — ask the browser not to evict this site's data when space runs low.
 * `null` = the browser cannot tell.
 */
export async function requestPersistentStorage(): Promise<boolean | null> {
  try {
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch (err) {
    console.warn('[storage] persistent storage unavailable:', err);
    return null;
  }
}

export async function isStoragePersistent(): Promise<boolean | null> {
  try {
    return await navigator.storage.persisted();
  } catch {
    return null; // Not supported: Settings then shows no line at all.
  }
}
