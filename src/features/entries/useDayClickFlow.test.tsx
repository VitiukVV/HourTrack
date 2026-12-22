import 'fake-indexeddb/auto';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as dbModule from '@/lib/db';
import { HourTrackDB, createCard, createEntry, initDB } from '@/lib/db';
import type { Card, Entry } from '@/shared/types';

import { useActiveCardStore } from '@/features/cards/useActiveCardStore';

import { useDayClickFlow } from './useDayClickFlow';

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));
import { toast } from 'sonner';

let testDb: HourTrackDB;
type DbModule = typeof dbModule;

vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<DbModule>();
  return {
    ...actual,
    get db() {
      return testDb;
    },
  };
});

function makeCardInput(overrides: Partial<Card> = {}): Omit<Card, 'createdAt' | 'updatedAt'> {
  return {
    id: crypto.randomUUID(),
    name: 'Card',
    color: '#2563EB',
    position: 0,
    defaultDurationMin: 480,
    defaultStartMinutes: 600,
    rateType: 'hourly',
    hourlyRate: 20,
    fixedTotal: null,
    monthlyTotal: null,
    defaultNote: null,
    isArchived: false,
    archivedAt: null,
    ...overrides,
  };
}

function makeEntryInput(
  cardId: string,
  date: string,
  overrides: Partial<Entry> = {},
): Omit<Entry, 'createdAt' | 'updatedAt'> {
  return {
    id: crypto.randomUUID(),
    cardId,
    date,
    startMinutes: 600,
    durationMin: 120,
    useCustomPayment: false,
    customPayment: null,
    note: null,
    googleEventId: null,
    syncStatus: 'pending',
    syncError: null,
    ...overrides,
  };
}

function wrapper() {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: 0 },
      mutations: { retry: false },
    },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

beforeEach(async () => {
  testDb = new HourTrackDB(`hourtrack-day-flow-${Math.random().toString(36).slice(2)}`);
  await testDb.open();
  await initDB(testDb);
  useActiveCardStore.getState().clearActive();
});

afterEach(async () => {
  await testDb.delete();
  useActiveCardStore.getState().clearActive();
});

