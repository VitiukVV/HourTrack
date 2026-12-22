import { useMemo, useState } from 'react';
import { parseISO } from 'date-fns';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { formatDuration } from '@/shared/utils';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useCreateEntriesMutation } from '@/features/entries/useEntries';
import { useEntriesInRange } from '@/features/entries/useEntriesInRange';
import { weekdayShortNames } from '@/lib/i18n/calendarLocale';
import { formatDate } from '@/lib/utils/date';
import { minutesToHHMM } from '@/lib/utils/timeOfDay';

import { repeatCandidates, repeatedEntry, shiftDate } from './repeatWeek';

export interface RepeatWeekDialogProps {
  /** Any date of the week to fill. */
  anchorDate: string;
  onClose: () => void;
}

/** Spec 025 — last week's entries on this week's dates; the ticked ones are created. */
export function RepeatWeekDialog({ anchorDate, onClose }: RepeatWeekDialogProps) {
  const { t, i18n } = useTranslation();
  const lastWeek = useEntriesInRange({ mode: 'week', anchorDate: shiftDate(anchorDate, -7) });
  const thisWeek = useEntriesInRange({ mode: 'week', anchorDate });
  const create = useCreateEntriesMutation();
  // Entries the user switched away from their default tick.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());

  const candidates = useMemo(
    () =>
      lastWeek.data && thisWeek.data
        ? repeatCandidates(lastWeek.data.entries, thisWeek.data.entries, thisWeek.data.cardsById)
        : undefined,
    [lastWeek.data, thisWeek.data],
  );
  const isTicked = ({ source, taken }: { source: { id: string }; taken: boolean }) =>
    taken === toggled.has(source.id);
  const ticked = candidates?.filter(isTicked) ?? [];

  const toggle = (id: string) => {
    const next = new Set(toggled);
    if (!next.delete(id)) next.add(id);
    setToggled(next);
  };

  const confirm = () => {
    create.mutate(ticked.map(repeatedEntry), {
      onSuccess: (entries) => {
        toast.success(t('calendar.repeatWeek.done', { count: entries.length }));
        onClose();
      },
    });
  };

  const weekdays = weekdayShortNames(i18n.resolvedLanguage ?? i18n.language);
  const dayLabel = (date: string) =>
    `${weekdays[(parseISO(date).getDay() + 6) % 7]} ${formatDate(date).slice(0, 5)}`;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent variant="bottom-sheet" data-testid="repeat-week-dialog">
        <DialogHeader>
          <DialogTitle>{t('calendar.repeatWeek.title')}</DialogTitle>
          <DialogDescription>{t('calendar.repeatWeek.hint')}</DialogDescription>
        </DialogHeader>

        {lastWeek.isError || thisWeek.isError ? (
          <p className="text-destructive text-sm" role="alert">
            {t('common.loadFailed')}
          </p>
        ) : !candidates ? (
          <p className="text-muted-foreground text-sm">{t('common.loading')}</p>
        ) : candidates.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('calendar.repeatWeek.empty')}</p>
        ) : (
          <ul className="flex max-h-[50vh] flex-col gap-1 overflow-y-auto">
            {candidates.map((candidate) => {
              const { source, card, date, taken } = candidate;
              const details = [
                `${minutesToHHMM(source.startMinutes)} · ${formatDuration(source.durationMin)}`,
                source.useCustomPayment && `${source.customPayment ?? 0} €`,
                source.note,
              ].filter(Boolean);
              return (
                <li key={source.id}>
                  <label className="flex min-h-[44px] items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      className="accent-primary size-5 shrink-0"
                      checked={isTicked(candidate)}
                      onChange={() => toggle(source.id)}
                    />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate font-medium">
                        {dayLabel(date)} · {card.name}
                      </span>
                      <span className="text-muted-foreground truncate text-xs">
                        {details.join(' · ')}
                      </span>
                      {taken && (
                        <span className="text-xs text-amber-700 dark:text-amber-300">
                          {t('calendar.repeatWeek.taken')}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={ticked.length === 0 || create.isPending}
            onClick={confirm}
          >
            {t('calendar.repeatWeek.confirm', { total: ticked.length })}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
