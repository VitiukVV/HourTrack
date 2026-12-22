import { useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { db, getEntriesByCardId, getSettings } from '@/lib/db';
import { useLiveRead } from '@/lib/db/useLiveRead';
import { SCOPE_CALENDAR_APP_CREATED } from '@/lib/google/config';
import { getTokens } from '@/lib/google/tokenStore';
import { reportEnqueueFailure, type SyncOp } from '@/features/sync/enqueueSync';
import { getSyncManager } from '@/features/sync/SyncManager';

/**
 * Spec 026 — archiving a card removes its events, and taking it out of the
 * archive does not bring them back. Shown while some entries have none:
 * 'synced' without an id is what a removed event leaves behind.
 */
export function ReturnEventsButton({ cardId }: { cardId: string }) {
  const { t } = useTranslation();
  const [asked, setAsked] = useState(false);
  const missing = useLiveRead(`entries:withoutEvent:${cardId}`, async () => {
    const [entries, settings, session] = await Promise.all([
      getEntriesByCardId(db, cardId),
      getSettings(db),
      getTokens(db),
    ]);
    // With the calendar off or not allowed the request would only wait.
    const hasScope = session?.scope.split(' ').includes(SCOPE_CALENDAR_APP_CREATED);
    if (settings?.calendarOff || !hasScope) return 0;
    return entries.filter((entry) => entry.googleEventId === null && entry.syncStatus === 'synced')
      .length;
  }).data;
  if (!missing) return null;

  const returnEvents = async () => {
    const op: SyncOp = {
      op: 'bulkUpdateCardEvents',
      entityType: 'card',
      entityId: cardId,
      payload: { recreateMissing: true },
    };
    setAsked(true);
    try {
      await getSyncManager().enqueue(op);
      toast.success(t('cards.returnEvents.queued'));
    } catch (err) {
      setAsked(false);
      reportEnqueueFailure(op, 'ReturnEventsButton', err);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={asked}
      onClick={() => void returnEvents()}
    >
      <CalendarPlus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
      {t('cards.returnEvents.button', { total: missing })}
    </Button>
  );
}
