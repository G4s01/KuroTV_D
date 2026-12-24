import React from 'react';
import { ChevronLeft, ChevronRight, Film, ListVideo, X } from 'lucide-react';
import { AppStorage } from '@/services/storage';
import { getContrastTextColor, useTheme } from '@/theme';
import type { Episode } from '@/types';
import styles from './player.module.css';

interface EpisodePageBatch {
  id: string;
  label: string;
  startIndex: number;
  endIndex: number;
  startNumber: number;
  endNumber: number;
}

export interface PlayerEpisodesCarouselSheetProps {
  isVisible: boolean;
  onClose: () => void;
  episodes: Episode[];
  currentEpisodeNumber: number;
  animeId?: string;
  animeImage?: string;
  onSelectEpisode: (episode: Episode) => void;
}

function buildEpisodeBatches(episodes: Episode[]): EpisodePageBatch[] {
  if (episodes.length === 0) return [];
  const batchSize = episodes.length > 500 ? 50 : 25;
  const batches: EpisodePageBatch[] = [];

  for (let i = 0; i < episodes.length; i += batchSize) {
    const slice = episodes.slice(i, i + batchSize);
    const startNumber = slice[0]?.number ?? i + 1;
    const endNumber = slice[slice.length - 1]?.number ?? i + slice.length;
    batches.push({
      id: `ep-batch-${i}-${startNumber}-${endNumber}`,
      label: `${startNumber}-${endNumber}`,
      startIndex: i,
      endIndex: i + slice.length,
      startNumber,
      endNumber,
    });
  }

  return batches;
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
    const primaryContrast = getContrastTextColor(theme.colors.primary);
    const dialogRef = React.useRef<HTMLDialogElement>(null);
    const bodyRef = React.useRef<HTMLDivElement>(null);
    const activeBatchBtnRef = React.useRef<HTMLButtonElement>(null);

    const batches = React.useMemo(() => buildEpisodeBatches(episodes), [episodes]);

    const currentBatchIndex = React.useMemo(() => {
      if (batches.length === 0) return 0;
      const byEp = batches.findIndex(
        (b) =>
          currentEpisodeNumber >= b.startNumber &&
          currentEpisodeNumber <= b.endNumber
      );
      return byEp >= 0 ? byEp : 0;
    }, [batches, currentEpisodeNumber]);

    const [selectedBatchIndex, setSelectedBatchIndex] =
      React.useState<number>(currentBatchIndex);

    React.useEffect(() => {
      if (isVisible) {
        setSelectedBatchIndex(currentBatchIndex);
      }
    }, [isVisible, currentBatchIndex]);

    const safeBatchIndex =
      batches.length === 0
        ? 0
        : Math.max(0, Math.min(batches.length - 1, selectedBatchIndex));
    const activeBatch = batches[safeBatchIndex];

    const displayedEpisodes = React.useMemo(() => {
      if (!activeBatch) return episodes;
      return episodes.slice(activeBatch.startIndex, activeBatch.endIndex);
    }, [activeBatch, episodes]);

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

    React.useEffect(() => {
      if (!isVisible) return;
      if (bodyRef.current) {
        bodyRef.current.scrollTop = 0;
      }
      activeBatchBtnRef.current?.scrollIntoView?.({
        inline: 'center',
        block: 'nearest',
      });
    }, [isVisible, safeBatchIndex]);

    if (!isVisible) return null;

    const showBatches = batches.length > 1;

    return (
      <dialog
        ref={dialogRef}
        className={`${styles.sheetDialog} ${styles.episodesDialog}`}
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
            {showBatches && activeBatch && (
              <span className={styles.episodesRangeBadge}>
                {activeBatch.label}
              </span>
            )}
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

        {showBatches && (
          <div
            className={styles.episodesBatchBar}
            role="navigation"
            aria-label="PAGINE EPISODI"
            data-testid="player-episodes-batch-bar"
          >
            <button
              type="button"
              className={styles.batchNavBtn}
              disabled={safeBatchIndex <= 0}
              onClick={() => setSelectedBatchIndex((i) => Math.max(0, i - 1))}
              aria-label="PAGINA EPISODI PRECEDENTE"
              title="PAGINA PRECEDENTE"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>

            <div className={styles.episodesBatchPills}>
              {batches.map((batch, idx) => {
                const active = idx === safeBatchIndex;
                return (
                  <button
                    key={batch.id}
                    ref={active ? activeBatchBtnRef : undefined}
                    type="button"
                    className={styles.episodesBatchPill}
                    aria-pressed={active}
                    style={
                      active
                        ? {
                            backgroundColor: theme.colors.primary,
                            borderColor: theme.colors.primary,
                            color: primaryContrast,
                          }
                        : undefined
                    }
                    onClick={() => setSelectedBatchIndex(idx)}
                  >
                    {batch.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className={styles.batchNavBtn}
              disabled={safeBatchIndex >= batches.length - 1}
              onClick={() =>
                setSelectedBatchIndex((i) =>
                  Math.min(batches.length - 1, i + 1)
                )
              }
              aria-label="PAGINA EPISODI SUCCESSIVA"
              title="PAGINA SUCCESSIVA"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}

        <div ref={bodyRef} className={styles.sheetBody}>
          <div className={styles.episodesStrip}>
            {displayedEpisodes.map((ep) => {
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
                  aria-current={isCurrent ? 'true' : undefined}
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
                      <Film size={24} aria-hidden="true" />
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
