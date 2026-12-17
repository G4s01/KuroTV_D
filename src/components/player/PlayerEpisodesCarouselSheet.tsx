import React from 'react';
import { Film, ListVideo, X } from 'lucide-react';
import { AppStorage } from '@/services/storage';
import { useTheme } from '@/theme';
import type { Episode } from '@/types';
import styles from './player.module.css';

export interface PlayerEpisodesCarouselSheetProps {
  isVisible: boolean;
  onClose: () => void;
  episodes: Episode[];
  currentEpisodeNumber: number;
  animeId?: string;
  animeImage?: string;
  onSelectEpisode: (episode: Episode) => void;
}

export const PlayerEpisodesCarouselSheet: React.FC<PlayerEpisodesCarouselSheetProps> =
  React.memo(function PlayerEpisodesCarouselSheet({
    isVisible,
    onClose,
    episodes,
    currentEpisodeNumber,
    animeId,
    animeImage,
    onSelectEpisode,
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

    return (
      <dialog
        ref={dialogRef}
        className={styles.sheetDialog}
        aria-labelledby="player-episodes-title"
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
            <ListVideo size={18} color={theme.colors.primary} aria-hidden="true" />
            <h2 id="player-episodes-title" className={styles.sheetTitle}>
              EPISODI ({episodes.length})
            </h2>
          </div>

          <button
            type="button"
            className={styles.osdCircleBtn}
            style={{ width: 34, height: 34 }}
            onClick={onClose}
            aria-label="CHIUDI LISTA EPISODI"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.sheetBody}>
          <div className={styles.episodesStrip}>
            {episodes.map((ep) => {
              const isCurrent = ep.number === currentEpisodeNumber;
              const progress = animeId
                ? AppStorage.getWatchProgress(animeId, ep.number)
                : undefined;
              const progressPercent =
                progress && progress.duration > 0
                  ? Math.min(100, Math.round((progress.currentTime / progress.duration) * 100))
                  : progress?.isCompleted
                    ? 100
                    : 0;
              const cover = ep.thumbnail || animeImage;

              return (
                <button
                  key={`${ep.id}-${ep.number}`}
                  type="button"
                  className={styles.epCard}
                  style={
                    isCurrent
                      ? {
                          borderColor: theme.colors.primary,
                          background: `${theme.colors.primary}20`,
                        }
                      : undefined
                  }
                  onClick={() => {
                    onSelectEpisode(ep);
                    onClose();
                  }}
                >
                  {cover ? (
                    <img
                      src={cover}
                      alt={`Episodio ${ep.number}`}
                      loading="lazy"
                      className={styles.epCardThumb}
                    />
                  ) : (
                    <div
                      className={styles.epCardThumb}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--kuro-text-muted)',
                      }}
                    >
                      <Film size={22} aria-hidden="true" />
                    </div>
                  )}

                  <span className={styles.epCardTitle}>
                    EP. {ep.number}
                    {ep.title && ep.title !== `Episodio ${ep.number}`
                      ? ` • ${ep.title}`
                      : ''}
                  </span>

                  <div className={styles.epCardProgress}>
                    <div
                      style={{
                        width: `${progressPercent}%`,
                        height: '100%',
                        background:
                          progress?.isCompleted || progressPercent >= 90
                            ? theme.colors.success
                            : theme.colors.primary,
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </dialog>
    );
  });
