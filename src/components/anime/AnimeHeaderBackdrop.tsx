import React from 'react';
import { Maximize2, Play, RotateCcw, Star, X } from 'lucide-react';
import { getContrastTextColor, useTheme } from '@/theme';
import type { AnimeDetail } from '@/types';
import styles from './anime.module.css';

export interface AnimeHeaderBackdropProps {
  anime: AnimeDetail;
  compactHorizontal?: boolean;
  playLabel: string;
  hasEpisodes: boolean;
  hasStartedWatching: boolean;
  onPlayPrimary: () => void;
  onRestartPlayback?: () => void;
}

export const AnimeHeaderBackdrop: React.FC<AnimeHeaderBackdropProps> = ({
  anime,
  compactHorizontal = false,
  playLabel,
  hasEpisodes,
  hasStartedWatching,
  onPlayPrimary,
  onRestartPlayback,
}) => {
  const { theme } = useTheme();
  const [zoomOpen, setZoomOpen] = React.useState(false);
  const dialogRef = React.useRef<HTMLDialogElement>(null);

  const posterSrc = anime.thumbnail || anime.image || anime.banner || '';
  const backdropSrc = anime.banner || posterSrc;
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (zoomOpen) {
      if (!dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
    } else if (dialog.open && typeof dialog.close === 'function') {
      dialog.close();
    }
  }, [zoomOpen]);

  return (
    <>
      <div className={styles.headerCard}>
        {backdropSrc && (
          <div
            className={styles.backdropBlur}
            style={{ backgroundImage: `url(${backdropSrc})` }}
            aria-hidden="true"
          />
        )}

        <div
          className={`${styles.headerInner} ${
            compactHorizontal ? styles.headerInnerCompact : ''
          }`}
        >
          <button
            type="button"
            className={styles.posterBtn}
            onClick={() => posterSrc && setZoomOpen(true)}
            aria-label={`INGRANDISCI LOCANDINA DI ${anime.title.toUpperCase()}`}
          >
            {posterSrc ? (
              <img
                src={posterSrc}
                alt={anime.title}
                className={styles.posterImg}
                loading="eager"
              />
            ) : null}
            <span className={styles.posterZoomHint} aria-hidden="true">
              <Maximize2 size={14} />
            </span>
          </button>

          <div className={styles.titleBlock}>
            <h1 className={styles.animeTitle}>{anime.title.toUpperCase()}</h1>
            {anime.japaneseTitle && (
              <p className={styles.jpTitle}>{anime.japaneseTitle}</p>
            )}

            <div className={styles.badgeRow}>
              {anime.subOrDub && (
                <span className={styles.badge}>
                  {anime.subOrDub.toUpperCase()}
                </span>
              )}
              {(anime.state || anime.status) && (
                <span className={styles.badge}>
                  {String(anime.state || anime.status).toUpperCase()}
                </span>
              )}
              {typeof anime.score === 'number' && anime.score > 0 && (
                <span
                  className={styles.badge}
                  style={{ borderColor: theme.colors.primary, color: theme.colors.primary }}
                >
                  <Star size={11} fill="currentColor" aria-hidden="true" />
                  {anime.score.toFixed(2)}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className={styles.ctaRow}>
          <button
            type="button"
            className={styles.playPrimaryBtn}
            style={{
              backgroundColor: theme.colors.primary,
              color: primaryContrast,
            }}
            onClick={onPlayPrimary}
            disabled={!hasEpisodes}
            data-testid="anime-play-primary"
          >
            <Play size={16} fill="currentColor" aria-hidden="true" />
            <span>{playLabel}</span>
          </button>

          {hasStartedWatching && onRestartPlayback && (
            <button
              type="button"
              className={styles.restartBtn}
              onClick={onRestartPlayback}
              title="RICOMINCIA DALL'EPISODIO 1"
              aria-label="RICOMINCIA DALL'EPISODIO 1"
              data-testid="anime-play-restart"
            >
              <RotateCcw size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {zoomOpen && posterSrc && (
        <dialog
          ref={dialogRef}
          className={styles.lightboxDialog}
          aria-label="LOCANDINA INGRANDITA"
          onCancel={(e) => {
            e.preventDefault();
            setZoomOpen(false);
          }}
          onClick={(e) => {
            if (e.target === dialogRef.current) {
              setZoomOpen(false);
            }
          }}
        >
          <button
            type="button"
            className={styles.lightboxClose}
            onClick={() => setZoomOpen(false)}
            aria-label="CHIUDI LOCANDINA"
          >
            <X size={16} aria-hidden="true" />
          </button>
          <img
            src={posterSrc}
            alt={anime.title}
            className={styles.lightboxImage}
          />
        </dialog>
      )}
    </>
  );
};
