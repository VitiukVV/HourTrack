import 'fake-indexeddb/auto';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import '@/lib/i18n/i18n';

import type * as dbModule from '@/lib/db';
import {
  HourTrackDB,
  createCard,
  createEntry,
  createPayment,
  getEntriesByDateRange,
  initDB,
} from '@/lib/db';
import type { Card, Entry } from '@/shared/types';

import { getSyncManager } from '@/features/sync/SyncManager';
import { useCalendarCardFilter } from '@/features/cards/calendarCardFilterStore';

import { formatDuration } from '@/shared/utils';

import { WeekView } from './WeekView';
import { useCalendarView } from './calendarStore';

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

function renderWeek() {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: 0 },
      mutations: { retry: false },
    },
  });
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={qc}>
        <MemoryRouter>{children}</MemoryRouter>
      </QueryClientProvider>
    );
  }
  return render(<WeekView />, { wrapper: Wrapper });
}

beforeEach(async () => {
  testDb = new HourTrackDB(`hourtrack-weekview-${Math.random().toString(36).slice(2)}`);
  await testDb.open();
  await initDB(testDb);
  sessionStorage.clear();
  useCalendarCardFilter.getState().showAll();
  // 2026-05-14 is a Thursday → week is Mon 11 – Sun 17 May.
  useCalendarView.setState({ mode: 'week', anchorDate: '2026-05-14' });
});

afterEach(async () => {
  await testDb.delete();
  sessionStorage.clear();
});

describe('WeekView', () => {
  it('renders 7 day columns Mon..Sun', async () => {
    renderWeek();
    const cols = await screen.findAllByTestId(/^week-day-/);
    expect(cols).toHaveLength(7);
    expect(cols[0]?.getAttribute('data-testid')).toBe('week-day-2026-05-11');
    expect(cols[6]?.getAttribute('data-testid')).toBe('week-day-2026-05-17');
  });

  it('renders all entries in a day inline (no truncation)', async () => {
    const card = await createCard(testDb, makeCardInput({ name: 'Heavy' }));
    for (let i = 0; i < 6; i++) {
      await createEntry(testDb, makeEntryInput(card.id, '2026-05-12'));
    }
    renderWeek();
    const col = await screen.findByTestId('week-day-2026-05-12');
    await waitFor(() => {
      expect(col.querySelectorAll('[data-testid="entry-chip"]').length).toBe(6);
    });
  });

  it('shows a note marker on entries with notes', async () => {
    const card = await createCard(testDb, makeCardInput({ name: 'Noted' }));
    await createEntry(testDb, makeEntryInput(card.id, '2026-05-13', { note: 'memo' }));
    renderWeek();
    const col = await screen.findByTestId('week-day-2026-05-13');
    await waitFor(() => {
      expect(col.querySelector('[data-testid="note-marker"]')).not.toBeNull();
    });
  });

  it('shows no amount on an entry covered by a monthly retainer', async () => {
    const card = await createCard(
      testDb,
      makeCardInput({ name: 'Retainer', rateType: 'monthly', hourlyRate: null, monthlyTotal: 300 }),
    );
    await createEntry(testDb, makeEntryInput(card.id, '2026-05-13'));
    renderWeek();
    const col = await screen.findByTestId('week-day-2026-05-13');
    await waitFor(() => expect(col.textContent).toContain('Retainer'));
    expect(col.textContent).not.toContain('EUR');
  });

  it('renders DD.MM in column headers', async () => {
    renderWeek();
    const col = await screen.findByTestId('week-day-2026-05-11');
    expect(col.textContent).toMatch(/11\.05/);
  });

  // The 6-of-7 `border-r` + `last:border-r-0` per-column treatment was
  // replaced with a darker grid-bg + 4px column gap painted at the parent.
  // The contract is now: parent grid has `bg-foreground/20 gap-1`, each
  // column paints its own `bg-background` so the gap shows through as a
  // clearly visible divider. Mirrors the MonthView grid divider scheme so
  // both views read as discrete-day cards even with full card-color chips.
  it('spec 017 — grid shows only entries of chosen cards', async () => {
    const shown = await createCard(testDb, makeCardInput({ name: 'Shown' }));
    const hidden = await createCard(testDb, makeCardInput({ name: 'Hidden' }));
    await createEntry(testDb, makeEntryInput(shown.id, '2026-05-12'));
    await createEntry(testDb, makeEntryInput(hidden.id, '2026-05-12'));
    useCalendarCardFilter.getState().toggle(hidden.id, [shown.id, hidden.id]);
    renderWeek();
    const col = await screen.findByTestId('week-day-2026-05-12');
    await waitFor(() => {
      expect(col.querySelectorAll('[data-testid="entry-chip"]').length).toBe(1);
    });
  });

  it('renders 7 columns with the foreground-tinted grid divider', async () => {
    renderWeek();
    const cols = await screen.findAllByTestId(/^week-day-/);
    expect(cols).toHaveLength(7);
    // Each column paints its own bg — `bg-background` for non-today,
    // `bg-primary/5` for today. tailwind-merge dedupes so we test
    // membership in the allowed set rather than the literal token.
    for (const col of cols) {
      expect(col.className).toMatch(/\b(bg-background|bg-primary\/5)\b/);
    }
    const grid = screen.getByTestId('week-view-grid');
    expect(grid.className).toMatch(/bg-foreground\/20/);
    expect(grid.className).toMatch(/\bgap-1\b/);
  });
});

