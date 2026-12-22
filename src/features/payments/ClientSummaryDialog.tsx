import { useId, useState } from 'react';
import { Copy, Share2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

import { clientSummary } from './clientSummary';
import type { MonthLedgerRow } from './monthLedger';

export interface ClientSummaryDialogProps {
  row: MonthLedgerRow;
  period: string;
  onClose: () => void;
}

/** Spec 024 — check the text, edit it if needed, then share or copy it. Mount it to open it. */
export function ClientSummaryDialog({ row, period, onClose }: ClientSummaryDialogProps) {
  const { t, i18n } = useTranslation();
  const [text, setText] = useState(() => clientSummary(row, period, t, i18n.language));
  const fieldId = useId();

  const send = async (action: () => Promise<void>, done?: string) => {
    try {
      await action();
    } catch (err) {
      // The user closed the system menu: nothing was sent, nothing failed.
      if (err instanceof DOMException && err.name === 'AbortError') return;
      console.error('[ClientSummaryDialog] could not send the summary:', err);
      toast.error(t('payments.summary.failed'));
      return;
    }
    if (done) toast.success(done);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent variant="bottom-sheet" data-testid="client-summary-dialog">
        <DialogHeader>
          <DialogTitle>{t('payments.summary.title')}</DialogTitle>
          <DialogDescription>{t('payments.summary.hint')}</DialogDescription>
        </DialogHeader>
        <label htmlFor={fieldId} className="sr-only">
          {t('payments.summary.text')}
        </label>
        <textarea
          id={fieldId}
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={Math.min(row.entries.length + 6, 14)}
          className="border-input focus-visible:ring-ring flex w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-sm focus-visible:ring-1 focus-visible:outline-none"
        />
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              void send(() => navigator.clipboard.writeText(text), t('payments.summary.copied'))
            }
          >
            <Copy className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            {t('payments.summary.copy')}
          </Button>
          {'share' in navigator && (
            <Button
              type="button"
              size="sm"
              onClick={() => void send(() => navigator.share({ text }))}
            >
              <Share2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              {t('payments.summary.share')}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
