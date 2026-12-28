import { addDays, addMonths, addWeeks, parseISO } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { formatLocalDate } from '@/shared/utils';

import { useAllCardsQuery } from '@/features/cards/useCards';
import { Button } from '@/components/ui/button';
import { DayPicker } from '@/components/ui/DayPicker';
import { Input } from '@/components/ui/input';
import { MonthPicker } from '@/components/ui/MonthPicker';
import { Switch } from '@/components/ui/switch';
import { WeekPicker } from '@/components/ui/WeekPicker';
import { getReadableTextColor } from '@/lib/ui/colors';
import { cn } from '@/lib/utils/utils';

import { useReportsFilters, type ReportsPeriod } from './reportsStore';
import { noAutofill } from '@/lib/utils/noAutofill';

/**
 * Filter bar of /reports — TWO sections (S20 UR-20-10 / Task 15). Spec 012
 * puts Section 2 FIRST, then the `heading` slot (page title), then Section 1,
 * so a screenshot cropped from the title down shows the period but no card
 * names:
 *
 *   Section 1 (sticky, pinned just below the app chrome)
 *     • Period preset buttons (Day / Week / Month / Custom) — one line on
 *       a 384px phone; narrower screens wrap, never scroll sideways.
 *     • Period-aware date/range picker:
 *         day    → native `<input type="date">` + prev/next arrows
 *         week   → WeekPicker             + prev/next arrows
 *         month  → MonthPicker            + prev/next arrows
 *         custom → two `<input type="date">`
 *       The duplicate readable-date span next to the arrows is gone (S20
 *       UR-20-4 / Task 8) — the picker's trigger label already conveys the
 *       selection in non-day modes; the native input renders its own
 *       readable date in day mode.
 *     • Reset button — destructive (red) variant, `ml-auto` (S20 UR-20-7 /
 *       Task 9).
 *
 *   Section 2 (NOT sticky — scrolls away with the page)
 *     • Card multi-select chips + a "Reset cards" button visible only when
 *       the selection is narrowed (S20 UR-20-8 / Task 11).
 *     • "Show archived" toggle.
 *
 * The split is the load-bearing UX change: on mobile, users want month +
 * table visible after they've decided which cards to look at. Pinning only
 * the period/picker/Reset honours that mental model.
 *
 * All state lives in `useReportsFilters` (Zustand + sessionStorage). This
 * component is a thin presentation layer over that store + the cards query.
 */

const PERIODS: { id: ReportsPeriod; labelKey: string }[] = [
  { id: 'day', labelKey: 'reports.period.day' },
  { id: 'week', labelKey: 'reports.period.week' },
  { id: 'month', labelKey: 'reports.period.month' },
  { id: 'custom', labelKey: 'reports.period.custom' },
];

export interface ReportsFiltersProps {
  /** Rendered between the card row and the pinned period bar (the page title). */
  heading?: ReactNode;
}

