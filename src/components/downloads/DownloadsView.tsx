import React from 'react';
import { ArrowLeft, DownloadCloud, Trash2 } from 'lucide-react';
import { ConfirmModal } from '@/components/ConfirmModal';
import { useRouter } from '@/router';
import {
  DownloadService,
  type DownloadItem,
  type DownloadedAnimeGroup,
  type StorageUsageInfo,
} from '@/services/downloads';
import { AppStorage } from '@/services/storage';
import { useTheme } from '@/theme';
import {
  ActiveDownloadGroupCard,
  type ActiveAnimeDownloadGroup,
} from './ActiveDownloadGroupCard';
import { DownloadedAnimeCard } from './DownloadedAnimeCard';
import { DownloadedEpisodesSheet } from './DownloadedEpisodesSheet';
import { StorageUsageBar } from './StorageUsageBar';
import styles from './downloads.module.css';

export interface DownloadsViewProps {
  onBack?: () => void;
}

function getStatusPriority(status: DownloadItem['status']): number {
  switch (status) {
    case 'downloading':
      return 0;
    case 'queued':
      return 1;
    case 'paused':
      return 2;
    case 'error':
      return 3;
    default:
      return 4;
  }
}

export const DownloadsView: React.FC<DownloadsViewProps> = ({ onBack }) => {
  const { theme } = useTheme();
  const { navigate, goBack } = useRouter();

  const [allDownloads, setAllDownloads] = React.useState<DownloadItem[]>(() =>
    DownloadService.getAllDownloads()
  );
  const [animeGroups, setAnimeGroups] = React.useState<DownloadedAnimeGroup[]>(
    () => DownloadService.getDownloadedAnimeList()
  );
  const [storageInfo, setStorageInfo] = React.useState<StorageUsageInfo>({
    appDownloadsBytes: 0,
    appDownloadsFormatted: '0 B',
  });

  const [selectedGroup, setSelectedGroup] =
    React.useState<DownloadedAnimeGroup | null>(null);
  const [sheetVisible, setSheetVisible] = React.useState(false);
  const [expandedSeries, setExpandedSeries] = React.useState<
    Record<string, boolean>
  >({});

  const [confirmState, setConfirmState] = React.useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmText: string;
    onConfirm: () => void;
  }>({
    visible: false,
    title: '',
    message: '',
    confirmText: 'CONFERMA',
    onConfirm: () => {},
  });

  const refreshStorage = React.useCallback(() => {
    DownloadService.getStorageUsage().then(setStorageInfo).catch(() => {});
  }, []);

  React.useEffect(() => {
    refreshStorage();

    const unsubList = DownloadService.addListListener((items) => {
      setAllDownloads(items);
      const groups = DownloadService.getDownloadedAnimeList();
      setAnimeGroups(groups);
      refreshStorage();

      setSelectedGroup((prev) => {
        if (!prev) return null;
        return groups.find((g) => g.animeId === prev.animeId) || null;
      });
    });

    const unsubProgress = DownloadService.addProgressListener((updated) => {
      setAllDownloads((prev) =>
        prev.map((item) => (item.id === updated.id ? { ...updated } : item))
      );
    });

    return () => {
      unsubList();
      unsubProgress();
    };
  }, [refreshStorage]);

  const hasUnknownQueuedSizes = React.useMemo(
    () =>
      allDownloads.some(
        (item) =>
          (item.status === 'queued' || item.status === 'paused') &&
          item.totalBytes <= 0 &&
          (item.sizeProbeStatus ?? 'idle') === 'idle'
      ),
    [allDownloads]
  );

  React.useEffect(() => {
    if (!hasUnknownQueuedSizes) return;
    const controller = new AbortController();
    void DownloadService.probeQueuedSizes({
      maxItems: 10,
      signal: controller.signal,
    });
    return () => {
      controller.abort();
    };
  }, [hasUnknownQueuedSizes]);

  const activeGroups = React.useMemo<ActiveAnimeDownloadGroup[]>(() => {
    const active = allDownloads.filter((item) => item.status !== 'completed');
    const grouped = new Map<string, ActiveAnimeDownloadGroup>();

    for (const item of active) {
      let existing = grouped.get(item.animeId);
      if (!existing) {
        existing = {
          animeId: item.animeId,
          animeTitle: item.animeTitle,
          animeThumbnail: item.animeThumbnail,
          items: [],
          hasDownloading: false,
          primaryStatusPriority: 4,
          earliestCreatedAt: item.createdAt,
        };
        grouped.set(item.animeId, existing);
      }

      existing.items.push(item);
      if (item.status === 'downloading') existing.hasDownloading = true;
      existing.primaryStatusPriority = Math.min(
        existing.primaryStatusPriority,
        getStatusPriority(item.status)
      );
      existing.earliestCreatedAt = Math.min(
        existing.earliestCreatedAt,
        item.createdAt
      );
    }

    const result = Array.from(grouped.values());
    for (const g of result) {
      g.items.sort((a, b) => {
        const pDiff = getStatusPriority(a.status) - getStatusPriority(b.status);
        if (pDiff !== 0) return pDiff;
        return a.episodeNumber - b.episodeNumber;
      });
    }

    return result.sort((a, b) => {
      if (a.primaryStatusPriority !== b.primaryStatusPriority) {
        return a.primaryStatusPriority - b.primaryStatusPriority;
      }
      return a.earliestCreatedAt - b.earliestCreatedAt;
    });
  }, [allDownloads]);

  const handlePlayOfflineItem = (item: DownloadItem) => {
    setSheetVisible(false);
    navigate({
      name: 'player',
      animeId: item.animeId,
      episodeId: `${item.animeId}-ep-${item.episodeNumber}`,
      episodeNumber: item.episodeNumber,
      animeTitle: item.animeTitle,
      localUri: item.fileUri,
    });
  };

  const handlePlayNextFromGroup = (group: DownloadedAnimeGroup) => {
    const latest = AppStorage.getLatestAnimeProgress(group.animeId);
    let target = group.episodes[0];
    if (latest) {
      const nextEp = latest.isCompleted
        ? group.episodes.find((e) => e.episodeNumber > latest.episodeNumber)
        : group.episodes.find((e) => e.episodeNumber === latest.episodeNumber);
      if (nextEp) target = nextEp;
    }
    if (target) handlePlayOfflineItem(target);
  };

  const handleDeleteGroup = (group: DownloadedAnimeGroup) => {
    setConfirmState({
      visible: true,
      title: 'ELIMINA SERIE OFFLINE',
      message: `VUOI ELIMINARE TUTTI GLI EPISODI SCARICATI DI ${group.animeTitle.toUpperCase()}?`,
      confirmText: 'ELIMINA TUTTO',
      onConfirm: () => {
        setConfirmState((s) => ({ ...s, visible: false }));
        void DownloadService.deleteAnimeDownloads(group.animeId);
      },
    });
  };

  const handleCancelGroup = (group: ActiveAnimeDownloadGroup) => {
    setConfirmState({
      visible: true,
      title: 'ANNULLA DOWNLOAD SERIE',
      message: `VUOI ANNULLARE I ${group.items.length} DOWNLOAD ATTIVI/IN CODA DI ${group.animeTitle.toUpperCase()}?`,
      confirmText: 'ANNULLA DOWNLOAD',
      onConfirm: () => {
        setConfirmState((s) => ({ ...s, visible: false }));
        void DownloadService.cancelAnimeDownloads(group.animeId);
      },
    });
  };

  const handleClearAll = () => {
    setConfirmState({
      visible: true,
      title: 'SVUOTA TUTTI I DOWNLOAD',
      message:
        'QUESTA OPERAZIONE INTERROMPE LA CODA E CANCELLA TUTTI I FILE OFFLINE DAL DISCO. CONTINUARE?',
      confirmText: 'SVUOTA TUTTO',
      onConfirm: () => {
        setConfirmState((s) => ({ ...s, visible: false }));
        void DownloadService.clearAllDownloads();
      },
    });
  };

  const hasAnything = animeGroups.length > 0 || activeGroups.length > 0;

  return (
    <div className={styles.screen} data-testid="downloads-screen">
      <div className={styles.headerRow}>
        <div className={styles.headerLeft}>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={onBack ?? goBack}
            aria-label="TORNA INDIETRO"
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
          <h1 className={styles.screenTitle}>SCARICATI</h1>
        </div>

        {hasAnything && (
          <button
            type="button"
            className={styles.clearAllBtn}
            onClick={handleClearAll}
            data-testid="downloads-clear-all-btn"
          >
            <Trash2 size={14} aria-hidden="true" />
            <span>SVUOTA TUTTO</span>
          </button>
        )}
      </div>

      <StorageUsageBar storage={storageInfo} />

      {!hasAnything ? (
        <div className={styles.emptyState}>
          <DownloadCloud
            size={36}
            style={{ color: theme.colors.primary }}
            aria-hidden="true"
          />
          <h2 className={styles.emptyTitle}>NESSUN EPISODIO SCARICATO</h2>
          <p className={styles.emptyDesc}>
            APRI UNA SCHEDA ANIME E CLICCA SUL PULSANTE SCARICA O SULL&apos;ICONA DI
            UN EPISODIO PER SALVARLO OFFLINE SUL DISCO.
          </p>
        </div>
      ) : (
        <>
          {animeGroups.length > 0 && (
            <section className={styles.section} aria-label="EPISODI SALVATI">
              <h2 className={styles.sectionHeading}>
                EPISODI SALVATI ({animeGroups.length})
              </h2>
              <div className={styles.savedGrid}>
                {animeGroups.map((group) => (
                  <DownloadedAnimeCard
                    key={group.animeId}
                    group={group}
                    onPress={(g) => {
                      setSelectedGroup(g);
                      setSheetVisible(true);
                    }}
                    onPlayNext={handlePlayNextFromGroup}
                    onDeleteGroup={handleDeleteGroup}
                  />
                ))}
              </div>
            </section>
          )}

          {activeGroups.length > 0 && (
            <section className={styles.section} aria-label="IN CORSO E IN CODA">
              <h2 className={styles.sectionHeading}>
                IN CORSO &amp; IN CODA ({activeGroups.length})
              </h2>
              <div className={styles.activeGroupsList}>
                {activeGroups.map((group) => (
                  <ActiveDownloadGroupCard
                    key={group.animeId}
                    group={group}
                    hasMultipleSeries={activeGroups.length > 1}
                    isSeriesExpanded={
                      expandedSeries[group.animeId] ?? group.hasDownloading
                    }
                    onToggleSeriesExpand={(animeId) =>
                      setExpandedSeries((prev) => ({
                        ...prev,
                        [animeId]: !(prev[animeId] ?? group.hasDownloading),
                      }))
                    }
                    onPause={(id) => void DownloadService.pauseDownload(id)}
                    onResume={(id) => void DownloadService.resumeDownload(id)}
                    onCancel={(id) => void DownloadService.cancelDownload(id)}
                    onCancelGroup={handleCancelGroup}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <DownloadedEpisodesSheet
        visible={sheetVisible}
        group={selectedGroup}
        onClose={() => {
          setSheetVisible(false);
          setSelectedGroup(null);
        }}
        onPlayEpisode={handlePlayOfflineItem}
        onDeleteEpisode={(ep) => {
          setConfirmState({
            visible: true,
            title: 'ELIMINA EPISODIO OFFLINE',
            message: `VUOI ELIMINARE L'EPISODIO ${ep.episodeNumber} DAL DISCO?`,
            confirmText: 'ELIMINA',
            onConfirm: () => {
              setConfirmState((s) => ({ ...s, visible: false }));
              void DownloadService.deleteDownload(ep.id);
            },
          });
        }}
      />

      <ConfirmModal
        visible={confirmState.visible}
        title={confirmState.title}
        message={confirmState.message}
        variant="danger"
        confirmText={confirmState.confirmText}
        cancelText="ANNULLA"
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState((s) => ({ ...s, visible: false }))}
      />
    </div>
  );
};
