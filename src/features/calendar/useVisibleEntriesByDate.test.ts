import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Entry } from '@/shared/types';

import { useCalendarCardFilter } from '@/features/cards/calendarCardFilterStore';

import { useVisibleEntriesByDate } from './useVisibleEntriesByDate';

function entry(id: string, cardId: string, date: string): Entry {
  return { id, cardId, date } as Entry;
}

const day1 = [entry('1', 'a', '2026-12-01'), entry('2', 'b', '2026-12-01')];
const day2 = [entry('3', 'a', '2026-12-02')];
const day3 = [entry('4', 'c', '2026-12-03')];
const byDate = new Map([
  ['2026-12-01', day1],
  ['2026-12-02', day2],
  ['2026-12-03', day3],
]);

beforeEach(() => {
  sessionStorage.clear();
  useCalendarCardFilter.getState().showAll();
});

describe('useVisibleEntriesByDate', () => {
  it('returns the very same map on «all»', () => {
    const { result } = renderHook(() => useVisibleEntriesByDate(byDate));
    expect(result.current).toBe(byDate);
  });

  it('returns undefined for undefined input', () => {
    const { result } = renderHook(() => useVisibleEntriesByDate(undefined));
    expect(result.current).toBeUndefined();
  });

  it('drops entries of hidden cards and keeps untouched buckets by identity', () => {
    act(() => useCalendarCardFilter.getState().toggle('b', ['a', 'b', 'c']));
    const { result } = renderHook(() => useVisibleEntriesByDate(byDate));
    expect(result.current!.get('2026-12-01')!.map((e) => e.id)).toEqual(['1']);
    expect(result.current!.get('2026-12-02')).toBe(day2);
    expect(result.current!.get('2026-12-03')).toBe(day3);
  });

  it('a day whose entries are all hidden has an empty bucket', () => {
    act(() => useCalendarCardFilter.getState().hideAll());
    const { result } = renderHook(() => useVisibleEntriesByDate(byDate));
    expect(result.current!.get('2026-12-03')).toEqual([]);
  });

  it('is stable across re-renders with the same inputs', () => {
    act(() => useCalendarCardFilter.getState().toggle('b', ['a', 'b', 'c']));
    const { result, rerender } = renderHook(() => useVisibleEntriesByDate(byDate));
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });

  it('follows selection changes', () => {
    const { result } = renderHook(() => useVisibleEntriesByDate(byDate));
    act(() => useCalendarCardFilter.getState().hideAll());
    expect(result.current!.get('2026-12-02')).toEqual([]);
    act(() => useCalendarCardFilter.getState().showAll());
    expect(result.current).toBe(byDate);
  });
});
