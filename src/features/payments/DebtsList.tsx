import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { Disclosure } from '@/components/ui/Disclosure';
import { formatMonthYear } from '@/lib/i18n/calendarLocale';

import { formatEur } from './formatEur';
import { roundCents } from './monthLedger';
import { usePaymentsStore } from './paymentsStore';
import { useDebts } from './usePayments';

/** Spec 023 — unpaid past months by client; a month opens on tap. */
export function DebtsList() {
  const { t, i18n } = useTranslation();
  const period = usePaymentsStore((s) => s.period);
  const setPeriod = usePaymentsStore((s) => s.setPeriod);
  const debts = useDebts();

  if (debts.isError) {
    return (
      <p className="text-destructive text-sm" role="alert">
        {t('payments.debts.loadError')}
      </p>
    );
  }
  if (!debts.data || debts.data.length === 0) return null;

  const total = roundCents(debts.data.reduce((sum, debt) => sum + debt.total, 0));
  return (
    // Keyed by month: picking one closes the list, so its rows are in view.
    <Disclosure
      key={period}
      header={
        <span className="flex items-center justify-between gap-2 text-sm font-medium">
          {t('payments.debts.title')}
          <span className="text-destructive font-semibold" data-testid="debts-total">
            {formatEur(total)} €
          </span>
        </span>
      }
    >
      <ul className="flex flex-col gap-3" data-testid="debts-list">
        {debts.data.map(({ card, months, total: owed }) => (
          <li key={card.id} className="flex flex-col gap-1.5">
            <div className="flex justify-between gap-2 text-sm">
              <span className="truncate font-medium">{card.name}</span>
              <span className="shrink-0">{formatEur(owed)} €</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {months.map((month) => (
                <Button
                  key={month.period}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPeriod(month.period)}
                >
                  {formatMonthYear(`${month.period}-01`, i18n.language)} · {formatEur(month.amount)}{' '}
                  €
                </Button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}
