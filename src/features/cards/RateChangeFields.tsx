import { useTranslation } from 'react-i18next';

import { Input } from '@/components/ui/input';
import { formatDate } from '@/lib/utils/date';
import { noAutofill } from '@/lib/utils/noAutofill';
import type { CardRate, PastRate } from '@/shared/types';
import { rateAmount } from '@/shared/utils';

const RATE_LABEL_KEYS = {
  hourly: 'cards.rateHistory.hourly',
  fixed: 'cards.rateHistory.fixed',
  monthly: 'cards.rateHistory.monthly',
} as const;

interface RateChangeFieldsProps {
  idPrefix: string;
  from: string;
  onFromChange: (from: string) => void;
  forAll: boolean;
  onForAllChange: (forAll: boolean) => void;
  /** Real start when it differs from the chosen day (a monthly rate is involved). */
  movedTo: string | null;
  error?: string;
}

/** Spec 021 — asks from which day a changed rate applies. */
export function RateChangeFields({
  idPrefix,
  from,
  onFromChange,
  forAll,
  onForAllChange,
  movedTo,
  error,
}: RateChangeFieldsProps) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-rateFrom`} className="text-sm font-medium">
          {t('cards.rateHistory.from')}
        </label>
        <Input
          {...noAutofill('card-rate-from')}
          id={`${idPrefix}-rateFrom`}
          type="date"
          className="w-44"
          value={from}
          disabled={forAll}
          onChange={(e) => onFromChange(e.target.value)}
        />
        {error && (
          <p className="text-destructive text-xs" role="alert">
            {error}
          </p>
        )}
        {movedTo && (
          <p className="text-muted-foreground text-xs" role="status">
            {t('cards.rateHistory.wholeMonth', { date: formatDate(movedTo) })}
          </p>
        )}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="accent-primary size-5 shrink-0"
          checked={forAll}
          onChange={(e) => onForAllChange(e.target.checked)}
        />
        {t('cards.rateHistory.forAll')}
      </label>
    </div>
  );
}

/** The card's rates, newest first, each with the day it starts. */
export function RateHistory({
  card,
}: {
  card: CardRate & { previousRates?: PastRate[] | undefined };
}) {
  const { t } = useTranslation();
  const past = card.previousRates ?? [];
  if (past.length === 0) return null;
  const rates: CardRate[] = [...past, card];
  return (
    <div className="space-y-1 text-sm" data-testid="card-rate-history">
      <p className="font-medium">{t('cards.rateHistory.title')}</p>
      <ul className="text-muted-foreground space-y-0.5">
        {rates
          .map((rate, i) => {
            const start = past[i - 1]?.before;
            const label = t(RATE_LABEL_KEYS[rate.rateType], { amount: rateAmount(rate) ?? 0 });
            return (
              <li key={start ?? 'first'}>
                {start
                  ? t('cards.rateHistory.since', { rate: label, date: formatDate(start) })
                  : t('cards.rateHistory.first', { rate: label })}
              </li>
            );
          })
          .reverse()}
      </ul>
    </div>
  );
}
