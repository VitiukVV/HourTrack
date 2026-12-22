import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface OtherAccountQuestion {
  owner: string;
  email: string;
  pendingChanges: number;
  /** `true` = replace the local data, `false` = cancel the sign-in. */
  answer: (replace: boolean) => void;
}

/** Spec 022 — the account just chosen is not the one this device's data belongs to. */
export function OtherAccountDialog({ question }: { question: OtherAccountQuestion | null }) {
  const { t } = useTranslation();
  return (
    <Dialog open={question !== null} onOpenChange={(open) => !open && question?.answer(false)}>
      <DialogContent variant="bottom-sheet" data-testid="other-account-dialog">
        <DialogHeader>
          <DialogTitle>{t('auth.otherAccount.title')}</DialogTitle>
          <DialogDescription>
            {t('auth.otherAccount.body', { owner: question?.owner, email: question?.email })}
          </DialogDescription>
        </DialogHeader>
        {question && question.pendingChanges > 0 && (
          <p className="text-destructive text-sm" role="alert">
            {t('auth.otherAccount.pending', {
              number: question.pendingChanges,
              owner: question.owner,
            })}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={() => question?.answer(false)}>
            {t('auth.otherAccount.cancel')}
          </Button>
          <Button type="button" variant="destructive" onClick={() => question?.answer(true)}>
            {t('auth.otherAccount.replace')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
