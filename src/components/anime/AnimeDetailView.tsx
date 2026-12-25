import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowLeft,
  Check,
  Download,
  Play,
  RefreshCw,
} from 'lucide-react';
import {
  BatchBottomSheet,
  type EpisodeBatch,
} from '@/components/BatchBottomSheet';
import { CommentsDrawer } from '@/components/comments';
import { ConfirmModal } from '@/components/ConfirmModal';
import { EpisodeItem } from '@/components/EpisodeItem';
import { AnimeDetailScreenSkeleton } from '@/components/skeleton';
import { useResponsiveLayout } from '@/hooks';
import { DownloadService, type DownloadStatus } from '@/services/downloads';
import { animeDetailQueryOptions } from '@/services/queries';
import { AppStorage } from '@/services/storage';
import { buildAnimeShareUrl } from '@/services/sync/deep-link';
import { getContrastTextColor, useTheme } from '@/theme';
import type { AnimeDetail, AnimeItem, CommentScope, Episode } from '@/types';
import { AnimeControlsBar } from './AnimeControlsBar';
import {
  getAnimeDetailDownloadAdapter,
  getAnimeDetailMalSlot,
  type EpisodeDownloadInfo,
} from './anime-detail-extensions';
import {
  findEpisodeByDeepLinkToken,
  resolveAnimePlayTarget,
} from './anime-playback';
import { AnimeHeaderBackdrop } from './AnimeHeaderBackdrop';
import { AnimeInfoTable } from './AnimeInfoTable';
import { AnimeSynopsis } from './AnimeSynopsis';
import { DownloadOptionsSheet } from './DownloadOptionsSheet';
import styles from './anime.module.css';

function mapStatusToVisual(
  status: DownloadStatus | 'none'
): EpisodeDownloadInfo['status'] {
  switch (status) {
    case 'downloading':
      return 'downloading';
    case 'queued':
    case 'paused':
      return 'queued';
    case 'completed':
      return 'completed';
    case 'error':
      return 'failed';
    default:
      return 'idle';
  }
}

export interface AnimeDetailViewProps {
  animeId: string;
  initialTitle?: string;
  autoPlayEpisode?: string;
  returnToPlayerEpisode?: number;
  onReturnToPlayer?: () => void;
  onBack: () => void;
  onPlayEpisode: (
    anime: AnimeDetail,
    episode: Episode,
    startPositionSeconds?: number
  ) => void;
  onSelectAnime: (item: AnimeItem) => void;
  onSelectGenre?: (genre: string) => void;
}

