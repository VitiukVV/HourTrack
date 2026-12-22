/**
 * The Google event id for a row: its uuid without dashes. Every device derives
 * the same id, so two of them (or a retry after a lost answer) can never make
 * two events for one entry (spec 019).
 *
 * Google accepts client ids of 5-1024 characters from `0-9a-v`. Returns
 * `undefined` for an id that does not fit; Google then picks one.
 */
export function calendarEventIdFor(rowId: string): string | undefined {
  const id = rowId.replace(/-/g, '').toLowerCase();
  return /^[0-9a-v]{5,1024}$/.test(id) ? id : undefined;
}
