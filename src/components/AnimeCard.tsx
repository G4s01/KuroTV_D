import React from 'react';
import { Check, Film, HeartOff } from 'lucide-react';
import { getContrastTextColor, useTheme } from '@/theme';
import type { AnimeItem } from '@/types';
import { Skeleton } from './skeleton';
import styles from './AnimeCard.module.css';

export interface AnimeCardProps {
  anime: AnimeItem;
  onPress: () => void;
  onToggleSelect?: () => void;
  onRemoveFavorite?: () => void;
  selectionMode?: boolean;
  isSelected?: boolean;
  width?: number;
  height?: number;
  showEpisodeBadge?: boolean;
}

export const AnimeCard: React.FC<AnimeCardProps> = React.memo(
  ({
    anime,
    onPress,
    onToggleSelect,
    onRemoveFavorite,
    selectionMode = false,
    isSelected = false,
    width = 148,
    height = 215,
    showEpisodeBadge = true,
  }) => {
    const { theme } = useTheme();
    const [isImageLoaded, setIsImageLoaded] = React.useState(false);

    const imageUrl = anime.image || anime.thumbnail;
    const episodeText = anime.episode
      ? `EP. ${anime.episode}`
      : anime.badge || anime.subOrDub || null;

    const handleCardClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (onToggleSelect && (e.ctrlKey || e.metaKey || e.shiftKey)) {
        e.preventDefault();
        onToggleSelect();
        return;
      }
      onPress();
    };

    const handleCardKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (onToggleSelect && (e.ctrlKey || e.metaKey || e.shiftKey)) {
          onToggleSelect();
        } else {
          onPress();
        }
      }
    };

    return (
      <div
        role="button"
        tabIndex={0}
        className={styles.container}
        style={{ width }}
        onClick={handleCardClick}
        onKeyDown={handleCardKeyDown}
        onContextMenu={(e) => {
          if (onToggleSelect) {
            e.preventDefault();
            onToggleSelect();
          }
        }}
        aria-label={anime.title.toUpperCase()}
        aria-pressed={selectionMode ? isSelected : undefined}
      >
        <div
          className={styles.posterWrapper}
          style={{
            height,
            borderColor: isSelected ? theme.colors.primary : undefined,
          }}
        >
          {!isImageLoaded && Boolean(imageUrl) && (
            <div className={styles.skeletonLayer}>
              <Skeleton width="100%" height={height} borderRadius={8} />
            </div>
          )}

          {imageUrl ? (
            <img
              src={imageUrl}
              alt={anime.title}
              loading="lazy"
              className={styles.poster}
              onLoad={() => setIsImageLoaded(true)}
              onError={() => setIsImageLoaded(true)}
            />
          ) : (
            <div className={styles.fallbackPoster}>
              <Film size={32} aria-hidden="true" />
            </div>
          )}

          {isSelected && (
            <div
              className={styles.selectedOverlay}
              style={{
                borderColor: theme.colors.primary,
                background: `${theme.colors.primary}28`,
              }}
            />
          )}

          {showEpisodeBadge && episodeText && (
            <span
              className={styles.badge}
              style={{
                background: theme.colors.primary,
                color: getContrastTextColor(theme.colors.primary),
              }}
            >
              {episodeText}
            </span>
          )}

          {onToggleSelect && (
            <button
              type="button"
              className={`${styles.selectionToggle} ${
                selectionMode || isSelected ? styles.selectionToggleVisible : ''
              } ${isSelected ? styles.selectionToggleActive : ''}`}
              style={
                isSelected
                  ? {
                      background: theme.colors.primary,
                      borderColor: theme.colors.primary,
                      color: getContrastTextColor(theme.colors.primary),
                    }
                  : undefined
              }
              onClick={(e) => {
                e.stopPropagation();
                onToggleSelect();
              }}
              aria-label={
                isSelected
                  ? `DESELEZIONA ${anime.title.toUpperCase()}`
                  : `SELEZIONA ${anime.title.toUpperCase()}`
              }
            >
              {isSelected && <Check size={14} strokeWidth={3} aria-hidden="true" />}
            </button>
          )}

          {!selectionMode && onRemoveFavorite && (
            <button
              type="button"
              className={styles.topRightBtn}
              onClick={(e) => {
                e.stopPropagation();
                onRemoveFavorite();
              }}
              title="RIMUOVI DAI PREFERITI"
              aria-label={`RIMUOVI ${anime.title.toUpperCase()} DAI PREFERITI`}
            >
              <HeartOff size={14} aria-hidden="true" />
            </button>
          )}
        </div>

        <span className={styles.title}>{anime.title}</span>
      </div>
    );
  }
);

AnimeCard.displayName = 'AnimeCard';
