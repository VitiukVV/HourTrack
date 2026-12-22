import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import '@/lib/i18n/i18n';
import { withUnhandledRejections } from '@/test-utils/withUnhandledRejections';

const createMutateAsync = vi.fn();
const updateMutateAsync = vi.fn();
vi.mock('./useCards', () => ({
  useCreateCardMutation: () => ({ mutateAsync: createMutateAsync, isPending: false }),
  useUpdateCardMutation: () => ({ mutateAsync: updateMutateAsync, isPending: false }),
}));
const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (msg: string) => toastError(msg) } }));

import type { Card } from '@/shared/types';

import { CardModal } from './CardModal';

/** Spec 009 — only a failed write is reported as "couldn't save". */

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

async function fillAndSave() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(/Name/i), 'Raquel');
  await user.type(screen.getByLabelText(/^Hours$/i), '2');
  const rate = screen.getByLabelText(/Hourly rate/i);
  await user.clear(rate);
  await user.type(rate, '25');
  await user.click(screen.getByRole('button', { name: /^Save$/i }));
}

describe('CardModal — save', () => {
  it('a failed create toasts and keeps the dialog open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    createMutateAsync.mockRejectedValueOnce(new Error('disk full'));
    const onOpenChange = vi.fn();
    render(<CardModal open mode="create" onOpenChange={onOpenChange} />);

    await fillAndSave();

    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('a throw from the parent after a successful create is not "couldn\'t save"', async () => {
    await withUnhandledRejections(async (unhandled) => {
      createMutateAsync.mockResolvedValueOnce({ id: 'c1' });
      const onOpenChange = vi.fn(() => {
        throw new Error('parent broke');
      });
      render(<CardModal open mode="create" onOpenChange={onOpenChange} />);

      await fillAndSave();

      await waitFor(() => expect(unhandled).toHaveBeenCalledTimes(1));
      expect(createMutateAsync).toHaveBeenCalledTimes(1);
      expect(toastError).not.toHaveBeenCalled();
    });
  });
});

describe('CardModal — a new rate (spec 021)', () => {
  const card: Card = {
    id: 'c1',
    name: 'Raquel',
    color: '#2563EB',
    position: 0,
    defaultDurationMin: 120,
    defaultStartMinutes: 540,
    rateType: 'hourly',
    hourlyRate: 12,
    fixedTotal: null,
    monthlyTotal: null,
    defaultNote: null,
    isArchived: false,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const rate = { rateType: 'hourly', hourlyRate: 12, fixedTotal: null, monthlyTotal: null };

  async function editRate(value: string, over: Partial<Card> = {}) {
    const user = userEvent.setup();
    render(<CardModal open mode="edit" card={{ ...card, ...over }} onOpenChange={vi.fn()} />);
    const input = screen.getByLabelText(/Hourly rate|Total per month|Monthly/i, {
      selector: 'input',
    });
    await user.clear(input);
    await user.type(input, value);
    return user;
  }
  const save = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: /^Save$/i }));
  };
  const patch = () => updateMutateAsync.mock.calls[0]?.[0].patch as Partial<Card>;

  it('asks for the date, previews the history and keeps the old rate before it', async () => {
    const user = await editRate('15');
    fireEvent.change(screen.getByLabelText('New rate applies from'), {
      target: { value: '2027-01-10' },
    });
    expect(screen.getByTestId('card-rate-history')).toHaveTextContent('15 EUR/h');
    expect(screen.getByTestId('card-rate-history')).toHaveTextContent('10.01.2027');
    await save(user);
    await waitFor(() => expect(updateMutateAsync).toHaveBeenCalledTimes(1));
    expect(patch()).toMatchObject({
      hourlyRate: 15,
      previousRates: [{ ...rate, before: '2027-01-10' }],
    });
  });

  it('can correct the rate of all entries', async () => {
    const user = await editRate('15');
    await user.click(screen.getByLabelText(/all entries/i));
    await save(user);
    await waitFor(() => expect(updateMutateAsync).toHaveBeenCalledTimes(1));
    expect(patch()).toMatchObject({ hourlyRate: 15, previousRates: [] });
  });

  it('starts a monthly rate on the 1st and says so', async () => {
    const user = await editRate('300', {
      rateType: 'monthly',
      hourlyRate: null,
      monthlyTotal: 200,
    });
    fireEvent.change(screen.getByLabelText('New rate applies from'), {
      target: { value: '2027-01-10' },
    });
    expect(screen.getByRole('status')).toHaveTextContent('01.01.2027');
    await save(user);
    await waitFor(() => expect(updateMutateAsync).toHaveBeenCalledTimes(1));
    expect(patch().previousRates?.[0]?.before).toBe('2027-01-01');
  });

  it('does not save without a valid date', async () => {
    const user = await editRate('15');
    fireEvent.change(screen.getByLabelText('New rate applies from'), { target: { value: '' } });
    await save(user);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(updateMutateAsync).not.toHaveBeenCalled();
  });

  it('asks nothing and leaves the history alone when the rate is the same', async () => {
    const user = userEvent.setup();
    render(<CardModal open mode="edit" card={card} onOpenChange={vi.fn()} />);
    expect(screen.queryByLabelText('New rate applies from')).toBeNull();
    await save(user);
    await waitFor(() => expect(updateMutateAsync).toHaveBeenCalledTimes(1));
    expect(patch()).not.toHaveProperty('previousRates');
  });
});