export function ReportsFilters({ heading }: ReportsFiltersProps = {}) {
  const { t } = useTranslation();
  const {
    period,
    anchorDate,
    customStart,
    customEnd,
    selectedCardIds,
    showArchived,
    setPeriod,
    setAnchorDate,
    setCustomRange,
    toggleCardId,
    clearAll,
    setShowArchived,
    reset,
  } = useReportsFilters();

  const cardsQuery = useAllCardsQuery(showArchived);
  const cards = useMemo(() => cardsQuery.data ?? [], [cardsQuery.data]);

  // Effective selection — `null` means "all cards currently in the pool".
  const effectiveSelected = useMemo(() => {
    if (selectedCardIds === null) return new Set(cards.map((c) => c.id));
    return new Set(selectedCardIds);
  }, [selectedCardIds, cards]);

  // "Reset cards" button is ALWAYS visible. Default state is "all selected"
  // (`null` sentinel); clicking Reset UNSELECTS every card (`selectedCardIds
  // = []`) so the report renders the empty state until the user re-picks
  // the cards they want to see. The button is a permanent affordance next
  // to the chip row regardless of current selection.

  const handleAnchorPrev = () => {
    const d = parseISO(anchorDate);
    if (period === 'day') setAnchorDate(formatLocalDate(addDays(d, -1)));
    else if (period === 'week') setAnchorDate(formatLocalDate(addWeeks(d, -1)));
    else setAnchorDate(formatLocalDate(addMonths(d, -1)));
  };
  const handleAnchorNext = () => {
    const d = parseISO(anchorDate);
    if (period === 'day') setAnchorDate(formatLocalDate(addDays(d, 1)));
    else if (period === 'week') setAnchorDate(formatLocalDate(addWeeks(d, 1)));
    else setAnchorDate(formatLocalDate(addMonths(d, 1)));
  };

  return (
    // `contents`: no box of its own, so the sections below join the page's
    // flex column. A sticky box only pins inside its parent — with this
    // wrapper as the parent, the period bar unpinned as soon as the wrapper
    // scrolled out (and, as its last child, would never pin at all).
    <div data-testid="reports-filters" className="contents">
      {/* Section 2 — NOT sticky: card chip-row + reset-cards + show-archived.
          Scrolls away with the page so on mobile the user gets full vertical
          space for the table once they've decided which cards to view. */}
      <div
        data-testid="reports-filters-section-scrollable"
        className="flex flex-wrap items-center gap-2 py-3"
      >
        <span className="text-muted-foreground text-xs">{t('reports.filters.cards')}:</span>
        {cardsQuery.isError ? (
          <span className="text-destructive text-xs" data-testid="reports-filters-load-failed">
            {t('common.loadFailed')}
          </span>
        ) : cards.length === 0 ? (
          <span className="text-muted-foreground text-xs italic">{t('reports.empty.body')}</span>
        ) : (
          // S18 — on `< md` the card chips lay out as a horizontal
          // scrollable row (avoids the wrap-grid eating vertical space
          // on a 375px viewport). On `md:+` the legacy wrap-grid is
          // restored. `flex-nowrap overflow-x-auto md:flex-wrap` flips
          // the layout cleanly without two parallel render branches.
          // S20 — keep bg-color treatment from S19 even after the row
          // moved out of the sticky section.
          <div
            data-testid="reports-filters-card-chips"
            className="-mx-2 flex scrollbar-none flex-nowrap items-center gap-1.5 overflow-x-auto px-2 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
          >
            {cards.map((card) => {
              const isSelected = effectiveSelected.has(card.id);
              const baseStyle = isSelected
                ? {
                    backgroundColor: card.color,
                    color: getReadableTextColor(card.color),
                  }
                : {
                    // `4D` = 30% alpha — same channel as the EntryChip bar
                    // variant's tinted background. The chip is still
                    // readable against the surrounding bg without claiming
                    // the "selected" affordance.
                    backgroundColor: `${card.color}4D`,
                  };
              return (
                <button
                  key={card.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() =>
                    toggleCardId(
                      card.id,
                      cards.map((c) => c.id),
                    )
                  }
                  style={baseStyle}
                  title={card.name}
                  className={cn(
                    // Match the Home `CardChip` pill width band — `min-w` so
                    // short names share the same footprint, `max-w` + truncate
                    // so long names ellipsize. Centered content so all chips
                    // read as a tidy carousel of same-size pills.
                    // S18 — bump tap height to 44px on `< md`; restore
                    // compact 28px on tablet+ where pointer precision is
                    // higher.
                    'focus-visible:ring-ring inline-flex min-h-[44px] max-w-[7rem] min-w-[5.5rem] shrink-0 items-center justify-center gap-1 truncate rounded-full border px-3 py-1 text-xs whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none sm:min-h-0',
                    isSelected
                      ? 'border-foreground font-medium'
                      : 'text-foreground border-transparent opacity-80 hover:opacity-100',
                  )}
                >
                  <span className="truncate">{card.name}</span>
                </button>
              );
            })}
          </div>
        )}
        {/* `outline` (bordered + surface bg + shadow), not `ghost`: sitting in
            a row of saturated card chips, a borderless ghost button read as
            plain text and users didn't realise it was clickable. The visible
            border + background makes the affordance obvious at rest. */}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={clearAll}
          data-testid="reports-filters-reset-cards"
        >
          {t('reports.filters.resetCards')}
        </Button>
        <div className="ml-auto flex items-center gap-2">
          <Switch
            id="reports-show-archived"
            checked={showArchived}
            onCheckedChange={(v) => setShowArchived(v)}
          />
          <label htmlFor="reports-show-archived" className="text-sm">
            {t('reports.filters.showArchived')}
          </label>
        </div>
      </div>

      {heading}

      {/* Section 1 — sticky: period presets + picker + Reset.
          `top` comes from `--ht-sticky-chrome` (published by AppLayout from
          the measured chrome height). It used to be `top-0`, which pinned
          this bar UNDERNEATH the opaque `z-20` chrome header — the whole
          filter row disappeared behind it on scroll. The ReportsTable's
          sticky Date cell is `z-[5]` — below this section so vertically
          scrolling Date cells pass BEHIND the filter bar, not over it. */}
      <div
        data-testid="reports-filters-section-sticky"
        className="bg-background sticky top-[var(--ht-sticky-chrome,0px)] z-10 flex flex-col gap-3 border-b py-3"
      >
        {/* Row 1: period presets + Reset, all in one preset-styled group.
            Reset sits INSIDE the same row group as Day/Week/Month/Custom
            and shares their padding/height. The destructive (red) variant
            is applied via destructive-border/text classes — no leading
            icon, no `gap-1` — so the button width fits the localized
            label without overflow (the icon variant got cut off in uk/es
            where the label expands ~30-40%). On phones the buttons share the
            row's width with tight padding: one line on a 384px screen in all three
            languages. Narrower than that the row wraps — it must never scroll,
            which used to hide Reset past the edge. */}
        <div data-testid="reports-filters-presets-row" className="flex items-center gap-2">
          <div
            className="flex w-full flex-wrap gap-1 sm:w-auto"
            role="group"
            aria-label={t('reports.period.day')}
          >
            {PERIODS.map((p) => {
              const isActive = period === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setPeriod(p.id)}
                  className={cn(
                    'focus-visible:ring-ring inline-flex flex-auto items-center justify-center rounded-md border px-1.5 py-1.5 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none sm:flex-none sm:px-3',
                    isActive
                      ? 'border-foreground bg-secondary text-secondary-foreground font-medium'
                      : 'border-border hover:bg-accent hover:text-accent-foreground bg-background',
                  )}
                >
                  {t(p.labelKey)}
                </button>
              );
            })}
            <button
              type="button"
              onClick={reset}
              title={t('reports.filters.resetTooltip')}
              data-testid="reports-filters-reset"
              className="focus-visible:ring-ring border-destructive text-destructive hover:bg-destructive hover:text-destructive-foreground inline-flex flex-auto items-center justify-center rounded-md border px-1.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none sm:flex-none sm:px-3"
            >
              {t('reports.filters.reset')}
            </button>
          </div>
        </div>

        {/* Row 2: date / range picker — branch on period */}
        <div className="flex flex-wrap items-center gap-2">
          {period === 'custom' ? (
            <>
              <div className="space-y-1">
                <label className="text-muted-foreground text-xs" htmlFor="reports-custom-start">
                  {t('reports.filters.from')}
                </label>
                <Input
                  {...noAutofill('reports-custom-start')}
                  id="reports-custom-start"
                  type="date"
                  value={customStart ?? ''}
                  onChange={(e) => {
                    const start = e.target.value;
                    const end = customEnd ?? start;
                    setCustomRange(start, end);
                  }}
                  className="w-44"
                />
              </div>
              <div className="space-y-1">
                <label className="text-muted-foreground text-xs" htmlFor="reports-custom-end">
                  {t('reports.filters.to')}
                </label>
                <Input
                  {...noAutofill('reports-custom-end')}
                  id="reports-custom-end"
                  type="date"
                  value={customEnd ?? ''}
                  onChange={(e) => {
                    const end = e.target.value;
                    const start = customStart ?? end;
                    setCustomRange(start, end);
                  }}
                  className="w-44"
                />
              </div>
            </>
          ) : (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleAnchorPrev}
                aria-label={t('calendar.previous')}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              {period === 'month' ? (
                // No aria-label override — let the picker's own label
                // (e.g. "May 2026") be the accessible name so the period
                // preset "Month" button stays uniquely identifiable for
                // tests + screen readers.
                <MonthPicker value={anchorDate} onChange={setAnchorDate} />
              ) : period === 'week' ? (
                <WeekPicker value={anchorDate} onChange={setAnchorDate} />
              ) : (
                <DayPicker value={anchorDate} onChange={setAnchorDate} />
              )}
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleAnchorNext}
                aria-label={t('calendar.next')}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
              {/* S20 Task 8: the readable-date span that lived here is gone —
                  the picker trigger / native input already conveys the
                  selection, the duplicate was the UR-20-4 complaint. */}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
