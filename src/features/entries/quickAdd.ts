import { toast } from 'sonner';

import type { Card, Entry } from '@/shared/types';

import i18n from '@/lib/i18n/i18n';

/**
 * A new entry from the card's defaults — what every one-tap add creates.
 *
 * Returns `null` after telling the user when the card has no duration or its
 * time runs past midnight (cards saved before spec 018): such an entry earns
 * nothing and can never become a calendar event.
 */
export function quickAddEntry(
  card: Card,
  date: string,
): Omit<Entry, 'createdAt' | 'updatedAt'> | null {
  if (card.defaultDurationMin < 1 || card.defaultStartMinutes + card.defaultDurationMin > 1440) {
    toast.error(i18n.t('entries.quickAddBadCard', { card: card.name }));
    return null;
  }
  return {
    id: crypto.randomUUID(),
    cardId: card.id,
    date,
    startMinutes: card.defaultStartMinutes,
    durationMin: card.defaultDurationMin,
    useCustomPayment: false,
    customPayment: null,
    note: card.defaultNote ?? null,
    googleEventId: null,
    syncStatus: 'pending',
    syncError: null,
  };
}
