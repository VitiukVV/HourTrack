import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import '@/lib/i18n/i18n';
import i18n from '@/lib/i18n/i18n';

import type { Card } from '@/shared/types';

import { useCalendarCardFilter } from '@/features/cards/calendarCardFilterStore';
import { useActiveCardStore } from '@/features/cards/useActiveCardStore';

import { CalendarCardFilter } from './CalendarCardFilter';

let cards: Card[] = [];

vi.mock('@/features/cards/useCards', () => ({
  useCardsQuery: () => ({ data: cards, isSuccess: true, isError: false, isLoading: false }),
}));

function card(id: string, name: string): Card {
  return { id, name, color: '#2563EB', isArchived: false } as Card;
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  sessionStorage.clear();
  useActiveCardStore.getState().clearActive();
  useCalendarCardFilter.getState().showAll();
  cards = [card('v', 'Vacation'), card('c', 'Client'), card('o', 'Other')];
});

async function open() {
  const user = userEvent.setup();
  render(<CalendarCardFilter />);
  await user.click(screen.getByTestId('calendar-card-filter-trigger'));
  return { user, panel: await screen.findByTestId('calendar-card-filter-panel') };
}

describe('CalendarCardFilter', () => {
  it('lists the cards in order, all pressed by default', async () => {
    const { panel } = await open();
    const rows = within(panel).getAllByTestId(/^calendar-card-filter-card-/);
    expect(rows.map((r) => r.textContent)).toEqual(['Vacation', 'Client', 'Other']);
    rows.forEach((r) => expect(r).toHaveAttribute('aria-pressed', 'true'));
  });

  it('Hide all, then choosing two cards keeps the panel open and narrows the selection', async () => {
    const { user, panel } = await open();
    await user.click(within(panel).getByRole('button', { name: 'Hide all' }));
    await user.click(within(panel).getByTestId('calendar-card-filter-card-v'));
    await user.click(within(panel).getByTestId('calendar-card-filter-card-c'));

    expect(screen.getByTestId('calendar-card-filter-panel')).toBeInTheDocument();
    expect(useCalendarCardFilter.getState().visibleCardIds).toEqual(['v', 'c']);
    expect(within(panel).getByTestId('calendar-card-filter-card-o')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('shows N/M and an accessible count only while narrowed', async () => {
    const { user, panel } = await open();
    const trigger = screen.getByTestId('calendar-card-filter-trigger');
    expect(trigger).toHaveAttribute('data-narrowed', 'false');
    expect(trigger.textContent).toBe('Cards');

    await user.click(within(panel).getByTestId('calendar-card-filter-card-o'));
    expect(trigger).toHaveAttribute('data-narrowed', 'true');
    expect(trigger.textContent).toContain('2/3');
    expect(trigger).toHaveAccessibleName('Cards on the calendar: 2 of 3 shown');

    await user.click(within(panel).getByRole('button', { name: 'Show all' }));
    expect(trigger).toHaveAttribute('data-narrowed', 'false');
    expect(useCalendarCardFilter.getState().visibleCardIds).toBeNull();
  });

  it('ignores cards that are no longer in the list when counting', () => {
    useCalendarCardFilter.setState({ visibleCardIds: ['v', 'archived'] });
    render(<CalendarCardFilter />);
    expect(screen.getByTestId('calendar-card-filter-trigger').textContent).toContain('1/3');
  });

  it('still reads as filtered when the selection covers every active card but is not «all»', () => {
    // e.g. the only hidden card was archived — archived cards' entries stay hidden.
    useCalendarCardFilter.setState({ visibleCardIds: ['v', 'c', 'o'] });
    render(<CalendarCardFilter />);
    const trigger = screen.getByTestId('calendar-card-filter-trigger');
    expect(trigger).toHaveAttribute('data-narrowed', 'true');
    expect(trigger.textContent).toContain('3/3');
  });

  it('stays enabled and filtered while narrowed even if no cards are listed', () => {
    cards = [];
    useCalendarCardFilter.setState({ visibleCardIds: ['v'] });
    render(<CalendarCardFilter />);
    const trigger = screen.getByTestId('calendar-card-filter-trigger');
    expect(trigger).toBeEnabled();
    expect(trigger).toHaveAttribute('data-narrowed', 'true');
  });

  it('is disabled when there are no cards', () => {
    cards = [];
    render(<CalendarCardFilter />);
    expect(screen.getByTestId('calendar-card-filter-trigger')).toBeDisabled();
  });
});
