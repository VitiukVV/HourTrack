import { addDays, parseISO } from 'date-fns';

import type { Card, Entry } from '@/shared/types';
import { compareEntriesForDisplay, formatLocalDate } from '@/shared/utils';

import { fitsInDay } from '@/features/entries/quickAdd';

export interface RepeatCandidate {
  /** The entry to repeat. */
  source: Entry;
  card: Card;
  /** The same weekday one week later. */
  date: string;
  /** The card already has an entry on that date. */
  taken: boolean;
}

export function shiftDate(date: string, days: number): string {
  return formatLocalDate(addDays(parseISO(date), days));
}

/** Spec 025 — what repeating `lastWeek` one week later would add. */
export function repeatCandidates(
  lastWeek: Entry[],
  thisWeek: Entry[],
  cardsById: Map<string, Card>,
): RepeatCandidate[] {
  const taken = new Set(thisWeek.map((entry) => `${entry.cardId} ${entry.date}`));
  return lastWeek
    .filter((entry) => fitsInDay(entry.startMinutes, entry.durationMin))
    .sort((a, b) => a.date.localeCompare(b.date) || compareEntriesForDisplay(a, b))
    .flatMap((source) => {
      const card = cardsById.get(source.cardId);
      if (!card || card.isArchived) return [];
      const date = shiftDate(source.date, 7);
      return [{ source, card, date, taken: taken.has(`${card.id} ${date}`) }];
    });
}

export function repeatedEntry({
  source,
  date,
}: RepeatCandidate): Omit<Entry, 'createdAt' | 'updatedAt'> {
  return {
    id: crypto.randomUUID(),
    cardId: source.cardId,
    date,
    startMinutes: source.startMinutes,
    durationMin: source.durationMin,
    useCustomPayment: source.useCustomPayment,
    customPayment: source.customPayment,
    note: source.note,
    googleEventId: null,
    syncStatus: 'pending',
    syncError: null,
  };
}
