import { useAuth } from '@/features/auth/authContext';
import { SCOPE_CALENDAR_APP_CREATED } from '@/lib/google/config';

import { useSettingsQuery } from './useSettings';

export interface CalendarConnection {
  isAuthed: boolean;
  hasCalendarScope: boolean;
  /** `null` until the first synced entry or reminder creates the calendar. */
  calendarId: string | null;
  /** The user turned the calendar off (spec 019). */
  isOff: boolean;
  /** Signed in, Calendar scope granted and not turned off: changes reach Google Calendar. */
  isConnected: boolean;
}

/** Google Calendar link state, shared by the Calendar and Notifications sections. */
export function useCalendarConnection(): CalendarConnection {
  const { status, tokens } = useAuth();
  const settingsQuery = useSettingsQuery();

  const hasCalendarScope = (tokens?.scope ?? '').split(' ').includes(SCOPE_CALENDAR_APP_CREATED);
  const calendarId = settingsQuery.data?.hourtrackCalendarId ?? null;
  const isAuthed = status === 'authed';
  const isOff = settingsQuery.data?.calendarOff ?? false;
  return {
    isAuthed,
    hasCalendarScope,
    calendarId,
    isOff,
    isConnected: isAuthed && hasCalendarScope && !isOff,
  };
}
