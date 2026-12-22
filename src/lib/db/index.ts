/**
 * Dexie database -- public re-exports.
 *
 * Import path convention:
 *   - `import { db } from '@/lib/db';`               // singleton runtime instance
 *   - `import { createCard, getAllCards, ... } from '@/lib/db';`
 *
 * Tests construct their own `HourTrackDB(<unique-name>)` instances via the
 * `schema` module to avoid sharing IndexedDB state across cases.
 */

export { db, HourTrackDB, CARD_POSITION_SPACING } from './schema';
export type { SettingsRow, SyncQueueRow, SyncQueueOp, TombstoneRow } from './schema';
export type { CardCreateInput } from './queries';
export {
  claimData,
  getDataOwner,
  replaceDataOwner,
  summarizeLocalData,
  watchDataOwner,
} from './repos/dataOwner';

export {
  defaultSettings,
  initDB,
  // cards
  getAllCards,
  getArchivedCards,
  getCardsOrdered,
  getArchivedCardsOrdered,
  nextCardPosition,
  reorderCard,
  getCardById,
  createCard,
  updateCard,
  archiveCard,
  restoreCard,
  deleteCardPermanently,
  // entries
  getAllEntries,
  getEntriesByDateRange,
  getEntriesByDate,
  getEntryById,
  getEntriesByCardId,
  getEntriesByCardAndDate,
  createEntries,
  createEntry,
  updateEntry,
  deleteEntry,
  stampCalendarLink,
  // payments
  getAllPayments,
  listPaymentsByPeriod,
  listPaymentsForCardPeriod,
  listEntryLinkedPayments,
  createPayment,
  updatePayment,
  deletePayment,
  // reminders
  getAllReminders,
  listOpenReminders,
  listDueReminders,
  getReminderById,
  isReminderDue,
  createReminder,
  updateReminder,
  deleteReminder,
  // month adjustments
  getAllMonthAdjustments,
  listMonthAdjustmentsByPeriod,
  listMonthAdjustmentsInPeriods,
  setMonthAdjustment,
  deleteMonthAdjustment,
  // shopping items
  getAllShoppingItems,
  addShoppingItem,
  updateShoppingItemText,
  setShoppingItemBought,
  deleteShoppingItem,
  // settings
  getSettings,
  updateSettings,
  // sync queue
  enqueueSyncOp,
  getReadySyncQueueRows,
  getAllSyncQueueRows,
  deleteSyncQueueRow,
  rescheduleSyncQueueRow,
  // tombstones
  writeTombstone,
  getAllTombstones,
  clearTombstone,
  pruneOldTombstones,
} from './queries';
