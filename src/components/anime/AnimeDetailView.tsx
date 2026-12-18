import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowLeft,
  Check,
  Download,
  Heart,
  RefreshCw,
  Server,
  Share2,
} from 'lucide-react';
import { AnimeCard } from '@/components/AnimeCard';
import {
  BatchBottomSheet,
  type EpisodeBatch,
} from '@/components/BatchBottomSheet';
import { EpisodeItem } from '@/components/EpisodeItem';
import { ServerBottomSheet } from '@/components/ServerBottomSheet';
import { AnimeDetailScreenSkeleton } from '@/components/skeleton';
import { useResponsiveLayout } from '@/hooks';
import { DownloadService, type DownloadStatus } from '@/services/downloads';
import { animeDetailQueryOptions } from '@/services/queries';
import { AppStorage } from '@/services/storage';
import { buildAnimeShareUrl } from '@/services/sync/deep-link';
import { useTheme } from '@/theme';
import type { AnimeDetail, AnimeItem, Episode } from '@/types';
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
  onBack,
  onPlayEpisode,
  onSelectAnime,
  onSelectGenre,
}) => {
  const { theme } = useTheme();
  const queryClient = useQueryClient();
  const layout = useResponsiveLayout();
  const scrollAreaRef = React.useRef<HTMLDivElement>(null);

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
  const [selectedServerId, setSelectedServerId] = React.useState(
    () => AppStorage.getSettings().defaultServer || '9'
  );
  const [viewMode, setViewMode] = React.useState<'grid' | 'list'>('grid');
  const [selectedBatchId, setSelectedBatchId] = React.useState<string>('');
  const [batchSheetOpen, setBatchSheetOpen] = React.useState(false);
  const [serverSheetOpen, setServerSheetOpen] = React.useState(false);
  const [downloadOptionsOpen, setDownloadOptionsOpen] = React.useState(false);
  const [shareCopied, setShareCopied] = React.useState(false);
  const [, setDownloadTick] = React.useState(0);

  const handledDeepLinkRef = React.useRef<string | null>(null);
  const refetchedDeepLinkRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    setIsFavorite(AppStorage.isFavorite(animeId));
    setSelectedBatchId('');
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
    getScrollElement: () => scrollAreaRef.current,
    estimateSize: () => (viewMode === 'list' ? 62 : 66),
    overscan: 4,
  });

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

  const handleSelectServer = (serverId: string) => {
    setSelectedServerId(serverId);
    AppStorage.saveSettings({ defaultServer: serverId });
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
          if (existing?.status === 'paused' || existing?.status === 'error') {
            void DownloadService.resumeDownload(existing.id);
          } else if (!existing) {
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
                      />
                    );
                  })}
                </div>
              )}
        </div>
      )}
    </div>
  );

  const renderGenresSection = () =>
    anime.genres && anime.genres.length > 0 ? (
      <div className={styles.sectionCard}>
        <h2 className={styles.sectionHeading}>GENERI</h2>
        <div className={styles.genreList}>
          {anime.genres.map((genre) => (
            <button
              key={genre}
              type="button"
              className={styles.genreChip}
              onClick={() => onSelectGenre?.(genre)}
            >
              {genre.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
    ) : null;

  const renderRelatedGroup = (title: string, items?: AnimeItem[]) => {
    if (!items || items.length === 0) return null;
    return (
      <div className={styles.sectionCard}>
        <h2 className={styles.sectionHeading}>{title}</h2>
        <div className={styles.relatedStrip}>
          {items.map((item) => (
            <div key={item.id} className={styles.relatedCardWrap}>
              <AnimeCard
                anime={item}
                width={150}
                height={218}
                onPress={() => onSelectAnime(item)}
              />
            </div>
          ))}
        </div>
      </div>
    );
  };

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

        <div className={styles.topActions}>
          {malSlotRenderer && malSlotRenderer({ anime })}

          {servers.length > 0 && (
            <button
              type="button"
              className={styles.actionPill}
              onClick={() => setServerSheetOpen(true)}
              data-testid="anime-server-btn"
            >
              <Server size={14} aria-hidden="true" />
              <span>{activeServer?.name?.toUpperCase() || 'SERVER 9'}</span>
            </button>
          )}

          {downloadAdapter?.onOpenSeriesDownload && activeEpisodes.length > 0 && (
            <button
              type="button"
              className={styles.actionPill}
              onClick={() => downloadAdapter.onOpenSeriesDownload?.(anime)}
              data-testid="anime-series-download-btn"
            >
              <Download size={14} aria-hidden="true" />
              <span>SCARICA</span>
            </button>
          )}

          <button
            type="button"
            className={styles.actionPill}
            style={
              isFavorite
                ? {
                    borderColor: theme.colors.primary,
                    color: theme.colors.primary,
                  }
                : undefined
            }
            onClick={handleToggleFavorite}
            aria-pressed={isFavorite}
            data-testid="anime-favorite-btn"
          >
            <Heart
              size={14}
              fill={isFavorite ? theme.colors.primary : 'none'}
              aria-hidden="true"
            />
            <span>{isFavorite ? 'NEI PREFERITI' : 'PREFERITI'}</span>
          </button>

          <button
            type="button"
            className={styles.actionPill}
            onClick={() => void handleShare()}
            data-testid="anime-share-btn"
          >
            <Share2 size={14} aria-hidden="true" />
            <span>CONDIVIDI</span>
          </button>
        </div>
      </div>

      <div ref={scrollAreaRef} className={styles.scrollArea}>
        {layout.isMasterDetail ? (
          <div className={styles.masterDetail} data-layout="master-detail">
            <aside
              className={styles.masterPane}
              style={{ width: `${layout.leftMasterWidth}px` }}
            >
              <AnimeHeaderBackdrop
                anime={anime}
                playLabel={playLabel}
                hasEpisodes={activeEpisodes.length > 0}
                hasStartedWatching={Boolean(playTarget?.hasStartedWatching)}
                onPlayPrimary={handlePrimaryPlay}
                onRestartPlayback={
                  activeEpisodes.length > 0 ? handleRestartPlayback : undefined
                }
              />
              <AnimeInfoTable anime={anime} />
            </aside>

            <div className={styles.detailPane}>
              <AnimeSynopsis synopsis={anime.synopsis || anime.description} />
              {renderGenresSection()}
              {renderEpisodesSection()}
              {renderRelatedGroup('CORRELATI', anime.related)}
              {renderRelatedGroup('ANIME SIMILI', anime.similar)}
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
              onPlayPrimary={handlePrimaryPlay}
              onRestartPlayback={
                activeEpisodes.length > 0 ? handleRestartPlayback : undefined
              }
            />
            <AnimeSynopsis synopsis={anime.synopsis || anime.description} />
            <AnimeInfoTable anime={anime} />
            {renderGenresSection()}
            {renderEpisodesSection()}
            {renderRelatedGroup('CORRELATI', anime.related)}
            {renderRelatedGroup('ANIME SIMILI', anime.similar)}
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

      <ServerBottomSheet
        isVisible={serverSheetOpen}
        onClose={() => setServerSheetOpen(false)}
        servers={servers.map((srv) => ({ id: srv.id, name: srv.name }))}
        currentServerId={activeServer?.id || selectedServerId}
        onSelectServer={handleSelectServer}
        showServerSelection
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
    </section>
  );
};
