import React from 'react';
import { Pause, Play, X } from 'lucide-react';
import { formatBytes, type DownloadItem } from '@/services/downloads';
import { useTheme } from '@/theme';
import styles from './downloads.module.css';

export interface ActiveDownloadCardProps {
  item: DownloadItem;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onCancel: (id: string) => void;
}

export const ActiveDownloadCard: React.FC<ActiveDownloadCardProps> = React.memo(
  ({ item, onPause, onResume, onCancel }) => {
    const { theme } = useTheme();
    const isDownloading = item.status === 'downloading';
    const isQueued = item.status === 'queued';
    const isPaused = item.status === 'paused';
    const isError = item.status === 'error';

    let statusLabel = 'IN CODA';
    let statusColor = 'var(--kuro-text-secondary)';

    if (isDownloading) {
      statusLabel = 'IN CORSO';
      statusColor = theme.colors.primary;
    } else if (isPaused) {
      statusLabel = 'IN PAUSA';
      statusColor = '#fbbf24';
    } else if (isError) {
      statusLabel = item.error ? item.error.toUpperCase() : 'ERRORE';
      statusColor = '#f87171';
    }

    const writtenFormatted = formatBytes(item.downloadedBytes);
    const totalFormatted =
      item.totalBytes > 0 ? formatBytes(item.totalBytes) : '';
    const speedFormatted =
      isDownloading && (item.speedBytesPerSec ?? 0) > 0
        ? `${formatBytes(item.speedBytesPerSec ?? 0)}/s`
        : '';
    let statsLabel = `${item.progress}% • ${writtenFormatted}${
      totalFormatted ? ` / ${totalFormatted}` : ''
    }${speedFormatted ? ` • ${speedFormatted}` : ''}`;
    if (isQueued) {
      if (totalFormatted) {
        statsLabel = `PESO: ${totalFormatted}`;
      } else if (item.sizeProbeStatus === 'probing') {
        statsLabel = 'CALCOLO DIMENSIONE...';
      } else if (item.sizeProbeStatus === 'unavailable') {
        statsLabel = 'DIMENSIONE N/D';
      } else {
        statsLabel = 'IN ATTESA';
      }
    }

    return (
      <div
        className={styles.activeCard}
        style={isDownloading ? { borderColor: theme.colors.primary } : undefined}
        data-testid={`active-download-${item.id}`}
      >
        {item.animeThumbnail ? (
          <img
            src={item.animeThumbnail}
            alt={item.animeTitle}
            className={styles.activePoster}
          />
        ) : (
          <div className={styles.activePoster} aria-hidden="true" />
        )}

        <div className={styles.activeDetails}>
          <span className={styles.activeTitle}>
            {item.animeTitle.toUpperCase()}
          </span>
          <span className={styles.activeEp}>
            {item.episodeTitle || `EPISODIO ${item.episodeNumber}`}
          </span>

          <div className={styles.activeProgressTrack} aria-hidden="true">
            <div
              className={styles.activeProgressFill}
              style={{
                width: `${Math.max(0, Math.min(100, item.progress))}%`,
                backgroundColor: isError
                  ? '#f87171'
                  : isPaused
                  ? '#fbbf24'
                  : theme.colors.primary,
              }}
            />
          </div>

          <div className={styles.activeStatsRow}>
            <span style={{ color: 'var(--kuro-text-secondary)' }}>
              {statsLabel}
            </span>
            <span style={{ color: statusColor }}>{statusLabel}</span>
          </div>
        </div>

        <div className={styles.activeActions}>
          {isDownloading ? (
            <button
              type="button"
              className={styles.smallActionBtn}
              onClick={() => onPause(item.id)}
              aria-label={`METTI IN PAUSA ${item.episodeTitle}`}
              data-testid={`pause-${item.id}`}
            >
              <Pause size={14} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              className={styles.smallActionBtn}
              onClick={() => onResume(item.id)}
              aria-label={`RIPRENDI ${item.episodeTitle}`}
              data-testid={`resume-${item.id}`}
            >
              <Play size={14} aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            className={styles.smallActionBtn}
            onClick={() => onCancel(item.id)}
            aria-label={`ANNULLA ${item.episodeTitle}`}
            data-testid={`cancel-${item.id}`}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }
);

ActiveDownloadCard.displayName = 'ActiveDownloadCard';
