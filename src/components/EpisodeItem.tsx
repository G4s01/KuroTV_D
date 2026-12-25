import React from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  MessageSquare,
  Play,
  X,
} from 'lucide-react';
import { getContrastTextColor, useTheme } from '@/theme';
import type { Episode } from '@/types';
import styles from './EpisodeItem.module.css';

export type EpisodeDownloadVisualStatus =
  | 'idle'
  | 'queued'
  | 'downloading'
  | 'completed'
  | 'failed';

export interface EpisodeItemProps {
  episode: Episode;
  variant?: 'grid' | 'list';
  isCurrent?: boolean;
  progressPercent?: number;
  downloadStatus?: EpisodeDownloadVisualStatus;
  downloadProgress?: number;
  onPress: (episode: Episode) => void;
  onDownloadPress?: (episode: Episode) => void;
  onCommentsPress?: (episode: Episode) => void;
}

function renderDownloadIcon(
  status: EpisodeDownloadVisualStatus,
  size = 14
): React.ReactNode {
  switch (status) {
    case 'completed':
      return <CheckCircle2 size={size} className={styles.dlCompleted} aria-hidden="true" />;
    case 'downloading':
      return (
        <>
          <span className={styles.dlIconDefault}>
            <Loader2
              size={size}
              className={`${styles.dlActive} ${styles.spin}`}
              aria-hidden="true"
            />
          </span>
          <span className={styles.dlIconCancel}>
            <X size={size} aria-hidden="true" />
          </span>
        </>
      );
    case 'queued':
      return (
        <>
          <span className={styles.dlIconDefault}>
            <Clock size={size} className={styles.dlQueued} aria-hidden="true" />
          </span>
          <span className={styles.dlIconCancel}>
            <X size={size} aria-hidden="true" />
          </span>
        </>
      );
    case 'failed':
      return <AlertCircle size={size} className={styles.dlFailed} aria-hidden="true" />;
    default:
      return <Download size={size} aria-hidden="true" />;
  }
}

