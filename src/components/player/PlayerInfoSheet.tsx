import React from 'react';
import { Info, X } from 'lucide-react';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './player.module.css';

export interface PlayerInfoSheetProps {
  isVisible: boolean;
  onClose: () => void;
  animeTitle: string;
  episodeNumber: number;
  totalEpisodes?: number | string;
  episodeTitle?: string;
  episodeDescription?: string;
  animeImage?: string;
  description?: string;
  genres?: string[];
  status?: string;
  releaseYear?: number;
}

export const PlayerInfoSheet: React.FC<PlayerInfoSheetProps> = React.memo(
  function PlayerInfoSheet({
    isVisible,
    onClose,
    animeTitle,
    episodeNumber,
    totalEpisodes,
    episodeTitle,
    episodeDescription,
    animeImage,
    description,
    genres = [],
    status,
    releaseYear,
  }) {
    const { theme } = useTheme();
    const dialogRef = React.useRef<HTMLDialogElement>(null);

    React.useEffect(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;

      if (isVisible) {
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
    }, [isVisible]);

    if (!isVisible) return null;

    const safeGenres = Array.isArray(genres) ? genres : [];
    const activeDescription = episodeDescription || description || 'NESSUNA SINOSSI DISPONIBILE.';

    let episodeBadgeText = `EPISODIO ${episodeNumber}`;
    if (totalEpisodes !== undefined && totalEpisodes !== null && totalEpisodes !== '') {
      const str = String(totalEpisodes).trim();
      if (str.includes('/')) {
        const parts = str.split('/');
        episodeBadgeText += `/${parts[parts.length - 1].trim()}`;
      } else {
        episodeBadgeText += `/${str}`;
      }
    }

    return (
      <dialog
        ref={dialogRef}
        className={`${styles.sheetDialog} ${styles.infoDialog}`}
        aria-labelledby="player-info-title"
        onCancel={(e) => {
          e.preventDefault();
          onClose();
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current) onClose();
        }}
      >
        <div className={styles.sheetHeader}>
          <div className={styles.sheetTitleWrap}>
            <Info size={18} color={theme.colors.primary} aria-hidden="true" />
            <h2 id="player-info-title" className={styles.sheetTitle}>
              SCHEDA INFORMAZIONI
            </h2>
          </div>

          <button
            type="button"
            className={styles.osdCircleBtn}
            style={{ width: 34, height: 34 }}
            onClick={onClose}
            aria-label="CHIUDI SCHEDA INFORMAZIONI"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className={`${styles.sheetBody} ${styles.infoSheetBody}`}>
          <div className={styles.infoTopRow}>
            {animeImage && (
              <img src={animeImage} alt={animeTitle} className={styles.infoPoster} />
            )}

            <div className={styles.infoMetaCol}>
              <h3 className={styles.infoTitle}>
                {animeTitle}
              </h3>

              <span
                className={styles.infoBadge}
                style={{
                  background: theme.colors.primary,
                  color: getContrastTextColor(theme.colors.primary),
                }}
              >
                {episodeBadgeText}
              </span>

              {episodeTitle && (
                <span className={styles.infoEpisodeTitle}>
                  {episodeTitle}
                </span>
              )}

              {(releaseYear || status) && (
                <span className={styles.infoMetaLine}>
                  {[releaseYear ? String(releaseYear) : '', status || '']
                    .filter(Boolean)
                    .join(' • ')
                    .toUpperCase()}
                </span>
              )}

              {safeGenres.length > 0 && (
                <div className={styles.genreChips}>
                  {safeGenres.slice(0, 16).map((g) => (
                    <span key={g} className={styles.genreChip}>
                      {g.toUpperCase()}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className={styles.infoSection}>
            <span className={styles.infoSectionLabel}>
              {episodeDescription ? 'TRAMA EPISODIO' : 'SINOSSI'}
            </span>
            <p className={`${styles.synopsisBox} kuro-raw-text`}>{activeDescription}</p>
          </div>
        </div>
      </dialog>
    );
  }
);
