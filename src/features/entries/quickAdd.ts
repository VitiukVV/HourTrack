import { toast } from 'sonner';

import type { Card, Entry } from '@/shared/types';

import i18n from '@/lib/i18n/i18n';

/** Has a duration and ends by midnight; anything else can never become a calendar event. */
export function fitsInDay(startMinutes: number, durationMin: number): boolean {
  return durationMin >= 1 && startMinutes + durationMin <= 1440;
}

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
  if (!fitsInDay(card.defaultStartMinutes, card.defaultDurationMin)) {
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