export const EpisodeItem: React.FC<EpisodeItemProps> = React.memo(
  ({
    episode,
    variant = 'grid',
    isCurrent = false,
    progressPercent = 0,
    downloadStatus = 'idle',
    downloadProgress,
    onPress,
    onDownloadPress,
    onCommentsPress,
  }) => {
    const { theme } = useTheme();
    const clampedProgress = Math.max(0, Math.min(100, Math.round(progressPercent)));
    const isWatched = clampedProgress >= 90;
    const primaryContrast = getContrastTextColor(theme.colors.primary);
    const showDownloadButton =
      Boolean(onDownloadPress) || downloadStatus !== 'idle';
    const isCancelableDownload =
      downloadStatus === 'downloading' || downloadStatus === 'queued';
    const downloadActionLabel = isCancelableDownload
      ? `ANNULLA DOWNLOAD EPISODIO ${episode.number}`
      : downloadStatus === 'completed'
        ? `EPISODIO ${episode.number} SCARICATO`
        : downloadStatus === 'failed'
          ? `RIPROVA DOWNLOAD EPISODIO ${episode.number}`
          : `SCARICA EPISODIO ${episode.number}`;

    const handleDownloadClick = (event: React.MouseEvent) => {
      event.stopPropagation();
      onDownloadPress?.(episode);
    };

    const handleCommentsClick = (event: React.MouseEvent) => {
      event.stopPropagation();
      onCommentsPress?.(episode);
    };

    const commentsActionLabel = `COMMENTI EPISODIO ${episode.number}`;

    if (variant === 'list') {
      return (
        <div
          role="button"
          tabIndex={0}
          className={styles.listRow}
          style={
            isCurrent
              ? {
                  borderColor: theme.colors.primary,
                  background: `color-mix(in srgb, ${theme.colors.primary} 14%, var(--kuro-card))`,
                }
              : undefined
          }
          onClick={() => onPress(episode)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onPress(episode);
            }
          }}
          aria-label={`EPISODIO ${episode.number}${episode.title ? ` - ${episode.title}` : ''}`}
          data-testid={`episode-item-${episode.number}`}
        >
          <div className={styles.listLeft}>
            <span
              className={styles.listEpBadge}
              style={
                isCurrent
                  ? {
                      backgroundColor: theme.colors.primary,
                      color: primaryContrast,
                      borderColor: theme.colors.primary,
                    }
                  : undefined
              }
            >
              EP {episode.number}
            </span>
            <div className={styles.listMeta}>
              <span className={styles.listTitle}>
                {episode.title
                  ? episode.title.toUpperCase()
                  : `EPISODIO ${episode.number}`}
              </span>
              <span className={styles.listSub}>
                {isWatched ? (
                  <>
                    <Check size={11} style={{ color: '#34d399' }} aria-hidden="true" />
                    VISTO
                  </>
                ) : clampedProgress > 0 ? (
                  <span>IN CORSO • {clampedProgress}%</span>
                ) : (
                  <span>PRONTO ALLA RIPRODUZIONE</span>
                )}
                {episode.isFinal && <span>• FINALE</span>}
                {downloadStatus === 'downloading' &&
                  typeof downloadProgress === 'number' && (
                    <span className={styles.dlActive}>
                      • SCARICAMENTO {Math.round(downloadProgress)}%
                    </span>
                  )}
                {downloadStatus === 'completed' && (
                  <span className={styles.dlCompleted}>• OFFLINE</span>
                )}
              </span>
            </div>
          </div>

          <div className={styles.listRight}>
            {clampedProgress > 0 && !isWatched && (
              <div className={styles.listProgressBar} aria-hidden="true">
                <div
                  className={styles.listProgressFill}
                  style={{
                    width: `${clampedProgress}%`,
                    backgroundColor: theme.colors.primary,
                  }}
                />
              </div>
            )}

            {onCommentsPress && (
              <button
                type="button"
                className={styles.listCommentsBtn}
                onClick={handleCommentsClick}
                onKeyDown={(e) => e.stopPropagation()}
                title={commentsActionLabel}
                aria-label={commentsActionLabel}
                data-testid={`episode-comments-btn-${episode.number}`}
              >
                <MessageSquare size={15} aria-hidden="true" />
              </button>
            )}

            {showDownloadButton && (
              <button
                type="button"
                className={`${styles.listDownloadBtn} ${
                  isCancelableDownload ? styles.listDownloadBtnCancelable : ''
                }`}
                onClick={handleDownloadClick}
                disabled={!onDownloadPress}
                title={downloadActionLabel}
                aria-label={downloadActionLabel}
              >
                {renderDownloadIcon(downloadStatus, 15)}
              </button>
            )}

            <Play
              size={15}
              style={{
                color: isCurrent ? theme.colors.primary : 'var(--kuro-text-secondary)',
              }}
              aria-hidden="true"
            />
          </div>
        </div>
      );
    }

    return (
      <div
        role="button"
        tabIndex={0}
        className={`${styles.gridCard} ${isCurrent ? styles.gridCardCurrent : ''}`}
        style={
          isCurrent
            ? {
                backgroundColor: theme.colors.primary,
                color: primaryContrast,
                borderColor: theme.colors.primary,
              }
            : isWatched
            ? {
                borderColor: 'rgba(255, 255, 255, 0.22)',
                color: 'var(--kuro-text-secondary)',
              }
            : undefined
        }
        onClick={() => onPress(episode)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onPress(episode);
          }
        }}
        aria-label={`EPISODIO ${episode.number}${isWatched ? ' (VISTO)' : ''}`}
        data-testid={`episode-item-${episode.number}`}
      >
        {showDownloadButton && (
          <button
            type="button"
            className={`${styles.gridDownloadBtn} ${
              downloadStatus !== 'idle' ? styles.gridDownloadBtnVisible : ''
            } ${isCancelableDownload ? styles.gridDownloadBtnCancelable : ''}`}
            onClick={handleDownloadClick}
            disabled={!onDownloadPress}
            title={downloadActionLabel}
            aria-label={downloadActionLabel}
          >
            {renderDownloadIcon(downloadStatus, 12)}
          </button>
        )}

        {isWatched && (
          <span className={styles.gridWatchedCheck} aria-hidden="true">
            <Check
              size={12}
              style={{ color: isCurrent ? primaryContrast : '#34d399' }}
            />
          </span>
        )}

        {onCommentsPress && (
          <button
            type="button"
            className={styles.gridCommentsBtn}
            onClick={handleCommentsClick}
            onKeyDown={(e) => e.stopPropagation()}
            title={commentsActionLabel}
            aria-label={commentsActionLabel}
            data-testid={`episode-comments-btn-${episode.number}`}
          >
            <MessageSquare size={12} aria-hidden="true" />
          </button>
        )}

        <span className={styles.gridNumber}>{episode.number}</span>

        {clampedProgress > 0 && !isWatched && (
          <div className={styles.gridProgressTrack} aria-hidden="true">
            <div
              className={styles.gridProgressFill}
              style={{
                width: `${clampedProgress}%`,
                backgroundColor: isCurrent ? primaryContrast : theme.colors.primary,
              }}
            />
          </div>
        )}
      </div>
    );
  }
);

EpisodeItem.displayName = 'EpisodeItem';
