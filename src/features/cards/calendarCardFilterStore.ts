import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { useActiveCardStore } from './useActiveCardStore';

/** sessionStorage key for the calendar card selection (spec 017). */
export const CALENDAR_CARD_FILTER_STORAGE_KEY = 'hourtrack:calendar-card-filter' as const;

/**
 * `null` — «all»: the calendar follows the card list, new cards included.
 * `string[]` — only these cards are drawn on the calendar page.
 */
export type CalendarCardSelection = string[] | null;

/**
 * Spec 017 — which cards the calendar page draws. View state only: never
 * synced, never backed up. sessionStorage gives the lifetime the user chose —
 * a reload keeps it, a new tab or a relaunched app starts at «all», so a
 * forgotten filter cannot hide entries for good.
 *
 * Invariant: the card active for adding entries is always visible. Hiding it
 * deactivates it; activating a hidden card (the Day page row is unfiltered)
 * reveals it.
 */
interface CalendarCardFilterState {
  visibleCardIds: CalendarCardSelection;
  /** `availableIds` (non-archived cards) is the baseline when leaving «all». */
  toggle: (cardId: string, availableIds: string[]) => void;
  showAll: () => void;
  hideAll: () => void;
  /** Make one card visible; no-op on «all» or when it already is. */
  reveal: (cardId: string) => void;
}

export function isCardVisible(selection: CalendarCardSelection, cardId: string): boolean {
  return selection === null || selection.includes(cardId);
}

/** `shown` counts only available cards, so archived/deleted ids drop out of N. */
export function visibleCount(
  selection: CalendarCardSelection,
  availableIds: string[],
): { shown: number; total: number } {
  const total = availableIds.length;
  if (selection === null) return { shown: total, total };
  return { shown: availableIds.filter((id) => selection.includes(id)).length, total };
}

function deactivateIfHidden(selection: CalendarCardSelection): void {
  const { activeCardId, clearActive } = useActiveCardStore.getState();
  if (activeCardId !== null && !isCardVisible(selection, activeCardId)) clearActive();
}

function isSelection(value: unknown): value is CalendarCardSelection {
  return value === null || (Array.isArray(value) && value.every((id) => typeof id === 'string'));
}

export const useCalendarCardFilter = create<CalendarCardFilterState>()(
  persist(
    (set, get) => ({
      visibleCardIds: null,
      toggle: (cardId, availableIds) => {
        const baseline = get().visibleCardIds ?? availableIds;
        const next = baseline.includes(cardId)
          ? baseline.filter((id) => id !== cardId)
          : [...baseline, cardId];
        const all = availableIds.every((id) => next.includes(id));
        const selection = all ? null : next;
        set({ visibleCardIds: selection });
        deactivateIfHidden(selection);
      },
      showAll: () => set({ visibleCardIds: null }),
      hideAll: () => {
        set({ visibleCardIds: [] });
        deactivateIfHidden([]);
      },
      reveal: (cardId) => {
        const current = get().visibleCardIds;
        if (current === null || current.includes(cardId)) return;
        set({ visibleCardIds: [...current, cardId] });
      },
    }),
    {
      name: CALENDAR_CARD_FILTER_STORAGE_KEY,
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state) => ({ visibleCardIds: state.visibleCardIds }),
      // A hand-edited / corrupted value falls back to «all» rather than
      // hiding the calendar behind garbage.
      merge: (persisted, current) => {
        const value = (persisted as { visibleCardIds?: unknown } | undefined)?.visibleCardIds;
        return { ...current, visibleCardIds: isSelection(value) ? value : null };
      },
    },
  ),
);

// Activating a card anywhere (the Day page row is unfiltered) makes it
// visible on the calendar.
useActiveCardStore.subscribe((state, prev) => {
  if (state.activeCardId !== null && state.activeCardId !== prev.activeCardId) {
    useCalendarCardFilter.getState().reveal(state.activeCardId);
  }
});
