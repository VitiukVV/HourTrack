import type { TFunction } from 'i18next';

import { formatMonthYear } from '@/lib/i18n/calendarLocale';

import { formatEur } from './formatEur';
import { roundCents, type MonthLedgerRow } from './monthLedger';
import { paymentStatus } from './paymentStatus';

/**
 * Spec 024 — the month as a message for the client. Leaves out the card name
 * and the notes: both are the user's own labels, not meant for the client.
 */
export function clientSummary(
  row: MonthLedgerRow,
  period: string,
  t: TFunction,
  lang: string,
): string {
  const hours = (minutes: number) =>
    [
      minutes >= 60 && t('payments.summary.hours', { value: Math.floor(minutes / 60) }),
      (minutes % 60 > 0 || minutes === 0) && t('payments.summary.minutes', { value: minutes % 60 }),
    ]
      .filter(Boolean)
      .join(' ');

  const minutesByDate = new Map<string, number>();
  for (const { date, durationMin } of row.entries) {
    minutesByDate.set(date, (minutesByDate.get(date) ?? 0) + durationMin);
  }
  const days = [...minutesByDate]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, minutes]) => `${date.slice(8)}.${date.slice(5, 7)} — ${hours(minutes)}`);

  const lines = [
    formatMonthYear(`${period}-01`, lang),
    '',
    ...days,
    '',
    t('payments.summary.total', {
      hours: hours(row.totalMinutes),
      amount: formatEur(row.expected),
    }),
  ];
  if (paymentStatus(row.expected, row.received) === 'partial') {
    lines.push(
      t('payments.summary.left', {
        received: formatEur(row.received),
        left: formatEur(roundCents(row.expected - row.received)),
      }),
    );
  }
  return lines.join('\n');
}
