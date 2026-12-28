import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ResyncModal } from '@/features/calendar-sync/ResyncModal';
import { enqueueSync } from '@/features/sync/enqueueSync';
import { getSyncManager } from '@/features/sync/SyncManager';
import { db, updateSettings } from '@/lib/db';

import { SettingsSection } from './SettingsSection';
import { useCalendarConnection } from './useCalendarConnection';

/**
 * Google Calendar section in Settings. Replaces the S08 stub now that S12
 * lands the real CRUD + cascade-delete + bulk PATCH wiring.
 *
 * Branches by auth + scope state:
 *   - anonymous          -> "Sign in with Google" hint (matches other sections)
 *   - authed, no scope   -> re-consent message
 *   - authed, with scope -> connected status, Re-sync All, Turn off
 *   - turned off         -> Turn on
 *
 * Turning off (spec 019) keeps the calendar id and every event id, so turning
 * on again continues with the same events. It intentionally does NOT delete remote events — per locked
 * decision the cascade is one-way (app -> Calendar). Users who want to wipe
 * the HourTrack calendar do so directly in Google Calendar.
 */
export function CalendarSection() {
  const { t } = useTranslation();
  const { isAuthed, hasCalendarScope, calendarId, isOff, isConnected } = useCalendarConnection();

  const [resyncOpen, setResyncOpen] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);

  const switchMutation = useMutation({
    mutationFn: (off: boolean) => updateSettings(db, { calendarOff: off }),
    onSuccess: (_settings, off) => {
      toast.success(t(off ? 'googleCalendar.disconnected' : 'googleCalendar.turnedOn'));
      // A synced preference; the same flush sends the ops held while off.
      enqueueSync({ op: 'pushDataJson' }, 'CalendarSection');
    },
    onError: (err) => {
      console.error('[CalendarSection] switching the calendar failed:', err);
      toast.error(t('googleCalendar.switchFailed'));
    },
  });

  let statusCopy: string;
  if (!isAuthed) {
    statusCopy = t('googleCalendar.signInRequired');
  } else if (!hasCalendarScope) {
    statusCopy = t('googleCalendar.reconsentRequired');
  } else if (isOff) {
    statusCopy = t('googleCalendar.off');
  } else if (!calendarId) {
    statusCopy = t('googleCalendar.connectedNoCalendar', {
      calendarName: t('googleCalendar.calendarName'),
    });
  } else {
    statusCopy = t('googleCalendar.connected', { calendarName: t('googleCalendar.calendarName') });
  }

  return (
    <SettingsSection
      title={t('settings.calendar.title')}
      testId="settings-calendar"
      subtitle={t('settings.calendar.subtitle')}
    >
      <p className="text-muted-foreground text-sm" data-testid="settings-calendar-status">
        {statusCopy}
      </p>

      {isConnected && calendarId && (
        <p className="text-xs">
          <a
            href={`https://calendar.google.com/calendar/u/0/r?cid=${encodeURIComponent(
              calendarId,
            )}`}
            target="_blank"
            rel="noreferrer"
            className="text-primary underline-offset-2 hover:underline"
            data-testid="settings-calendar-open-link"
          >
            {t('googleCalendar.openInGoogle')}
          </a>
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!isAuthed || !hasCalendarScope || isOff}
          onClick={() => setResyncOpen(true)}
          data-testid="settings-calendar-resync"
        >
          {t('googleCalendar.resyncAll')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!isAuthed || !hasCalendarScope || switchMutation.isPending}
          onClick={() => (isOff ? switchMutation.mutate(false) : setDisconnectOpen(true))}
          data-testid="settings-calendar-switch"
        >
          {t(isOff ? 'googleCalendar.turnOn' : 'googleCalendar.disconnect')}
        </Button>
      </div>

      <ResyncModal
        open={resyncOpen}
        onOpenChange={setResyncOpen}
        mode="only-errored"
        exclusive={(task) => getSyncManager().runExclusive(task)}
        onFinished={() => enqueueSync({ op: 'pushDataJson' }, 'CalendarSection')}
      />

      <ConfirmDialog
        open={disconnectOpen}
        onOpenChange={setDisconnectOpen}
        title={t('googleCalendar.disconnect')}
        body={t('googleCalendar.disconnectConfirm')}
        confirmLabel={t('googleCalendar.disconnectConfirmCta')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => switchMutation.mutate(true)}
      />
    </SettingsSection>
  );
}