/**
 * S18 — responsive: agenda vs grid based on matchMedia(`< md`).
 *
 * Uses the matchMedia polyfill from `vitest.setup.ts`. Per-test override
 * flips the `matches` flag so both branches are exercised.
 */
describe('WeekView — responsive (S18)', () => {
  afterEach(() => {
    // Restore the default polyfill (matches:false) between tests in this
    // suite so the next test's branch is deterministic.
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  it('renders the agenda view at `< md` (matches: true)', async () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    const card = await createCard(testDb, makeCardInput({ name: 'Mobile' }));
    await createEntry(testDb, makeEntryInput(card.id, '2026-05-13'));
    renderWeek();

    expect(await screen.findByTestId('week-view-agenda-wrap')).toBeInTheDocument();
    expect(screen.queryByTestId('week-view-grid')).not.toBeInTheDocument();
  });

  it('spec 017 — agenda shows only chosen cards; a fully hidden day reads empty', async () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    const shown = await createCard(testDb, makeCardInput({ name: 'Shown' }));
    const hidden = await createCard(testDb, makeCardInput({ name: 'Hidden' }));
    await createEntry(testDb, makeEntryInput(shown.id, '2026-05-12'));
    await createEntry(testDb, makeEntryInput(hidden.id, '2026-05-13'));
    useCalendarCardFilter.getState().toggle(hidden.id, [shown.id, hidden.id]);
    renderWeek();

    await waitFor(() => expect(screen.getAllByTestId('entry-chip')).toHaveLength(1));
    expect(screen.getByTestId('week-agenda-day-2026-05-13-empty')).toBeInTheDocument();
    // The week total counts visible entries only (one 2h entry), so a
    // screenshot shows no other client's hours.
    expect(screen.getByTestId('week-agenda-total').textContent).toContain(formatDuration(120));
  });

  it('spec 017 — agenda for a week whose entries are all hidden shows the empty week', async () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    const hidden = await createCard(testDb, makeCardInput({ name: 'Hidden' }));
    await createEntry(testDb, makeEntryInput(hidden.id, '2026-05-13'));
    useCalendarCardFilter.getState().hideAll();
    renderWeek();
    expect(await screen.findByTestId('week-agenda-empty')).toBeInTheDocument();
    expect(screen.queryAllByTestId('entry-chip')).toHaveLength(0);
  });

  it('marks a paid cleaning in the agenda (010)', async () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    const card = await createCard(testDb, makeCardInput({ name: 'Amparo' }));
    const paid = await createEntry(testDb, makeEntryInput(card.id, '2026-05-13'));
    await createEntry(testDb, makeEntryInput(card.id, '2026-05-14'));
    await createPayment(testDb, {
      id: 'p1',
      cardId: card.id,
      period: '2026-05',
      amount: 20,
      paidOn: '2026-05-13',
      note: null,
      entryId: paid.id,
    });
    renderWeek();

    await waitFor(() => expect(screen.getAllByTestId('paid-marker')).toHaveLength(1));
    expect(screen.getAllByTestId('entry-chip')).toHaveLength(2);
  });

  it('marks a paid cleaning in the grid (010)', async () => {
    const card = await createCard(testDb, makeCardInput({ name: 'Amparo' }));
    const paid = await createEntry(testDb, makeEntryInput(card.id, '2026-05-13'));
    await createEntry(testDb, makeEntryInput(card.id, '2026-05-14'));
    await createPayment(testDb, {
      id: 'p1',
      cardId: card.id,
      period: '2026-05',
      amount: 20,
      paidOn: '2026-05-13',
      note: null,
      entryId: paid.id,
    });
    renderWeek();

    expect(await screen.findByTestId('week-view-grid')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByTestId('paid-marker')).toHaveLength(1));
    expect(screen.getAllByTestId('entry-chip')).toHaveLength(2);
  });

  it('renders the grid at `md:+` (matches: false)', async () => {
    // Default polyfill (matches:false) handles this branch.
    renderWeek();
    expect(await screen.findByTestId('week-view-grid')).toBeInTheDocument();
    expect(screen.queryByTestId('week-view-agenda-wrap')).not.toBeInTheDocument();
  });
});

