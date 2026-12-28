import { useTranslation } from 'react-i18next';

import type { Card } from '@/shared/types';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/EmptyState';
import { getReadableTextColor } from '@/lib/ui/colors';

import { useArchivedCardsQuery, useRestoreCardMutation } from './useCards';

interface ArchivedCardsListProps {
  /** Optional hard-delete handler. S03 does not ship a hard-delete mutation; */
  /** S08/S10 will wire one (`deleteCardPermanently`) that also tombstones for sync. */
  onDeletePermanently?: (card: Card) => void;
}

/**
 * Renders the archived-cards section consumed by the Settings page (S08).
 * Each row shows the card name + color dot plus Restore and (optionally)
 * Delete permanently buttons. Restore is wired here via
 * `useRestoreCardMutation`; the hard-delete handler is left to the parent so
 * S08 can layer in the double-confirm + Drive tombstone propagation.
 *
 * Empty state surfaces a localized hint.
 */
export function ArchivedCardsList({ onDeletePermanently }: ArchivedCardsListProps) {
  const { t } = useTranslation();
  const query = useArchivedCardsQuery();
  const restore = useRestoreCardMutation();

  const cards = query.data ?? [];

  // Spec 009: a failed read is not "no archived cards".
  if (query.isError) {
    return (
      <p
        className="text-destructive py-3 text-sm"
        role="alert"
        data-testid="archived-cards-load-failed"
      >
        {t('common.loadFailed')}
      </p>
    );
  }

  if (query.isSuccess && cards.length === 0) {
    return (
      <EmptyState
        testId="archived-cards-empty"
        title={t('empty.noArchivedTitle')}
        body={t('empty.noArchivedBody')}
      />
    );
  }

  return (
    <ul className="divide-border divide-y" data-testid="archived-cards-list">
      {cards.map((card) => (
        <li key={card.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <div className="flex items-center gap-2">
            {/* S19 Task 13 — drop the dot; render the card as a small */}
            {/* full-color pill with readable text. */}
            <span
              style={{
                backgroundColor: card.color,
                color: getReadableTextColor(card.color),
              }}
              className="inset-ring-foreground/15 inline-block max-w-[10rem] truncate rounded-full px-2.5 py-0.5 text-xs font-medium inset-ring"
              title={card.name}
            >
              {card.name}
            </span>
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              // A failed restore toasts from the hook's onError.
              onClick={() => restore.mutate(card.id)}
              disabled={restore.isPending}
            >
              {t('cards.restore')}
            </Button>
            {onDeletePermanently && (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={() => onDeletePermanently(card)}
              >
                {t('cards.deletePermanently')}
              </Button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
