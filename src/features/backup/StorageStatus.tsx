import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { isStoragePersistent } from '@/lib/utils/persistentStorage';

/** Spec 022 — whether the browser promised to keep this device's data. */
export function StorageStatus() {
  const { t } = useTranslation();
  const [persistent, setPersistent] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void isStoragePersistent().then((value) => {
      if (!cancelled) setPersistent(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (persistent === null) return null;
  return (
    <p className="text-muted-foreground text-xs" data-testid="settings-data-storage">
      {t(persistent ? 'settings.data.storagePersistent' : 'settings.data.storageBestEffort')}
    </p>
  );
}