describe('WeekView — repeat last week (spec 025)', () => {
  it('previews last week, leaves taken days unticked, and creates only the ticked entries', async () => {
    const user = userEvent.setup();
    const spy = vi.spyOn(getSyncManager(), 'enqueue');
    const card = await createCard(testDb, makeCardInput({ name: 'Raquel' }));
    const archived = await createCard(testDb, makeCardInput({ name: 'Old', isArchived: true }));
    const own = { useCustomPayment: true, customPayment: 33, note: 'windows' };
    await createEntry(
      testDb,
      makeEntryInput(card.id, '2026-05-04', { ...own, googleEventId: 'ev', syncStatus: 'synced' }),
    );
    await createEntry(testDb, makeEntryInput(card.id, '2026-05-05'));
    await createEntry(testDb, makeEntryInput(card.id, '2026-05-06'));
    await createEntry(testDb, makeEntryInput(card.id, '2026-05-07', { durationMin: 0 }));
    await createEntry(testDb, makeEntryInput(archived.id, '2026-05-08'));
    await createEntry(testDb, makeEntryInput(card.id, '2026-05-13'));

    renderWeek();
    await user.click(screen.getByRole('button', { name: 'Repeat last week' }));
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes.map((box) => (box as HTMLInputElement).checked)).toEqual([true, true, false]);
    expect(boxes[0]?.closest('label')).toHaveTextContent('Mon 11.05 · Raquel');
    expect(boxes[0]?.closest('label')).toHaveTextContent('33 € · windows');

    await user.click(boxes[1]!);
    await user.click(screen.getByRole('button', { name: 'Add (1)' }));
    await waitFor(() => expect(screen.queryByTestId('repeat-week-dialog')).toBeNull());

    const week = await getEntriesByDateRange(testDb, '2026-05-11', '2026-05-17');
    expect(week.map((e) => e.date)).toEqual(['2026-05-11', '2026-05-13']);
    expect(week[0]).toMatchObject({ ...own, startMinutes: 600, googleEventId: null });
    expect(spy.mock.calls.map(([op]) => [op.op, op.entityId])).toEqual([
      ['pushDataJson', week[0]?.id],
      ['createCalendarEvent', week[0]?.id],
    ]);
    spy.mockRestore();
  });

  it('keeps an entry unticked when a sync brings in one for its day', async () => {
    const user = userEvent.setup();
    const card = await createCard(testDb, makeCardInput({ name: 'Raquel' }));
    await createEntry(testDb, makeEntryInput(card.id, '2026-05-04'));
    renderWeek();
    await user.click(screen.getByRole('button', { name: 'Repeat last week' }));
    await user.click(await screen.findByRole('checkbox'));
    await createEntry(testDb, makeEntryInput(card.id, '2026-05-11'));
    await screen.findByText('This day already has an entry');
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  });

  it('says when there is nothing to repeat', async () => {
    const user = userEvent.setup();
    renderWeek();
    await user.click(screen.getByRole('button', { name: 'Repeat last week' }));
    expect(await screen.findByText(/no entries last week/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add (0)' })).toBeDisabled();
  });
});

describe('WeekView — paid marks read error (010)', () => {
  it('says the paid marks could not load instead of showing every cleaning unpaid', async () => {
    const filter = vi.spyOn(testDb.payments, 'filter').mockImplementation(() => {
      throw new Error('boom');
    });
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderWeek();
    expect(await screen.findByTestId('week-view-paid-error')).toHaveAttribute('role', 'alert');
    filter.mockRestore();
    errorLog.mockRestore();
  });
});
