import React from 'react';
import type { StorageUsageInfo } from '@/services/downloads';
import { useTheme } from '@/theme';
import styles from './downloads.module.css';

export interface StorageUsageBarProps {
  storage: StorageUsageInfo;
}

export const StorageUsageBar: React.FC<StorageUsageBarProps> = React.memo(
  ({ storage }) => {
    const { theme } = useTheme();
    const usedBytes = storage.appDownloadsBytes;
    const freeBytes = storage.freeDiskBytes ?? 0;
    const totalEst = usedBytes + freeBytes;
    const usedPct =
      totalEst > 0 && usedBytes > 0
        ? Math.min(100, Math.max(1, Math.round((usedBytes / totalEst) * 100)))
        : 0;

    return (
      <div className={styles.storageCard} data-testid="downloads-storage-bar">
        <div className={styles.storageHeader}>
          <span className={styles.storageLabel}>MEMORIA OFFLINE</span>
          <span className={styles.storageValues}>
            KURO:{' '}
            <strong style={{ color: theme.colors.primary }}>
              {storage.appDownloadsFormatted}
            </strong>
            {storage.freeDiskFormatted
              ? ` • LIBERO: ${storage.freeDiskFormatted}`
              : ''}
          </span>
        </div>

        <div className={styles.storageTrack} aria-hidden="true">
          <div
            className={styles.storageFill}
            style={{
              width: `${usedPct}%`,
              backgroundColor: theme.colors.primary,
            }}
          />
        </div>
      </div>
    );
  }
);

StorageUsageBar.displayName = 'StorageUsageBar';
