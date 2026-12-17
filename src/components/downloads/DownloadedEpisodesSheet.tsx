import React from 'react';
import { Play, Trash2, X } from 'lucide-react';
import {
  formatBytes,
  type DownloadedAnimeGroup,
  type DownloadItem,
} from '@/services/downloads';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './downloads.module.css';

export interface DownloadedEpisodesSheetProps {
  visible: boolean;
  group: DownloadedAnimeGroup | null;
  onClose: () => void;
  onPlayEpisode: (item: DownloadItem) => void;
  onDeleteEpisode: (item: DownloadItem) => void;
}

export const DownloadedEpisodesSheet: React.FC<DownloadedEpisodesSheetProps> =
  React.memo(function DownloadedEpisodesSheet({
    visible,
    group,
    onClose,
    onPlayEpisode,
    onDeleteEpisode,
  }) {
    const { theme } = useTheme();
    const dialogRef = React.useRef<HTMLDialogElement>(null);
    const playIconColor = getContrastTextColor(theme.colors.primary);

    React.useEffect(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;

      if (visible && group) {
        if (!dialog.open) {
          if (typeof dialog.showModal === 'function') {
            dialog.showModal();
          } else {
            dialog.setAttribute('open', 'true');
          }
        }
      } else if (dialog.open) {
        if (typeof dialog.close === 'function') {
          dialog.close();
        } else {
          dialog.removeAttribute('open');
        }
      }
    }, [visible, group]);

    if (!visible || !group) return null;

    return (
      <dialog
        ref={dialogRef}
        className={styles.sheetDialog}
        aria-label={`EPISODI SALVATI DI ${group.animeTitle.toUpperCase()}`}
        onCancel={(e) => {
          e.preventDefault();
          onClose();
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current) onClose();
        }}
      >
        <div className={styles.sheetHeader}>
          <div style={{ minWidth: 0 }}>
            <h2 className={styles.activeTitle}>
              {group.animeTitle.toUpperCase()}
            </h2>
            <span className={styles.episodeRowMeta}>
              {group.episodesCount}{' '}
              {group.episodesCount === 1 ? 'EPISODIO' : 'EPISODI'} •{' '}
              {formatBytes(group.totalBytes)}
            </span>
          </div>

          <button
            type="button"
            className={styles.iconBtn}
            onClick={onClose}
            aria-label="CHIUDI EPISODI SALVATI"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.sheetList}>
          {group.episodes.map((ep) => (
            <div key={ep.id} className={styles.episodeRow}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className={styles.activeTitle}>
                  {ep.episodeTitle || `EPISODIO ${ep.episodeNumber}`}
                </div>
                <div className={styles.episodeRowMeta}>
                  EP. {ep.episodeNumber} •{' '}
                  {formatBytes(ep.totalBytes || ep.downloadedBytes)}
                </div>
              </div>

              <div className={styles.activeActions}>
                <button
                  type="button"
                  className={styles.smallActionBtn}
                  style={{
                    backgroundColor: theme.colors.primary,
                    borderColor: theme.colors.primary,
                    color: playIconColor,
                  }}
                  onClick={() => onPlayEpisode(ep)}
                  aria-label={`RIPRODUCI EPISODIO ${ep.episodeNumber}`}
                >
                  <Play size={14} fill="currentColor" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  className={styles.deleteBtn}
                  onClick={() => onDeleteEpisode(ep)}
                  aria-label={`ELIMINA EPISODIO ${ep.episodeNumber}`}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </dialog>
    );
  });