export const AnimeDetailView: React.FC<AnimeDetailViewProps> = ({
  animeId,
  initialTitle,
  autoPlayEpisode,
  returnToPlayerEpisode,
  onReturnToPlayer,
  onBack,
  onPlayEpisode,
  onSelectAnime: _onSelectAnime,
  onSelectGenre: _onSelectGenre,
}) => {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);
  const queryClient = useQueryClient();
  const layout = useResponsiveLayout();
  const scrollAreaRef = React.useRef<HTMLDivElement>(null);
  const masterPaneRef = React.useRef<HTMLElement>(null);
  const detailPaneRef = React.useRef<HTMLDivElement>(null);

  const {
    data: anime,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery(animeDetailQueryOptions(animeId, queryClient));

  const [isFavorite, setIsFavorite] = React.useState(() =>
    AppStorage.isFavorite(animeId)
  );
  const [selectedServerId] = React.useState(
    () => AppStorage.getSettings().defaultServer || '9'
  );
  const [viewMode, setViewMode] = React.useState<'grid' | 'list'>('grid');
  const [selectedBatchId, setSelectedBatchId] = React.useState<string>('');
  const [batchSheetOpen, setBatchSheetOpen] = React.useState(false);
  const [downloadOptionsOpen, setDownloadOptionsOpen] = React.useState(false);
  const [pendingSingleDownload, setPendingSingleDownload] = React.useState<{
    anime: AnimeDetail;
    episode: Episode;
  } | null>(null);
  const [shareCopied, setShareCopied] = React.useState(false);
  const [commentsState, setCommentsState] = React.useState<{
    open: boolean;
    scope: CommentScope;
    episode: Episode | null;
  }>({ open: false, scope: 'anime', episode: null });
  const [, setDownloadTick] = React.useState(0);

  const handledDeepLinkRef = React.useRef<string | null>(null);
  const refetchedDeepLinkRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    setIsFavorite(AppStorage.isFavorite(animeId));
    setSelectedBatchId('');
    setPendingSingleDownload(null);
    setCommentsState({ open: false, scope: 'anime', episode: null });
    if (scrollAreaRef.current) scrollAreaRef.current.scrollTop = 0;
    if (masterPaneRef.current) masterPaneRef.current.scrollTop = 0;
    if (detailPaneRef.current) detailPaneRef.current.scrollTop = 0;
  }, [animeId]);

  React.useEffect(() => {
    const adapter = getAnimeDetailDownloadAdapter();
    if (adapter?.subscribe) {
      return adapter.subscribe(() => {
        setDownloadTick((t) => t + 1);
      });
    }
    const unsubList = DownloadService.addListListener(() => {
      setDownloadTick((t) => t + 1);
    });
    const unsubProgress = DownloadService.addProgressListener(() => {
      setDownloadTick((t) => t + 1);
    });
    return () => {
      unsubList();
      unsubProgress();
    };
  }, []);

  const servers = React.useMemo(
    () => anime?.serverList || anime?.servers || [],
    [anime?.serverList, anime?.servers]
  );

  const activeServer = React.useMemo(() => {
    if (servers.length === 0) return undefined;
    return (
      servers.find((srv) => srv.id === selectedServerId) ||
      servers.find((srv) => srv.id === '9') ||
      servers[0]
    );
  }, [servers, selectedServerId]);

  const activeEpisodes = React.useMemo(() => {
    if (activeServer?.episodes && activeServer.episodes.length > 0) {
      return activeServer.episodes;
    }
    return anime?.episodes ?? [];
  }, [activeServer?.episodes, anime?.episodes]);

  const progressList = React.useMemo(
    () =>
      activeEpisodes.map((ep) =>
        AppStorage.getWatchProgress(animeId, ep.number)
      ),
    [animeId, activeEpisodes]
  );

  const latestProgress = React.useMemo(
    () => AppStorage.getLatestAnimeProgress(animeId),
    [animeId]
  );

  const playTarget = React.useMemo(
    () => resolveAnimePlayTarget(activeEpisodes, progressList, latestProgress),
    [activeEpisodes, progressList, latestProgress]
  );

  const batches = React.useMemo<EpisodeBatch[]>(() => {
    if (activeEpisodes.length === 0) return [];
    const batchSize = activeEpisodes.length > 500 ? 50 : 25;
    const result: EpisodeBatch[] = [];

    for (let i = 0; i < activeEpisodes.length; i += batchSize) {
      const slice = activeEpisodes.slice(i, i + batchSize);
      const startNum = slice[0]?.number ?? i + 1;
      const endNum = slice[slice.length - 1]?.number ?? i + slice.length;
      result.push({
        id: `batch-${i}-${startNum}-${endNum}`,
        label: `${startNum}-${endNum}`,
        start: startNum,
        end: endNum,
        startIndex: i,
        endIndex: i + slice.length,
      });
    }
    return result;
  }, [activeEpisodes]);

  const activeBatch = React.useMemo(() => {
    if (batches.length === 0) return undefined;
    const manual = batches.find((b) => b.id === selectedBatchId);
    if (manual) return manual;

    if (playTarget) {
      const targetMatch = batches.find(
        (b) =>
          playTarget.episode.number >= b.start &&
          playTarget.episode.number <= b.end
      );
      if (targetMatch) return targetMatch;
    }
    return batches[0];
  }, [batches, selectedBatchId, playTarget]);

  const displayedEpisodes = React.useMemo(() => {
    if (!activeBatch) return activeEpisodes;
    const startIdx = activeBatch.startIndex ?? 0;
    const endIdx = activeBatch.endIndex ?? activeEpisodes.length;
    return activeEpisodes.slice(startIdx, endIdx);
  }, [activeEpisodes, activeBatch]);

  const episodeColumns = layout.isMasterDetail
    ? layout.episodeColumns
    : layout.portraitEpisodeColumns;

  const episodeRows = React.useMemo(() => {
    if (viewMode === 'list') {
      return displayedEpisodes.map((ep) => [ep]);
    }
    const rows: Episode[][] = [];
    for (let i = 0; i < displayedEpisodes.length; i += episodeColumns) {
      rows.push(displayedEpisodes.slice(i, i + episodeColumns));
    }
    return rows;
  }, [displayedEpisodes, episodeColumns, viewMode]);

  const rowVirtualizer = useVirtualizer({
    count: episodeRows.length,
    getScrollElement: () =>
      layout.isMasterDetail ? detailPaneRef.current : scrollAreaRef.current,
    estimateSize: () => (viewMode === 'list' ? 62 : 66),
    overscan: 4,
  });

  React.useEffect(() => {
    rowVirtualizer.measure();
  }, [layout.isMasterDetail, rowVirtualizer]);

  const virtualRows = rowVirtualizer.getVirtualItems();

  // Auto-play target episode resolved from AnimeWorld deep link (/play/<slug>/<token>)
  React.useEffect(() => {
    if (!autoPlayEpisode || !anime) return;

    const deepLinkKey = `${anime.id}:${autoPlayEpisode}`;
    if (handledDeepLinkRef.current === deepLinkKey) return;

    const matched = findEpisodeByDeepLinkToken(activeEpisodes, autoPlayEpisode);
    if (matched) {
      handledDeepLinkRef.current = deepLinkKey;
      const saved = AppStorage.getWatchProgress(anime.id, matched.number);
      onPlayEpisode(anime, matched, saved?.currentTime ?? 0);
      return;
    }

    if (refetchedDeepLinkRef.current !== deepLinkKey) {
      refetchedDeepLinkRef.current = deepLinkKey;
      void refetch();
    }
  }, [anime, activeEpisodes, autoPlayEpisode, onPlayEpisode, refetch]);

  const handleToggleFavorite = () => {
    if (!anime) return;
    const nextState = AppStorage.toggleFavorite(anime);
    setIsFavorite(nextState);
  };

  const handleShare = async () => {
    if (!anime) return;
    const url = buildAnimeShareUrl(anime.id);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2200);
    } catch {
      setShareCopied(false);
    }
  };

  const externalDownloadAdapter = getAnimeDetailDownloadAdapter();
  const downloadAdapter = React.useMemo(
    () =>
      externalDownloadAdapter ?? {
        getEpisodeDownloadState: (id: string, episodeNum: number) => {
          const dl = DownloadService.getDownloadItem(`${id}-ep-${episodeNum}`);
          return {
            status: mapStatusToVisual(dl ? dl.status : 'none'),
            progress: dl?.progress,
          };
        },
        onEpisodeDownloadPress: (targetAnime: AnimeDetail, ep: Episode) => {
          const existing = DownloadService.getDownloadItem(
            `${targetAnime.id}-ep-${ep.number}`
          );
          if (
            existing?.status === 'downloading' ||
            existing?.status === 'queued'
          ) {
            void DownloadService.cancelDownload(existing.id);
          } else if (
            existing?.status === 'paused' ||
            existing?.status === 'error'
          ) {
            void DownloadService.resumeDownload(existing.id);
          } else if (!existing) {
            if (DownloadService.getSettings().confirmSingleEpisodeDownload) {
              setPendingSingleDownload({ anime: targetAnime, episode: ep });
              return;
            }
            void DownloadService.startDownload(
              targetAnime,
              ep,
              selectedServerId
            );
          }
        },
        onOpenSeriesDownload: () => setDownloadOptionsOpen(true),
      },
    [externalDownloadAdapter, selectedServerId]
  );
  const malSlotRenderer = getAnimeDetailMalSlot();

  if (isLoading && !anime) {
    return <AnimeDetailScreenSkeleton />;
  }

  if (isError && !anime) {
    return (
      <section className={styles.screen} aria-label="ERRORE DETTAGLIO ANIME">
        <div className={styles.topBar}>
          <div className={styles.topLeft}>
            <button
              type="button"
              className={styles.actionIconBtn}
              onClick={onBack}
              aria-label="TORNA INDIETRO"
            >
              <ArrowLeft size={16} aria-hidden="true" />
            </button>
            <h1 className={styles.topTitle}>
              {(initialTitle || animeId).toUpperCase()}
            </h1>
          </div>
        </div>
        <div className={styles.singlePane}>
          <div className={styles.sectionCard}>
            <h2 className={styles.sectionHeading}>IMPOSSIBILE CARICARE LA SCHEDA</h2>
            <p className={styles.synopsisText}>
              {error instanceof Error
                ? error.message
                : 'ERRORE DI RETE DURANTE IL CARICAMENTO DEI DETTAGLI ANIME.'}
            </p>
            <div className={styles.topActions}>
              <button
                type="button"
                className={styles.actionPill}
                onClick={() => void refetch()}
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>RIPROVA</span>
              </button>
              <button
                type="button"
                className={styles.actionPill}
                onClick={onBack}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                <span>TORNA INDIETRO</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (!anime) {
    return <AnimeDetailScreenSkeleton />;
  }

  const playLabel = playTarget
    ? playTarget.hasStartedWatching
      ? `RIPRENDI EP. ${playTarget.episode.number}`
      : `RIPRODUCI EP. ${playTarget.episode.number}`
    : 'NESSUN EPISODIO';

  const handlePrimaryPlay = () => {
    if (!playTarget) return;
    onPlayEpisode(anime, playTarget.episode, playTarget.resumePosition);
  };

  const handleRestartPlayback = () => {
    if (activeEpisodes.length === 0) return;
    onPlayEpisode(anime, activeEpisodes[0], 0);
  };

  const renderEpisodesSection = () => (
    <div className={styles.sectionCard}>
      <AnimeControlsBar
        totalEpisodes={activeEpisodes.length}
        hasBatches={batches.length > 1}
        currentBatchLabel={activeBatch?.label || '1-25'}
        viewMode={viewMode}
        onOpenBatches={() => setBatchSheetOpen(true)}
        onChangeViewMode={setViewMode}
        onDownloadSeries={
          downloadAdapter?.onOpenSeriesDownload && activeEpisodes.length > 0
            ? () => downloadAdapter.onOpenSeriesDownload?.(anime)
            : undefined
        }
        onOpenComments={() =>
          setCommentsState({
            open: true,
            scope: 'anime',
            episode: playTarget?.episode ?? activeEpisodes[0] ?? null,
          })
        }
      />

      {displayedEpisodes.length === 0 ? (
        <div className={styles.emptyNotice}>NESSUN EPISODIO DISPONIBILE.</div>
      ) : (
        <div
          style={
            virtualRows.length > 0
              ? {
                  position: 'relative',
                  height: `${rowVirtualizer.getTotalSize()}px`,
                }
              : undefined
          }
        >
          {virtualRows.length > 0
            ? virtualRows.map((vRow) => {
                const rowEpisodes = episodeRows[vRow.index] ?? [];
                return (
                  <div
                    key={vRow.key}
                    data-index={vRow.index}
                    ref={rowVirtualizer.measureElement}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${vRow.start}px)`,
                      paddingBottom: '10px',
                    }}
                  >
                    <div
                      className={
                        viewMode === 'list'
                          ? styles.episodeList
                          : styles.episodeGrid
                      }
                      style={
                        viewMode === 'grid'
                          ? {
                              gridTemplateColumns: `repeat(${episodeColumns}, minmax(0, 1fr))`,
                            }
                          : undefined
                      }
                    >
                      {rowEpisodes.map((ep) => {
                        const prog = AppStorage.getWatchProgress(
                          anime.id,
                          ep.number
                        );
                        const progressPercent =
                          prog && prog.duration > 0
                            ? (prog.currentTime / prog.duration) * 100
                            : 0;
                        const dlInfo = downloadAdapter?.getEpisodeDownloadState(
                          anime.id,
                          ep.number
                        );

                        return (
                          <EpisodeItem
                            key={ep.id || `${ep.number}`}
                            episode={ep}
                            variant={viewMode}
                            isCurrent={
                              playTarget?.episode.number === ep.number
                            }
                            progressPercent={progressPercent}
                            downloadStatus={dlInfo?.status ?? 'idle'}
                            downloadProgress={dlInfo?.progress}
                            onPress={(episode) => {
                              const saved = AppStorage.getWatchProgress(
                                anime.id,
                                episode.number
                              );
                              onPlayEpisode(
                                anime,
                                episode,
                                saved?.currentTime ?? 0
                              );
                            }}
                            onDownloadPress={
                              downloadAdapter
                                ? (episode) =>
                                    downloadAdapter.onEpisodeDownloadPress(
                                      anime,
                                      episode
                                    )
                                : undefined
                            }
                            onCommentsPress={(episode) =>
                              setCommentsState({
                                open: true,
                                scope: 'episode',
                                episode,
                              })
                            }
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })
            : (
                <div
                  className={
                    viewMode === 'list'
                      ? styles.episodeList
                      : styles.episodeGrid
                  }
                  style={
                    viewMode === 'grid'
                      ? {
                          gridTemplateColumns: `repeat(${episodeColumns}, minmax(0, 1fr))`,
                        }
                      : undefined
                  }
                >
                  {displayedEpisodes.map((ep) => {
                    const prog = AppStorage.getWatchProgress(
                      anime.id,
                      ep.number
                    );
                    const progressPercent =
                      prog && prog.duration > 0
                        ? (prog.currentTime / prog.duration) * 100
                        : 0;
                    const dlInfo = downloadAdapter?.getEpisodeDownloadState(
                      anime.id,
                      ep.number
                    );

                    return (
                      <EpisodeItem
                        key={ep.id || `${ep.number}`}
                        episode={ep}
                        variant={viewMode}
                        isCurrent={playTarget?.episode.number === ep.number}
                        progressPercent={progressPercent}
                        downloadStatus={dlInfo?.status ?? 'idle'}
                        downloadProgress={dlInfo?.progress}
                        onPress={(episode) => {
                          const saved = AppStorage.getWatchProgress(
                            anime.id,
                            episode.number
                          );
                          onPlayEpisode(anime, episode, saved?.currentTime ?? 0);
                        }}
                        onDownloadPress={
                          downloadAdapter
                            ? (episode) =>
                                downloadAdapter.onEpisodeDownloadPress(
                                  anime,
                                  episode
                                )
                            : undefined
                        }
                        onCommentsPress={(episode) =>
                          setCommentsState({
                            open: true,
                            scope: 'episode',
                            episode,
                          })
                        }
                      />
                    );
                  })}
                </div>
              )}
        </div>
      )}
    </div>
  );

  return (
    <section
      className={styles.screen}
      aria-label={`DETTAGLIO ANIME ${anime.title.toUpperCase()}`}
      data-testid="anime-detail-screen"
    >
      <div className={styles.topBar}>
        <div className={styles.topLeft}>
          <button
            type="button"
            className={styles.actionIconBtn}
            onClick={onBack}
            aria-label="TORNA INDIETRO"
            data-testid="anime-back-btn"
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
          <h2 className={styles.topTitle}>
            {(anime.title || initialTitle || animeId).toUpperCase()}
          </h2>
          {shareCopied && (
            <span className={styles.statusToast}>
              <Check size={12} style={{ verticalAlign: 'middle' }} aria-hidden="true" /> LINK COPIATO
            </span>
          )}
        </div>
        {onReturnToPlayer && typeof returnToPlayerEpisode === 'number' && (
          <div className={styles.topActions}>
            <button
              type="button"
              className={styles.returnToPlayerBtn}
              style={{
                backgroundColor: theme.colors.primary,
                borderColor: theme.colors.primary,
                color: primaryContrast,
              }}
              onClick={onReturnToPlayer}
              aria-label={`TORNA ALL'EPISODIO ${returnToPlayerEpisode}`}
              data-testid="anime-return-to-player-btn"
            >
              <Play size={13} fill="currentColor" aria-hidden="true" />
              <span>TORNA ALL&apos;EP. {returnToPlayerEpisode}</span>
            </button>
          </div>
        )}
      </div>

      <div
        ref={scrollAreaRef}
        className={`${styles.scrollArea} ${
          layout.isMasterDetail ? styles.scrollAreaSplit : ''
        }`}
      >
        {layout.isMasterDetail ? (
          <div className={styles.masterDetail} data-layout="master-detail">
            <aside
              ref={masterPaneRef}
              className={styles.masterPane}
              style={{ width: `${layout.leftMasterWidth}px` }}
              data-testid="anime-master-pane"
            >
              <AnimeHeaderBackdrop
                anime={anime}
                playLabel={playLabel}
                hasEpisodes={activeEpisodes.length > 0}
                hasStartedWatching={Boolean(playTarget?.hasStartedWatching)}
                isFavorite={isFavorite}
                shareCopied={shareCopied}
                onToggleFavorite={handleToggleFavorite}
                onShare={() => void handleShare()}
                onPlayPrimary={handlePrimaryPlay}
                onRestartPlayback={
                  activeEpisodes.length > 0 ? handleRestartPlayback : undefined
                }
              />
              {malSlotRenderer && malSlotRenderer({ anime })}
              <AnimeInfoTable anime={anime} />
            </aside>

            <div
              ref={detailPaneRef}
              className={styles.detailPane}
              data-testid="anime-detail-pane"
            >
              <AnimeSynopsis synopsis={anime.synopsis || anime.description} />
              {renderEpisodesSection()}
            </div>
          </div>
        ) : (
          <div className={styles.singlePane} data-layout="single-column">
            <AnimeHeaderBackdrop
              anime={anime}
              compactHorizontal
              playLabel={playLabel}
              hasEpisodes={activeEpisodes.length > 0}
              hasStartedWatching={Boolean(playTarget?.hasStartedWatching)}
              isFavorite={isFavorite}
              shareCopied={shareCopied}
              onToggleFavorite={handleToggleFavorite}
              onShare={() => void handleShare()}
              onPlayPrimary={handlePrimaryPlay}
              onRestartPlayback={
                activeEpisodes.length > 0 ? handleRestartPlayback : undefined
              }
            />
            <AnimeSynopsis synopsis={anime.synopsis || anime.description} />
            {malSlotRenderer && malSlotRenderer({ anime })}
            <AnimeInfoTable anime={anime} />
            {renderEpisodesSection()}
          </div>
        )}
      </div>

      <BatchBottomSheet
        isVisible={batchSheetOpen}
        onClose={() => setBatchSheetOpen(false)}
        batches={batches}
        currentBatchId={activeBatch?.id || ''}
        onSelectBatch={(batch) => setSelectedBatchId(batch.id)}
      />

      <DownloadOptionsSheet
        isVisible={downloadOptionsOpen}
        onClose={() => setDownloadOptionsOpen(false)}
        episodes={activeEpisodes}
        batches={batches}
        currentBatchId={activeBatch?.id || ''}
        onDownloadAll={() => {
          void DownloadService.startBatchDownload(
            anime,
            activeEpisodes,
            selectedServerId
          );
        }}
        onDownloadBatches={(selectedBatches) => {
          const selectedEps = activeEpisodes.filter((ep) =>
            selectedBatches.some(
              (b) => ep.number >= b.start && ep.number <= b.end
            )
          );
          void DownloadService.startBatchDownload(
            anime,
            selectedEps,
            selectedServerId
          );
        }}
        onDownloadRange={(startEp, endEp) => {
          const selectedEps = activeEpisodes.filter(
            (ep) => ep.number >= startEp && ep.number <= endEp
          );
          void DownloadService.startBatchDownload(
            anime,
            selectedEps,
            selectedServerId
          );
        }}
      />

      <CommentsDrawer
        isVisible={commentsState.open}
        onClose={() =>
          setCommentsState((prev) => ({ ...prev, open: false }))
        }
        animeId={anime.id}
        animeTitle={anime.title}
        animeCommentInfo={anime.commentInfo}
        initialScope={commentsState.scope}
        episode={commentsState.episode}
        episodes={activeEpisodes}
        onSelectEpisode={(nextEp) =>
          setCommentsState((prev) => ({
            ...prev,
            scope: 'episode',
            episode: nextEp,
          }))
        }
      />

      <ConfirmModal
        visible={pendingSingleDownload !== null}
        title="CONFERMA DOWNLOAD"
        message={
          pendingSingleDownload
            ? `AVVIARE IL DOWNLOAD DI "${pendingSingleDownload.anime.title.toUpperCase()}" — EPISODIO ${pendingSingleDownload.episode.number}?`
            : ''
        }
        variant="primary"
        icon={
          <Download
            size={24}
            style={{ color: theme.colors.primary }}
            aria-hidden="true"
          />
        }
        confirmText="SCARICA"
        cancelText="ANNULLA"
        onConfirm={() => {
          const target = pendingSingleDownload;
          setPendingSingleDownload(null);
          if (target) {
            void DownloadService.startDownload(
              target.anime,
              target.episode,
              selectedServerId
            );
          }
        }}
        onCancel={() => setPendingSingleDownload(null)}
      />
    </section>
  );
};
