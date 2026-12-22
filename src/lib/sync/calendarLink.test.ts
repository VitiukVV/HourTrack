import { describe, expect, it } from 'vitest';

import { newestCalendar, withNewestLink, type CalendarLink } from './calendarLink';

const link = (overrides: Partial<CalendarLink>): CalendarLink => ({
  googleEventId: null,
  syncStatus: 'pending',
  syncError: null,
  ...overrides,
});

describe('withNewestLink', () => {
  const known = link({ googleEventId: 'ev', syncStatus: 'synced', calendarStampedAt: 'T1' });

  it('takes the newer link and leaves the rest of the row alone', () => {
    const row = { ...link({}), note: 'edit' };
    expect(withNewestLink(row, { ...known, note: 'old' })).toEqual({ ...known, note: 'edit' });
  });

  it('returns the winner itself on a tie or without stamps', () => {
    const row = link({});
    expect(withNewestLink(row, link({ googleEventId: 'ev' }))).toBe(row);
    expect(withNewestLink(known, { ...known, googleEventId: 'x' })).toBe(known);
  });

  it('a failure on a device that never knew the id does not erase it', () => {
    const failed = link({ syncStatus: 'error', syncError: 'offline', calendarStampedAt: 'T2' });
    // Whichever row won by `updatedAt`.
    for (const merged of [withNewestLink(known, failed), withNewestLink(failed, known)]) {
      expect(merged).toMatchObject({ googleEventId: 'ev', syncStatus: 'error' });
    }
  });

  it('an event known to be gone clears the id', () => {
    const gone = link({ syncStatus: 'synced', calendarStampedAt: 'T2' });
    expect(withNewestLink(known, gone).googleEventId).toBeNull();
  });
});

describe('newestCalendar', () => {
  const at = (id: string | null, stamp?: string) => ({
    hourtrackCalendarId: id,
    calendarIdStampedAt: stamp,
  });

  it.each([
    ['fills a missing id', at(null), at('b'), 'b'],
    ['keeps ours without stamps', at('a'), at('b'), 'a'],
    ['takes a newer replacement', at('a', 'T1'), at('b', 'T2'), 'b'],
    ['never takes a missing id', at('a', 'T1'), at(null, 'T2'), 'a'],
  ])('%s', (_name, local, other, expected) => {
    expect(newestCalendar(local, other).hourtrackCalendarId).toBe(expected);
  });
});
