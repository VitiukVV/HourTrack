import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { isSameDay } from 'date-fns';
import { CopyPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DndContext, DragOverlay, useDroppable } from '@dnd-kit/core';

import { eachDayInRange, earningsForEntry, formatLocalDate, isRetainerEntry } from '@/shared/utils';

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { DayPickerModal } from '@/features/entries/DayPickerModal';
import { EntryEditModal } from '@/features/entries/EntryEditModal';
import { useDayClickFlow } from '@/features/entries/useDayClickFlow';
import { formatDate } from '@/lib/utils/date';
import { useToday } from '@/lib/hooks/useToday';
import { cn } from '@/lib/utils/utils';
import { useMediaQuery, MEDIA_QUERIES } from '@/lib/hooks/useMediaQuery';

import { useCalendarView } from './calendarStore';
import { useEntriesInRange } from '@/features/entries/useEntriesInRange';
import { useVisibleEntriesByDate } from './useVisibleEntriesByDate';
import { usePaymentsByEntry } from '@/features/payments/usePayments';
import { useEntryDrag } from './useEntryDrag';
import { weekdayShortNames } from '@/lib/i18n/calendarLocale';
import { EntryChip } from './EntryChip';
import { RepeatWeekDialog } from './RepeatWeekDialog';
import { WeekAgendaView } from './WeekAgendaView';

/**
 * The 7-column Mon→Sun week layout. Each column shows the localized weekday
 * name + `DD.MM` short date header, followed by a vertical list of entries
 * with full information (color chip, name, duration, earnings, note marker).
 *
 * Click behaviour mirrors MonthView (S05/S06):
 *   - no active card → DayPickerModal
 *   - active card + no entry on date → create with card defaults
 *   - active card + existing entry on date → confirm + delete
 *
 * `role="button"` is intentionally OMITTED on the column wrapper to avoid
 * nested-interactive HTML (the column contains chips that are themselves
 * interactive in S06). The column remains keyboard-reachable via tabIndex.
 */