describe('useDayClickFlow', () => {
  it('starts with no pickerDate and no pendingDelete', () => {
    const W = wrapper();
    const cardsById = new Map<string, Card>();
    const entriesByCard = new Map<string, Entry[]>();
    const { result } = renderHook(() => useDayClickFlow({ cardsById, entriesByCard }), {
      wrapper: W,
    });

    expect(result.current.pickerDate).toBeNull();
    expect(result.current.pendingDelete).toBeNull();
  });

  it('handleDayClick with no active card sets pickerDate', () => {
    const W = wrapper();
    const cardsById = new Map<string, Card>();
    const entriesByCard = new Map<string, Entry[]>();
    const { result } = renderHook(() => useDayClickFlow({ cardsById, entriesByCard }), {
      wrapper: W,
    });

    act(() => {
      result.current.handleDayClick('2026-05-14');
    });

    expect(result.current.pickerDate).toBe('2026-05-14');
  });

  it('handleDayClick with active card + no existing entry creates an entry', async () => {
    const card = await createCard(testDb, makeCardInput({ defaultDurationMin: 90 }));
    useActiveCardStore.getState().setActiveCardId(card.id);

    const W = wrapper();
    const cardsById = new Map<string, Card>([[card.id, card]]);
    const entriesByCard = new Map<string, Entry[]>();
    const { result } = renderHook(() => useDayClickFlow({ cardsById, entriesByCard }), {
      wrapper: W,
    });

    await act(async () => {
      result.current.handleDayClick('2026-05-14');
    });

    await waitFor(async () => {
      const entries = await testDb.entries.toArray();
      expect(entries).toHaveLength(1);
      expect(entries[0]?.durationMin).toBe(90);
      expect(entries[0]?.date).toBe('2026-05-14');
    });
  });

  it('refuses a card without a duration and says so (spec 018)', async () => {
    vi.mocked(toast.error).mockClear();
    const card = await createCard(testDb, makeCardInput({ defaultDurationMin: 0 }));
    useActiveCardStore.getState().setActiveCardId(card.id);
    const { result } = renderHook(
      () => useDayClickFlow({ cardsById: new Map([[card.id, card]]), entriesByCard: new Map() }),
      { wrapper: wrapper() },
    );

    await act(async () => {
      result.current.handleDayClick('2026-05-14');
    });

    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(await testDb.entries.count()).toBe(0);
  });

  // S16b — verifies the active-card click flow prefills startMinutes from
  // the card's defaultStartMinutes (not a fallback / not zero).
  it('handleDayClick copies card.defaultStartMinutes onto the new entry (10:00 → 600)', async () => {
    const card = await createCard(
      testDb,
      makeCardInput({ defaultDurationMin: 90, defaultStartMinutes: 600 }), // 10:00
    );
    useActiveCardStore.getState().setActiveCardId(card.id);

    const W = wrapper();
    const cardsById = new Map<string, Card>([[card.id, card]]);
    const entriesByCard = new Map<string, Entry[]>();
    const { result } = renderHook(() => useDayClickFlow({ cardsById, entriesByCard }), {
      wrapper: W,
    });

    await act(async () => {
      result.current.handleDayClick('2026-05-14');
    });

    await waitFor(async () => {
      const entries = await testDb.entries.toArray();
      expect(entries).toHaveLength(1);
      expect(entries[0]?.startMinutes).toBe(600);
    });
  });

  it('handleDayClick with active card + existing entry on date sets pendingDelete', async () => {
    const card = await createCard(testDb, makeCardInput({ name: 'Del' }));
    const entry = await createEntry(testDb, makeEntryInput(card.id, '2026-05-14'));
    useActiveCardStore.getState().setActiveCardId(card.id);

    const W = wrapper();
    const cardsById = new Map<string, Card>([[card.id, card]]);
    const entriesByCard = new Map<string, Entry[]>([[card.id, [entry]]]);
    const { result } = renderHook(() => useDayClickFlow({ cardsById, entriesByCard }), {
      wrapper: W,
    });

    act(() => {
      result.current.handleDayClick('2026-05-14');
    });

    expect(result.current.pendingDelete).not.toBeNull();
    expect(result.current.pendingDelete?.entry.id).toBe(entry.id);
  });

  it('closePicker clears pickerDate', () => {
    const W = wrapper();
    const cardsById = new Map<string, Card>();
    const entriesByCard = new Map<string, Entry[]>();
    const { result } = renderHook(() => useDayClickFlow({ cardsById, entriesByCard }), {
      wrapper: W,
    });

    act(() => {
      result.current.handleDayClick('2026-05-14');
    });
    expect(result.current.pickerDate).toBe('2026-05-14');

    act(() => {
      result.current.closePicker();
    });
    expect(result.current.pickerDate).toBeNull();
  });

  it('closeDelete clears pendingDelete', async () => {
    const card = await createCard(testDb, makeCardInput());
    const entry = await createEntry(testDb, makeEntryInput(card.id, '2026-05-14'));
    useActiveCardStore.getState().setActiveCardId(card.id);

    const W = wrapper();
    const cardsById = new Map<string, Card>([[card.id, card]]);
    const entriesByCard = new Map<string, Entry[]>([[card.id, [entry]]]);
    const { result } = renderHook(() => useDayClickFlow({ cardsById, entriesByCard }), {
      wrapper: W,
    });

    act(() => {
      result.current.handleDayClick('2026-05-14');
    });
    expect(result.current.pendingDelete).not.toBeNull();

    act(() => {
      result.current.closeDelete();
    });
    expect(result.current.pendingDelete).toBeNull();
  });

  it('createEntryForCardOnDate persists an entry with card defaults', async () => {
    const card = await createCard(
      testDb,
      makeCardInput({
        defaultDurationMin: 150,
        defaultNote: 'Stand-up',
      }),
    );

    const W = wrapper();
    const cardsById = new Map<string, Card>([[card.id, card]]);
    const entriesByCard = new Map<string, Entry[]>();
    const { result } = renderHook(() => useDayClickFlow({ cardsById, entriesByCard }), {
      wrapper: W,
    });

    await act(async () => {
      result.current.createEntryForCardOnDate(card, '2026-05-15');
    });

    await waitFor(async () => {
      const all = await testDb.entries.toArray();
      expect(all).toHaveLength(1);
      expect(all[0]?.durationMin).toBe(150);
      expect(all[0]?.note).toBe('Stand-up');
    });
  });

  it('S29 Task 13: surfaces an error toast when the create fails', async () => {
    const card = await createCard(testDb, makeCardInput());
    vi.mocked(toast.error).mockClear();

    const W = wrapper();
    const cardsById = new Map<string, Card>([[card.id, card]]);
    const entriesByCard = new Map<string, Entry[]>();
    const { result } = renderHook(() => useDayClickFlow({ cardsById, entriesByCard }), {
      wrapper: W,
    });

    // Force the Dexie write to fail (deleted DB rejects on write).
    await testDb.delete();

    await act(async () => {
      result.current.createEntryForCardOnDate(card, '2026-05-15');
    });

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalled();
    });
  });

  it('confirmDelete deletes the pending entry from DB', async () => {
    const card = await createCard(testDb, makeCardInput());
    const entry = await createEntry(testDb, makeEntryInput(card.id, '2026-05-14'));
    useActiveCardStore.getState().setActiveCardId(card.id);

    const W = wrapper();
    const cardsById = new Map<string, Card>([[card.id, card]]);
    const entriesByCard = new Map<string, Entry[]>([[card.id, [entry]]]);
    const { result } = renderHook(() => useDayClickFlow({ cardsById, entriesByCard }), {
      wrapper: W,
    });

    act(() => {
      result.current.handleDayClick('2026-05-14');
    });

    await act(async () => {
      result.current.confirmDelete();
    });

    await waitFor(async () => {
      const gone = await testDb.entries.get(entry.id);
      expect(gone).toBeUndefined();
    });
  });
});
