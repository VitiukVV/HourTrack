import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CALENDAR_CARD_FILTER_STORAGE_KEY,
  isCardVisible,
  useCalendarCardFilter,
  visibleCount,
} from './calendarCardFilterStore';
import { useActiveCardStore } from './useActiveCardStore';

const ALL = ['a', 'b', 'c'];

function selection() {
  return useCalendarCardFilter.getState().visibleCardIds;
}

beforeEach(() => {
  sessionStorage.clear();
  useActiveCardStore.getState().clearActive();
  useCalendarCardFilter.getState().showAll();
});

afterEach(() => {
  sessionStorage.clear();
});

describe('useCalendarCardFilter', () => {
  it('starts at «all» (null)', () => {
    expect(selection()).toBeNull();
  });

  it('toggle from «all» hides only that card, using the available ids as the baseline', () => {
    useCalendarCardFilter.getState().toggle('b', ALL);
    expect(selection()).toEqual(['a', 'c']);
  });

  it('toggle turns a hidden card back on', () => {
    useCalendarCardFilter.getState().hideAll();
    useCalendarCardFilter.getState().toggle('c', ALL);
    expect(selection()).toEqual(['c']);
  });

  it('collapses back to «all» once every available card is on again', () => {
    useCalendarCardFilter.getState().toggle('b', ALL);
    useCalendarCardFilter.getState().toggle('b', ALL);
    expect(selection()).toBeNull();
  });

  it('hideAll → [] and showAll → null', () => {
    useCalendarCardFilter.getState().hideAll();
    expect(selection()).toEqual([]);
    useCalendarCardFilter.getState().showAll();
    expect(selection()).toBeNull();
  });

  it('reveal is a no-op on «all» and on an already visible card', () => {
    useCalendarCardFilter.getState().reveal('a');
    expect(selection()).toBeNull();
    useCalendarCardFilter.getState().hideAll();
    useCalendarCardFilter.getState().reveal('a');
    useCalendarCardFilter.getState().reveal('a');
    expect(selection()).toEqual(['a']);
  });

  it('hiding the active card makes it inactive (toggle)', () => {
    useActiveCardStore.getState().setActiveCardId('b');
    useCalendarCardFilter.getState().toggle('b', ALL);
    expect(useActiveCardStore.getState().activeCardId).toBeNull();
  });

  it('hiding a different card keeps the active card', () => {
    useActiveCardStore.getState().setActiveCardId('a');
    useCalendarCardFilter.getState().toggle('b', ALL);
    expect(useActiveCardStore.getState().activeCardId).toBe('a');
  });

  it('hideAll makes the active card inactive', () => {
    useActiveCardStore.getState().setActiveCardId('a');
    useCalendarCardFilter.getState().hideAll();
    expect(useActiveCardStore.getState().activeCardId).toBeNull();
  });

  it('activating a hidden card (e.g. on the Day page) reveals it', () => {
    useCalendarCardFilter.getState().hideAll();
    useActiveCardStore.getState().setActiveCardId('c');
    expect(selection()).toEqual(['c']);
  });

  it('persists to sessionStorage', () => {
    useCalendarCardFilter.getState().toggle('a', ALL);
    expect(sessionStorage.getItem(CALENDAR_CARD_FILTER_STORAGE_KEY)).toContain('"b"');
  });

  it('rehydration rejects a malformed persisted value, and says so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    sessionStorage.setItem(
      CALENDAR_CARD_FILTER_STORAGE_KEY,
      JSON.stringify({ state: { visibleCardIds: [1, 'x'] }, version: 0 }),
    );
    await useCalendarCardFilter.persist.rehydrate();
    expect(selection()).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();

    sessionStorage.setItem(
      CALENDAR_CARD_FILTER_STORAGE_KEY,
      JSON.stringify({ state: { visibleCardIds: ['x'] }, version: 0 }),
    );
    await useCalendarCardFilter.persist.rehydrate();
    expect(selection()).toEqual(['x']);
  });
});

describe('isCardVisible', () => {
  it('everything is visible on «all»; otherwise only members', () => {
    expect(isCardVisible(null, 'z')).toBe(true);
    expect(isCardVisible(['a'], 'a')).toBe(true);
    expect(isCardVisible(['a'], 'b')).toBe(false);
  });
});

describe('visibleCount', () => {
  it('counts only available cards', () => {
    expect(visibleCount(null, ALL)).toEqual({ shown: 3, total: 3 });
    expect(visibleCount(['a', 'gone'], ALL)).toEqual({ shown: 1, total: 3 });
    expect(visibleCount([], ALL)).toEqual({ shown: 0, total: 3 });
  });
});
