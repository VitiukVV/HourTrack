import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Card, Entry } from '@/shared/types';

import '@/lib/i18n/i18n';
import i18n from '@/lib/i18n/i18n';

const toastError = vi.fn();
vi.mock('sonner', () => ({
  toast: { error: (msg: string) => toastError(msg), success: vi.fn() },
}));

import { ClientSummaryDialog } from './ClientSummaryDialog';
import { clientSummary } from './clientSummary';
import type { MonthLedgerRow } from './monthLedger';

const entry = (date: string, durationMin: number) =>
  ({ id: date + durationMin, date, durationMin, note: 'door code 1234' }) as Entry;
const row: MonthLedgerRow = {
  card: { id: 'c1', name: 'Grumpy Raquel' } as Card,
  expected: 105,
  calculated: 105,
  adjusted: false,
  received: 0,
  sessions: 3,
  totalMinutes: 210,
  entries: [entry('2026-11-14', 60), entry('2026-11-02', 90), entry('2026-11-14', 60)],
  payments: [],
};

beforeEach(async () => {
  await i18n.changeLanguage('en');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  toastError.mockClear();
});

describe('clientSummary (spec 024)', () => {
  it('lists days in order with one line per day, and nothing private', () => {
    expect(clientSummary(row, '2026-11', i18n.t, 'en')).toBe(
      'November 2026\n\n02.11 — 1 h 30 min\n14.11 — 2 h\n\nTotal: 3 h 30 min · 105 €',
    );
  });

  it('says what is left when part is paid', () => {
    const text = clientSummary({ ...row, received: 40.5 }, '2026-11', i18n.t, 'en');
    expect(text.split('\n').at(-1)).toBe('Received: 40.50 € · left to pay: 64.50 €');
  });
});

describe('ClientSummaryDialog', () => {
  const open = (share: (data: { text: string }) => Promise<void>) => {
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { share }));
    const onClose = vi.fn();
    render(<ClientSummaryDialog row={row} period="2026-11" onClose={onClose} />);
    return onClose;
  };

  it('shares the text as edited', async () => {
    const user = userEvent.setup();
    const share = vi.fn().mockResolvedValue(undefined);
    const onClose = open(share);
    await user.type(screen.getByLabelText('Summary text'), '!');
    await user.click(screen.getByRole('button', { name: 'Share' }));
    expect(share.mock.calls[0]?.[0].text).toMatch(/105 €!$/);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('stays open and silent when the system menu is closed, and reports a real failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const user = userEvent.setup();
    const share = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('closed', 'AbortError'))
      .mockRejectedValueOnce(new Error('no'));
    const onClose = open(share);
    await user.click(screen.getByRole('button', { name: 'Share' }));
    expect(toastError).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Share' }));
    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
  });
});
