import React from 'react';
import {
  Check,
  Heart,
  Maximize2,
  Play,
  RotateCcw,
  Share2,
  Star,
  X,
} from 'lucide-react';
import anilistIcon from '@/assets/icons/anilist.svg';
import myanimelistIcon from '@/assets/icons/myanimelist.svg';
import youtubeIcon from '@/assets/icons/youtube.svg';
import { openExternalUrl } from '@/services/tauri/platform';
import { getContrastTextColor, useTheme } from '@/theme';
import type { AnimeDetail } from '@/types';
import styles from './anime.module.css';

export interface AnimeHeaderBackdropProps {
  anime: AnimeDetail;
  compactHorizontal?: boolean;
  playLabel: string;
  hasEpisodes: boolean;
  hasStartedWatching: boolean;
  isFavorite?: boolean;
  shareCopied?: boolean;
  onToggleFavorite?: () => void;
  onShare?: () => void;
  onPlayPrimary: () => void;
  onRestartPlayback?: () => void;
}

export const AnimeHeaderBackdrop: React.FC<AnimeHeaderBackdropProps> = ({
  anime,
  compactHorizontal = false,
  playLabel,
  hasEpisodes,
  hasStartedWatching,
  isFavorite = false,
  shareCopied = false,
  onToggleFavorite,
  onShare,
  onPlayPrimary,
  onRestartPlayback,
}) => {
  const { theme } = useTheme();
  const [zoomOpen, setZoomOpen] = React.useState(false);
  const dialogRef = React.useRef<HTMLDialogElement>(null);

  const posterSrc = anime.thumbnail || anime.image || anime.banner || '';
  const backdropSrc = anime.banner || posterSrc;
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  const trailerHref = anime.trailerUrl || anime.trailer;
  const malHref =
    anime.myanimelistLink ||
    (anime.malId ? `https://myanimelist.net/anime/${anime.malId}` : undefined);
  const anilistHref =
    anime.anilistLink ||
    (anime.anilistId
      ? `https://anilist.co/anime/${anime.anilistId}`
      : undefined);
  const hasLinks = Boolean(trailerHref || malHref || anilistHref);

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

        {onToggleFavorite && (
          <button
            type="button"
            className={`${styles.cornerActionBtn} ${styles.cornerActionLeft}`}
            style={
              isFavorite
                ? {
                    borderColor: theme.colors.primary,
                    color: theme.colors.primary,
                  }
                : undefined
            }
            onClick={onToggleFavorite}
            aria-pressed={isFavorite}
            aria-label={isFavorite ? 'RIMUOVI DAI PREFERITI' : 'AGGIUNGI AI PREFERITI'}
            title={isFavorite ? 'RIMUOVI DAI PREFERITI' : 'AGGIUNGI AI PREFERITI'}
            data-testid="anime-favorite-btn"
          >
            <Heart
              size={16}
              fill={isFavorite ? theme.colors.primary : 'none'}
              aria-hidden="true"
            />
          </button>
        )}

        {onShare && (
          <button
            type="button"
            className={`${styles.cornerActionBtn} ${styles.cornerActionRight}`}
            style={
              shareCopied
                ? {
                    borderColor: '#34d399',
                    color: '#34d399',
                  }
                : undefined
            }
            onClick={onShare}
            aria-label={shareCopied ? 'LINK COPIATO' : 'CONDIVIDI'}
            title={shareCopied ? 'LINK COPIATO' : 'CONDIVIDI'}
            data-testid="anime-share-btn"
          >
            {shareCopied ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <Share2 size={16} aria-hidden="true" />
            )}
          </button>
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

        {hasLinks && (
          <div className={styles.linksRow} data-testid="anime-external-links-row">
            {trailerHref && (
              <button
                type="button"
                className={styles.externalLinkBtn}
                onClick={() => void openExternalUrl(trailerHref)}
                data-testid="anime-link-trailer"
              >
                <img
                  src={youtubeIcon}
                  alt=""
                  className={styles.externalLinkIcon}
                  aria-hidden="true"
                />
                <span>TRAILER</span>
              </button>
            )}
            {malHref && (
              <button
                type="button"
                className={styles.externalLinkBtn}
                onClick={() => void openExternalUrl(malHref)}
                data-testid="anime-link-mal"
              >
                <img
                  src={myanimelistIcon}
                  alt=""
                  className={styles.externalLinkIcon}
                  aria-hidden="true"
                />
                <span>MAL</span>
              </button>
            )}
            {anilistHref && (
              <button
                type="button"
                className={styles.externalLinkBtn}
                onClick={() => void openExternalUrl(anilistHref)}
                data-testid="anime-link-anilist"
              >
                <img
                  src={anilistIcon}
                  alt=""
                  className={styles.externalLinkIcon}
                  aria-hidden="true"
                />
                <span>ANILIST</span>
              </button>
            )}
          </div>
        )}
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
