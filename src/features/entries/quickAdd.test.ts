import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Card } from '@/shared/types';

import { quickAddEntry } from './quickAdd';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
import { toast } from 'sonner';

function card(overrides: Partial<Card> = {}): Card {
  return {
    id: 'c1',
    name: 'Client',
    color: '#2563EB',
    position: 0,
    defaultDurationMin: 120,
    defaultStartMinutes: 600,
    rateType: 'hourly',
    hourlyRate: 20,
    fixedTotal: null,
    monthlyTotal: null,
    defaultNote: 'note',
    isArchived: false,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => vi.mocked(toast.error).mockClear());

describe('quickAddEntry', () => {
  it('copies the card defaults', () => {
    expect(quickAddEntry(card(), '2026-12-22')).toMatchObject({
      cardId: 'c1',
      date: '2026-12-22',
      startMinutes: 600,
      durationMin: 120,
      note: 'note',
      syncStatus: 'pending',
    });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each([
    ['no duration', { defaultDurationMin: 0 }],
    ['runs past midnight', { defaultStartMinutes: 1320, defaultDurationMin: 240 }],
  ])('refuses a card with %s and says so', (_name, overrides) => {
    expect(quickAddEntry(card(overrides), '2026-12-22')).toBeNull();
    expect(toast.error).toHaveBeenCalledTimes(1);
  });
});
