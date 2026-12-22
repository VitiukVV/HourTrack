import 'fake-indexeddb/auto';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import '@/lib/i18n/i18n';
import i18n from '@/lib/i18n/i18n';
import { createEntry, db } from '@/lib/db';
import { getSyncManager } from '@/features/sync/SyncManager';
import type { Entry } from '@/shared/types';

import { ReturnEventsButton } from './ReturnEventsButton';

const add = (id: string, link: Pick<Entry, 'googleEventId' | 'syncStatus'>) =>
  createEntry(db, {
    id,
    cardId: 'c1',
    date: '2026-12-01',
    startMinutes: 600,
    durationMin: 60,
    useCustomPayment: false,
    customPayment: null,
    note: null,
    syncError: null,
    ...link,
  });

beforeEach(async () => {
  await i18n.changeLanguage('en');
  await db.entries.clear();
});
afterEach(() => vi.restoreAllMocks());

it('counts entries whose event is gone and asks for them once', async () => {
  const enqueue = vi.spyOn(getSyncManager(), 'enqueue').mockResolvedValue(undefined);
  await add('has', { googleEventId: 'ev', syncStatus: 'synced' });
  await add('waiting', { googleEventId: null, syncStatus: 'pending' });
  await add('gone', { googleEventId: null, syncStatus: 'synced' });
  render(<ReturnEventsButton cardId="c1" />);

  const button = await screen.findByRole('button', { name: 'Return events to the calendar (1)' });
  await userEvent.click(button);
  expect(enqueue).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      op: 'bulkUpdateCardEvents',
      entityId: 'c1',
      payload: { recreateMissing: true },
    }),
  );
  expect(button).toBeDisabled();
});
