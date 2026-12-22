import 'fake-indexeddb/auto';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it } from 'vitest';

import '@/lib/i18n/i18n';
import i18n from '@/lib/i18n/i18n';
import { createCard, createEntry, createPayment, db } from '@/lib/db';

import { DebtsList } from './DebtsList';
import { usePaymentsStore } from './paymentsStore';

beforeEach(async () => {
  await i18n.changeLanguage('en');
  await createCard(db, {
    id: 'c1',
    name: 'Raquel',
    color: '#2563EB',
    position: 0,
    defaultDurationMin: 60,
    defaultStartMinutes: 600,
    rateType: 'hourly',
    hourlyRate: 10,
    fixedTotal: null,
    monthlyTotal: null,
    defaultNote: null,
    isArchived: false,
    archivedAt: null,
  });
  await createEntry(db, {
    id: 'e1',
    cardId: 'c1',
    date: '2025-03-04',
    startMinutes: 600,
    durationMin: 120,
    useCustomPayment: false,
    customPayment: null,
    note: null,
    googleEventId: null,
    syncStatus: 'pending',
    syncError: null,
  });
});

it('opens an owed month on tap and disappears once it is paid', async () => {
  const user = userEvent.setup();
  render(<DebtsList />);
  expect(await screen.findByTestId('debts-total')).toHaveTextContent('20 €');

  await user.click(screen.getByRole('button', { name: /Debts for past months/ }));
  await user.click(screen.getByRole('button', { name: /March 2025 · 20 €/ }));
  expect(usePaymentsStore.getState().period).toBe('2025-03');

  await createPayment(db, {
    id: 'p1',
    cardId: 'c1',
    period: '2025-03',
    amount: 20,
    paidOn: '2025-04-01',
    note: null,
  });
  await expect.poll(() => screen.queryByTestId('debts-total')).toBeNull();
});
