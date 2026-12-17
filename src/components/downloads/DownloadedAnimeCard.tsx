import React from 'react';
import { Play, Trash2 } from 'lucide-react';
import {
  formatBytes,
  type DownloadedAnimeGroup,
} from '@/services/downloads';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './downloads.module.css';

export interface DownloadedAnimeCardProps {
  group: DownloadedAnimeGroup;
  onPress: (group: DownloadedAnimeGroup) => void;
  onPlayNext: (group: DownloadedAnimeGroup) => void;
  onDeleteGroup: (group: DownloadedAnimeGroup) => void;
}

export const DownloadedAnimeCard: React.FC<DownloadedAnimeCardProps> = React.memo(
  ({ group, onPress, onPlayNext, onDeleteGroup }) => {
    const { theme } = useTheme();
    const playTextColor = getContrastTextColor(theme.colors.primary);

    return (
      <div
        role="button"
        tabIndex={0}
        className={styles.animeCard}
        onClick={() => onPress(group)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onPress(group);
          }
        }}
        aria-label={`SERIE SCARICATA ${group.animeTitle}`}
        data-testid={`downloaded-group-${group.animeId}`}
      >
        {group.animeThumbnail ? (
          <img
            src={group.animeThumbnail}
            alt={group.animeTitle}
            className={styles.animePoster}
          />
        ) : (
          <div className={styles.animePoster} aria-hidden="true" />
        )}

        <div className={styles.animeDetails}>
          <h3 className={styles.animeTitle}>{group.animeTitle.toUpperCase()}</h3>

          <div className={styles.badgeRow}>
            <span
              className={styles.metaBadge}
              style={{ color: theme.colors.primary }}
            >
              {group.episodesCount}{' '}
              {group.episodesCount === 1 ? 'EPISODIO' : 'EPISODI'}
            </span>
            <span className={styles.metaBadge}>
              {formatBytes(group.totalBytes)}
            </span>
          </div>

          <div className={styles.cardActions}>
            <button
              type="button"
              className={styles.playNextBtn}
              style={{
                backgroundColor: theme.colors.primary,
                color: playTextColor,
              }}
              onClick={(e) => {
                e.stopPropagation();
                onPlayNext(group);
              }}
              aria-label={`RIPRODUCI SUCCESSIVO DI ${group.animeTitle}`}
            >
              <Play size={13} fill="currentColor" aria-hidden="true" />
              <span>RIPRODUCI</span>
            </button>

            <button
              type="button"
              className={styles.deleteBtn}
              onClick={(e) => {
                e.stopPropagation();
                onDeleteGroup(group);
              }}
              aria-label={`ELIMINA SERIE ${group.animeTitle}`}
            >
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    );
  }
);

DownloadedAnimeCard.displayName = 'DownloadedAnimeCard';