export function WeekView() {
  const { t, i18n } = useTranslation();
  const anchorDate = useCalendarView((s) => s.anchorDate);

  const query = useEntriesInRange({ mode: 'week', anchorDate });
  // Spec 017 — only rendering is filtered by the calendar card selection;
  // the day-click flow below keeps the unfiltered data.
  const visibleByDate = useVisibleEntriesByDate(query.data?.entriesByDate);
  // Spec 010 — paid marks. A failed read must not pass for "nothing paid":
  // the alert below says the marks are missing.
  const paidQuery = usePaymentsByEntry();
  const paidEntries = paidQuery.data;

  const lang = i18n.resolvedLanguage ?? i18n.language;
  const weekdayHeaders = useMemo(() => weekdayShortNames(lang), [lang]);

  const days = useMemo(() => {
    if (!query.data) return [];
    return eachDayInRange(query.data.start, query.data.end);
  }, [query.data]);

  const today = useToday();
  const [repeatOpen, setRepeatOpen] = useState(false);

  const flow = useDayClickFlow({
    cardsById: query.data?.cardsById ?? new Map(),
    entriesByCard: query.data?.entriesByCard ?? new Map(),
  });

  // S17 — per-view local state for the inline entry-edit modal (see
  // MonthView.tsx for the rationale). WeekView and MonthView each own their
  // own `editingEntryId` because they're never mounted simultaneously.
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);

  // S23 — stable handler for `memo(EntryChip)` + `WeekAgendaView` so chip
  // re-renders don't cascade on every WeekView render. `setEditingEntryId`
  // is itself stable, so the empty deps array is safe.
  const handleEntryEdit = useCallback((id: string) => setEditingEntryId(id), []);

  // S25 — drag-to-reschedule. A SINGLE DndContext wraps both the `md:+`
  // 7-column grid AND the `< md` agenda (the agenda renders inside WeekView),
  // so a chip dragged in either layout resolves against the same droppable
  // ids (the day `date`).
  const drag = useEntryDrag();

  // S18 — at `< md` (≤ 767px, most phones in portrait) render the agenda
  // (vertical scrollable list grouped by day). At `md:+` the legacy
  // 7-column grid renders. The breakpoint mirrors the calendar UX gap:
  // 7 columns at 375px = 53px each — illegible even with the 2-letter
  // weekday header.
  const isBelowMd = useMediaQuery(MEDIA_QUERIES.belowMd);

  return (
    <section data-testid="week-view" className="border-border overflow-hidden rounded-md border">
      <div className="flex justify-end p-2">
        <Button type="button" size="sm" variant="outline" onClick={() => setRepeatOpen(true)}>
          <CopyPlus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          {t('calendar.repeatWeek.title')}
        </Button>
      </div>

      {query.isLoading && (
        <div className="text-muted-foreground p-6 text-center text-sm">{t('common.loading')}</div>
      )}

      {query.isError && (
        <div
          data-testid="week-view-error"
          className="text-destructive p-6 text-center text-sm"
          role="alert"
        >
          {t('common.loadFailed')}
        </div>
      )}

      {paidQuery.isError && (
        <div
          data-testid="week-view-paid-error"
          className="text-destructive px-6 py-2 text-center text-xs"
          role="alert"
        >
          {t('payments.loadError')}
        </div>
      )}

      {query.data && (
        <DndContext
          sensors={drag.sensors}
          onDragStart={drag.onDragStart}
          onDragEnd={drag.onDragEnd}
          onDragCancel={drag.onDragCancel}
          accessibility={{
            announcements: drag.announcements,
            screenReaderInstructions: drag.screenReaderInstructions,
          }}
        >
          {isBelowMd ? (
            <div data-testid="week-view-agenda-wrap" className="p-2">
              <WeekAgendaView
                start={query.data.start}
                end={query.data.end}
                entriesByDate={visibleByDate ?? query.data.entriesByDate}
                cardsById={query.data.cardsById}
                entriesByCard={query.data.entriesByCard}
                onEntryEdit={handleEntryEdit}
                dragEnabled
                paidEntries={paidEntries}
              />
            </div>
          ) : (
            // Match the MonthView grid treatment: a darker tinted background
            // painted by the parent shows through the column gaps as a clearly
            // visible divider line, so individual day columns read as discrete
            // cards even with full card-color entry chips inside.
            <div data-testid="week-view-grid" className="bg-foreground/20 grid grid-cols-7 gap-1">
              {days.map((day, idx) => {
                const date = formatLocalDate(day);
                const dayEntries = visibleByDate?.get(date) ?? [];
                const isToday = isSameDay(day, today);
                return (
                  <WeekDayColumn
                    key={date}
                    date={date}
                    isToday={isToday}
                    label={weekdayHeaders[idx] ?? ''}
                    shortDate={formatDate(date).slice(0, 5)}
                    onDayClick={flow.handleDayClick}
                  >
                    {dayEntries.map((entry) => {
                      const card = query.data!.cardsById.get(entry.cardId);
                      const cardEntries = query.data!.entriesByCard.get(entry.cardId) ?? [];
                      // A retainer is paid per month: a "0.00 EUR" on its entry reads as unpaid work.
                      const earnings =
                        card && !isRetainerEntry(entry, card)
                          ? earningsForEntry(entry, card, cardEntries)
                          : undefined;
                      return (
                        <EntryChip
                          key={entry.id}
                          entry={entry}
                          card={card}
                          variant="row"
                          stacked
                          earningsEur={earnings}
                          onEdit={handleEntryEdit}
                          dragEnabled
                          paid={paidEntries?.has(entry.id) ?? false}
                        />
                      );
                    })}
                  </WeekDayColumn>
                );
              })}
            </div>
          )}

          {/* Drag clone follows the pointer/finger across both layouts. */}
          <DragOverlay>
            {drag.activeEntry ? (
              <EntryChip entry={drag.activeEntry} card={drag.activeCard} variant="row" />
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      {repeatOpen && (
        <RepeatWeekDialog anchorDate={anchorDate} onClose={() => setRepeatOpen(false)} />
      )}

      {flow.pickerDate != null && (
        <DayPickerModal
          open
          date={flow.pickerDate}
          onOpenChange={(o) => {
            if (!o) flow.closePicker();
          }}
          onPick={(card) => {
            flow.createEntryForCardOnDate(card, flow.pickerDate!);
            flow.closePicker();
          }}
        />
      )}

      {flow.pendingDelete && (
        <ConfirmDialog
          open
          onOpenChange={(o) => {
            if (!o) flow.closeDelete();
          }}
          title={t('entries.confirmDelete.title')}
          body={t('entries.confirmDelete.body', {
            card: flow.pendingDelete.card.name,
            date: formatDate(flow.pendingDelete.date),
          })}
          confirmLabel={t('entries.confirmDelete.confirm')}
          cancelLabel={t('entries.confirmDelete.cancel')}
          onConfirm={flow.confirmDelete}
        />
      )}

      {/* S17: inline entry-edit modal, mounted once at WeekView root. */}
      <EntryEditModal
        entryId={editingEntryId}
        open={!!editingEntryId}
        onOpenChange={(o) => {
          if (!o) setEditingEntryId(null);
        }}
      />
    </section>
  );
}

interface WeekDayColumnProps {
  date: string;
  isToday: boolean;
  label: string;
  shortDate: string;
  onDayClick: (date: string) => void;
  children: ReactNode;
}

/**
 * S25 — a single `md:+` week grid column, made a droppable target keyed by
 * its `date`. Extracted from the WeekView map because `useDroppable` is a
 * hook and can't be called inside `.map()`. The column keeps its existing
 * day-click create/delete affordance (S05/S06); the `isOver` highlight reads
 * over the chip stack on light/dark. The inner chip list stays
 * `overflow-y-auto` so dnd-kit's built-in auto-scroll can engage when a chip
 * is dragged toward a scrolled column's edge (Task 13).
 */
function WeekDayColumn({
  date,
  isToday,
  label,
  shortDate,
  onDayClick,
  children,
}: WeekDayColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: date });
  return (
    <div
      ref={setNodeRef}
      data-testid={`week-day-${date}`}
      data-today={isToday ? 'true' : 'false'}
      data-drop-over={isOver ? 'true' : 'false'}
      tabIndex={0}
      aria-label={date}
      onClick={() => onDayClick(date)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onDayClick(date);
        }
      }}
      className={cn(
        'bg-background flex min-h-[20rem] flex-col gap-1 p-2 text-left',
        isToday && 'bg-primary/5',
        'hover:bg-accent/30 cursor-pointer transition-colors',
        // S25 — drop-target highlight while a chip hovers this column.
        isOver && 'ring-primary bg-primary/15 ring-2 ring-inset',
      )}
    >
      <header
        className={cn(
          'border-border flex items-baseline justify-between gap-1 border-b pb-1 text-xs font-medium',
          isToday && 'text-primary',
        )}
      >
        <span className="tracking-wide uppercase">{label}</span>
        <span>{shortDate}</span>
      </header>

      <div className="flex flex-col gap-1 overflow-y-auto">{children}</div>
    </div>
  );
}
