import { Check, ListFilter } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils/utils';

import {
  isCardVisible,
  useCalendarCardFilter,
  visibleCount,
} from '@/features/cards/calendarCardFilterStore';
import { useCardsQuery } from '@/features/cards/useCards';

/**
 * Spec 017 — the «Cards» button in the calendar header: a checklist of the
 * non-archived cards deciding which ones the calendar draws. The popover stays
 * open while toggling so several cards can be chosen in a row. While the
 * selection is not «all» the trigger is filled and reads «Cards 2/7», so a
 * forgotten filter is never mistaken for missing entries.
 */
export function CalendarCardFilter() {
  const { t } = useTranslation();
  const cardsQuery = useCardsQuery();
  const selection = useCalendarCardFilter((s) => s.visibleCardIds);
  const { toggle, showAll, hideAll } = useCalendarCardFilter.getState();

  const cards = useMemo(() => cardsQuery.data ?? [], [cardsQuery.data]);
  const ids = useMemo(() => cards.map((c) => c.id), [cards]);
  const { shown, total } = visibleCount(selection, ids);
  // Filtered means «not all», never «fewer shown than listed»: a selection
  // that covers every active card still hides archived cards' entries (e.g.
  // after the only hidden card was archived), and must not look switched off.
  const narrowed = selection !== null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant={narrowed ? 'secondary' : 'outline'}
          size="sm"
          disabled={total === 0 && !narrowed}
          data-testid="calendar-card-filter-trigger"
          data-narrowed={narrowed}
          aria-label={narrowed ? t('calendar.cardFilter.label', { shown, total }) : undefined}
          className={cn(narrowed && 'ring-primary ring-1')}
        >
          <ListFilter aria-hidden="true" />
          {t('calendar.cardFilter.button')}
          {narrowed && <span className="tabular-nums">{`${shown}/${total}`}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-64 p-2"
        data-testid="calendar-card-filter-panel"
        aria-label={t('calendar.cardFilter.panel')}
      >
        <div className="mb-2 flex gap-2">
          <Button type="button" variant="outline" size="sm" className="flex-1" onClick={showAll}>
            {t('calendar.cardFilter.showAll')}
          </Button>
          <Button type="button" variant="outline" size="sm" className="flex-1" onClick={hideAll}>
            {t('calendar.cardFilter.hideAll')}
          </Button>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto">
          {cards.map((card) => {
            const on = isCardVisible(selection, card.id);
            return (
              <li key={card.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  data-testid={`calendar-card-filter-card-${card.id}`}
                  onClick={() => toggle(card.id, ids)}
                  className={cn(
                    'hover:bg-accent focus-visible:ring-ring flex min-h-[44px] w-full items-center gap-2 rounded-sm px-2 text-left text-sm focus-visible:ring-2 focus-visible:outline-none sm:min-h-9',
                    !on && 'text-muted-foreground',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'inset-ring-foreground/25 h-3 w-3 shrink-0 rounded-full inset-ring',
                      !on && 'opacity-40',
                    )}
                    style={{ backgroundColor: card.color }}
                  />
                  <span className="flex-1 truncate">{card.name}</span>
                  <Check
                    aria-hidden="true"
                    className={cn('h-4 w-4 shrink-0', on ? 'opacity-100' : 'opacity-0')}
                  />
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
