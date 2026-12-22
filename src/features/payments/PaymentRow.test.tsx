import 'fake-indexeddb/auto';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';

import type { Card, Payment } from '@/shared/types';

import '@/lib/i18n/i18n';
import i18n from '@/lib/i18n/i18n';
import { createPayment, db, listMonthAdjustmentsByPeriod, listPaymentsByPeriod } from '@/lib/db';

import { PaymentRow } from './PaymentRow';
import type { MonthLedgerRow } from './monthLedger';

const PERIOD = '2026-07';

function wrap(node: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: 0 },
      mutations: { retry: false },
    },
  });
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}

function card(overrides: Partial<Card> = {}): Card {
  return {
    id: 'card-1',
    name: 'Марі',
    color: '#2563EB',
    position: 0,
    defaultDurationMin: 60,
    defaultStartMinutes: 540,
    rateType: 'monthly',
    hourlyRate: null,
    fixedTotal: null,
    monthlyTotal: 250,
    defaultNote: null,
    isArchived: false,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function row(overrides: Partial<MonthLedgerRow> = {}): MonthLedgerRow {
  return {
    card: card(),
    expected: 250,
    calculated: 250,
    adjusted: false,
    received: 0,
    sessions: 2,
    totalMinutes: 300,
    entries: [],
    payments: [],
    ...overrides,
  };
}

beforeEach(async () => {
  await db.payments.clear();
  await db.tombstones.clear();
  await i18n.changeLanguage('en');
});

describe('PaymentRow — status chip + mark-paid visibility', () => {
  it('unpaid row shows the unpaid status and a mark-paid button', () => {
    wrap(<PaymentRow row={row()} period={PERIOD} today={new Date(2026, 6, 16)} />);
    expect(screen.getByTestId('payment-row-status')).toHaveTextContent('Unpaid');
    expect(screen.getByTestId('payment-row')).toHaveAttribute('data-status', 'unpaid');
    expect(screen.getByTestId('payment-row-mark-paid')).toBeInTheDocument();
  });

  it('paid row hides the mark-paid button', () => {
    wrap(<PaymentRow row={row({ received: 250 })} period={PERIOD} today={new Date(2026, 6, 16)} />);
    expect(screen.getByTestId('payment-row-status')).toHaveTextContent('Paid');
    expect(screen.queryByTestId('payment-row-mark-paid')).not.toBeInTheDocument();
  });

  it('partial row shows "received of expected" and the partial chip', () => {
    wrap(<PaymentRow row={row({ received: 120 })} period={PERIOD} today={new Date(2026, 6, 16)} />);
    expect(screen.getByTestId('payment-row-status')).toHaveTextContent('Partial');
    expect(screen.getByTestId('payment-row-received')).toHaveTextContent('120 of 250');
  });

  it('past unpaid period renders as overdue', () => {
    wrap(<PaymentRow row={row()} period="2026-06" today={new Date(2026, 6, 16)} />);
    expect(screen.getByTestId('payment-row')).toHaveAttribute('data-status', 'overdue');
    expect(screen.getByTestId('payment-row-status')).toHaveTextContent('Overdue');
  });
});

describe('PaymentRow — summary for the client (spec 024)', () => {
  it('is offered on a paid row, but not in a month without work', async () => {
    const user = userEvent.setup();
    const view = wrap(<PaymentRow row={row({ received: 250 })} period={PERIOD} />);
    await user.click(screen.getByTestId('payment-row-summary'));
    expect(await screen.findByTestId('client-summary-dialog')).toBeInTheDocument();
    view.unmount();
    wrap(<PaymentRow row={row({ sessions: 0 })} period={PERIOD} />);
    expect(screen.queryByTestId('payment-row-summary')).not.toBeInTheDocument();
  });
});

describe('PaymentRow — mark-paid flow', () => {
  it('prefills the remaining balance and creates a payment on confirm', async () => {
    const user = userEvent.setup();
    wrap(<PaymentRow row={row({ received: 100 })} period={PERIOD} today={new Date(2026, 6, 16)} />);

    await user.click(screen.getByTestId('payment-row-mark-paid'));

    const dialog = await screen.findByTestId('mark-paid-dialog');
    const amountInput = within(dialog).getByLabelText(/Amount/i) as HTMLInputElement;
    // remaining = expected 250 - received 100 = 150
    expect(amountInput.value).toBe('150');

    await user.click(within(dialog).getByTestId('mark-paid-confirm'));

    await waitFor(async () => {
      const payments = await listPaymentsByPeriod(db, PERIOD);
      expect(payments).toHaveLength(1);
      expect(payments[0]?.amount).toBe(150);
      expect(payments[0]?.cardId).toBe('card-1');
      expect(payments[0]?.period).toBe(PERIOD);
    });
  });
});

describe('PaymentRow — payment history', () => {
  it('expands to show payment history and deletes a payment', async () => {
    const user = userEvent.setup();
    // Seed an existing payment in the db AND in the row prop.
    const existing = await createPayment(db, {
      id: 'pay-x',
      cardId: 'card-1',
      period: PERIOD,
      amount: 80,
      paidOn: '2026-07-10',
      note: 'cash',
    });
    const seeded: Payment = existing;

    wrap(
      <PaymentRow
        row={row({ received: 80, payments: [seeded] })}
        period={PERIOD}
        today={new Date(2026, 6, 16)}
      />,
    );

    await user.click(screen.getByTestId('payment-row-toggle'));
    expect(await screen.findByTestId('payment-history')).toBeInTheDocument();
    expect(screen.getByTestId('payment-history-item')).toHaveTextContent('80');

    // Delete → confirm.
    await user.click(screen.getByTestId('payment-history-delete'));
    const confirmBtn = await screen.findByRole('button', { name: /^Delete$/i });
    await user.click(confirmBtn);

    await waitFor(async () => {
      const payments = await listPaymentsByPeriod(db, PERIOD);
      expect(payments).toHaveLength(0);
    });
  });
});

describe('PaymentRow — spec 011 expected amount', () => {
  it('tapping the expected amount opens the editor and saves an adjustment', async () => {
    const user = userEvent.setup();
    await db.monthAdjustments.clear();
    wrap(<PaymentRow row={row({ received: 200 })} period={PERIOD} today={new Date(2026, 6, 16)} />);
    const button = screen.getByTestId('payment-row-expected');
    expect(button).toHaveAccessibleName(/change the expected amount/i);
    await user.click(button);
    const dialog = await screen.findByTestId('expected-amount-dialog');
    const input = within(dialog).getByLabelText(/expected amount/i);
    await user.clear(input);
    await user.type(input, '200');
    await user.click(within(dialog).getByTestId('expected-amount-save'));
    await waitFor(async () =>
      expect(await listMonthAdjustmentsByPeriod(db, PERIOD)).toEqual([
        expect.objectContaining({ amount: 200 }),
      ]),
    );
  });

  it('an adjusted row shows the calculated amount next to the expected one', () => {
    wrap(
      <PaymentRow
        row={row({ expected: 200, calculated: 250, adjusted: true, received: 200 })}
        period="2026-06"
        today={new Date(2026, 6, 16)}
      />,
    );
    expect(screen.getByTestId('payment-row-expected')).toHaveTextContent('200 €');
    expect(screen.getByTestId('payment-row-calculated')).toHaveTextContent('calc. 250 €');
    expect(screen.getByTestId('payment-row')).toHaveAttribute('data-status', 'paid');
  });

  it('an unadjusted row shows no calculated hint', () => {
    wrap(<PaymentRow row={row()} period={PERIOD} today={new Date(2026, 6, 16)} />);
    expect(screen.queryByTestId('payment-row-calculated')).toBeNull();
  });

  it('mark-paid prefill follows the adjusted amount', async () => {
    const user = userEvent.setup();
    wrap(
      <PaymentRow
        row={row({ expected: 200, calculated: 250, adjusted: true, received: 50 })}
        period={PERIOD}
        today={new Date(2026, 6, 16)}
      />,
    );
    await user.click(screen.getByTestId('payment-row-mark-paid'));
    expect(await screen.findByLabelText(/amount/i, { selector: '#mark-paid-amount' })).toHaveValue(
      150,
    );
  });
});
