import { useMemo } from 'react';

import type { Entry } from '@/shared/types';

import { isCardVisible, useCalendarCardFilter } from '@/features/cards/calendarCardFilterStore';

/**
 * Spec 017 — the calendar's `entriesByDate` with entries of hidden cards
 * removed. On «all» the input map is returned as is. Otherwise a bucket with
 * nothing hidden keeps its original array, so `memo(DayCell)` still skips the
 * days a filter change did not touch.
 *
 * Only rendering is filtered: day-click decisions keep reading the unfiltered
 * data (the active card is always visible, see the filter store).
 */
export function useVisibleEntriesByDate(
  entriesByDate: Map<string, Entry[]> | undefined,
): Map<string, Entry[]> | undefined {
  const selection = useCalendarCardFilter((s) => s.visibleCardIds);
  return useMemo(() => {
    if (!entriesByDate || selection === null) return entriesByDate;
    const out = new Map<string, Entry[]>();
    for (const [date, bucket] of entriesByDate) {
      const visible = bucket.filter((e) => isCardVisible(selection, e.cardId));
      out.set(date, visible.length === bucket.length ? bucket : visible);
    }
    return out;
  }, [entriesByDate, selection]);
}
