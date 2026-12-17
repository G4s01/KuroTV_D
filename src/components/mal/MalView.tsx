import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpDown,
  CheckCircle2,
  CloudOff,
  CloudUpload,
  FolderOpen,
  Info,
  RefreshCw,
  Search,
  Settings,
  XCircle,
} from 'lucide-react';
import malSvg from '@/assets/icons/myanimelist.svg';
import { Skeleton } from '@/components/skeleton';
import { useRouter } from '@/router';
import {
  MalAuthService,
  MalClient,
  MalSyncService,
  addMalDataListener,
  computeLocalAppToMalDiffSnapshot,
  getMalIdMapStore,
  getMalListCache,
  resolveMalToAnimeWorld,
  type MalAnimeListEntry,
  type MalDiffResult,
  type MalListCache,
  type MalListStatusValue,
  type MalPickerCandidate,
  type MalSortOption,
  type MalSyncApplyResult,
  type MalSyncProposal,
} from '@/services/mal';
import { getContrastTextColor, useTheme } from '@/theme';
import { MalAnimeCard } from './MalAnimeCard';
import { MalConnectCard } from './MalConnectCard';
import { MalEntrySheet } from './MalEntrySheet';
import { MalMatchPickerModal } from './MalMatchPickerModal';
import { MalSettingsModal } from './MalSettingsModal';
import { MalSyncDiffModal } from './MalSyncDiffModal';
import styles from './mal.module.css';

const getMalQueryKey = (scopeId: string) => ['mal', 'lists', scopeId] as const;

const SORT_LABELS: Record<MalSortOption, string> = {
  recent: 'RECENTI',
  title: 'A-Z',
  score: 'VOTO',
};

const SORT_CYCLE: MalSortOption[] = ['recent', 'title', 'score'];

const ESTIMATED_ROW_HEIGHT = 122;

function MalListSkeleton() {
  return (
    <div className={styles.skeletonList}>
      {Array.from({ length: 6 }, (_, idx) => (
        <div key={`mal-skel-${idx}`} className={styles.skeletonCard}>
          <Skeleton width={60} height={86} borderRadius={8} />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Skeleton width="72%" height={14} borderRadius={4} />
            <Skeleton width="42%" height={18} borderRadius={6} />
            <Skeleton width="55%" height={18} borderRadius={6} />
          </div>
        </div>
      ))}
    </div>
  );
}

export interface MalViewProps {
  onBack?: () => void;
}

export const MalView: React.FC<MalViewProps> = ({ onBack }) => {
  const { navigate, goBack } = useRouter();
  const queryClient = useQueryClient();
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  const [authStatus, setAuthStatus] = React.useState(() => MalAuthService.getStatus());
  const malQueryKey = React.useMemo(
    () => getMalQueryKey(authStatus.profileScopeId),
    [authStatus.profileScopeId]
  );
  const [activeTab, setActiveTab] = React.useState<MalListStatusValue>('watching');
  const [sortBy, setSortBy] = React.useState<MalSortOption>('recent');

  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const lastNativeSearchRef = React.useRef('');
  const searchDebounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [filterQuery, setFilterQuery] = React.useState('');
  const [hasSearchText, setHasSearchText] = React.useState(false);
  const [searchInputKey, setSearchInputKey] = React.useState(0);

  const [dataRevision, setDataRevision] = React.useState(0);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [resolvingMalId, setResolvingMalId] = React.useState<number | null>(null);
  const [bannerMessage, setBannerMessage] = React.useState<{
    text: string;
    type: 'info' | 'error' | 'success';
  } | null>(null);

  const [isSettingsVisible, setIsSettingsVisible] = React.useState(false);
  const [isDiffModalVisible, setIsDiffModalVisible] = React.useState(false);
  const [isLoadingDiff, setIsLoadingDiff] = React.useState(false);
  const [mappingProgress, setMappingProgress] = React.useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [diffResult, setDiffResult] = React.useState<MalDiffResult | null>(null);

  const [pickerState, setPickerState] = React.useState<{
    visible: boolean;
    entry: MalAnimeListEntry | null;
    reason: 'multiple_variants' | 'no_exact_match' | 'manual_remap';
    candidates: MalPickerCandidate[];
  }>({
    visible: false,
    entry: null,
    reason: 'multiple_variants',
    candidates: [],
  });

  const [editingEntry, setEditingEntry] = React.useState<MalAnimeListEntry | null>(null);

  const scrollContainerRef = React.useRef<HTMLDivElement>(null);
  const isMountedRef = React.useRef(true);

  const syncCacheIntoQuery = React.useCallback(() => {
    const latestCache = getMalListCache();
    if (!latestCache) return;
    const existing = queryClient.getQueryData<MalListCache>(malQueryKey);
    if (!existing || latestCache.updatedAt > (existing.updatedAt || 0)) {
      queryClient.setQueryData(malQueryKey, latestCache);
    }
  }, [malQueryKey, queryClient]);

  React.useEffect(() => {
    isMountedRef.current = true;
    const unsubAuth = MalAuthService.addAuthListener(setAuthStatus);
    const unsubData = addMalDataListener(() => {
      syncCacheIntoQuery();
      setDataRevision((r) => r + 1);
    });
    if (MalAuthService.isConnected()) {
      void MalSyncService.flushPendingUpdates().catch(() => {});
    }
    return () => {
      isMountedRef.current = false;
      unsubAuth();
      unsubData();
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, [syncCacheIntoQuery]);

  const listsQuery = useQuery<MalListCache>({
    queryKey: malQueryKey,
    enabled: authStatus.isConnected,
    queryFn: async () => {
      await MalSyncService.flushPendingUpdates().catch(() => {});
      return await MalClient.fetchAllTrackedLists();
    },
    initialData: () => getMalListCache() ?? undefined,
    initialDataUpdatedAt: () => getMalListCache()?.updatedAt || 0,
    staleTime: 2 * 60 * 1000,
    retry: 1,
  });

  const handleClearSearch = () => {
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
    lastNativeSearchRef.current = '';
    setHasSearchText(false);
    setFilterQuery('');
    setSearchInputKey((k) => k + 1);
  };

  const handleSearchChange = (text: string) => {
    lastNativeSearchRef.current = text;
    setHasSearchText(text.length > 0);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      setFilterQuery(lastNativeSearchRef.current);
    }, 180);
  };

  const handleCycleSort = () => {
    setSortBy((prev) => {
      const idx = SORT_CYCLE.indexOf(prev);
      return SORT_CYCLE[(idx + 1) % SORT_CYCLE.length];
    });
  };

  const handleRefresh = async () => {
    if (!authStatus.isConnected || isRefreshing) return;
    setIsRefreshing(true);
    setBannerMessage(null);
    try {
      await MalSyncService.flushPendingUpdates().catch(() => {});
      const fresh = await MalClient.fetchAllTrackedLists();
      queryClient.setQueryData(malQueryKey, fresh);
      setDataRevision((r) => r + 1);
    } catch (err: unknown) {
      setBannerMessage({
        type: 'error',
        text: (err instanceof Error ? err.message : 'IMPOSSIBILE AGGIORNARE LE LISTE MAL.').toUpperCase(),
      });
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleOpenSyncDiff = async () => {
    if (!authStatus.isConnected) return;
    setIsDiffModalVisible(true);
    setIsLoadingDiff(true);
    setMappingProgress(null);
    try {
      let currentLists = listsQuery.data || getMalListCache();
      if (!currentLists) {
        currentLists = await MalClient.fetchAllTrackedLists();
        queryClient.setQueryData(malQueryKey, currentLists);
      }
      const res = await MalSyncService.computeAppToMalDiff({
        resolveMissingMappings: true,
        malLists: currentLists,
        onMappingProgress: (completed, total) => {
          setMappingProgress({ completed, total });
        },
      });
      setDiffResult(res);
    } catch (err: unknown) {
      setBannerMessage({
        type: 'error',
        text: (err instanceof Error ? err.message : 'ERRORE CALCOLO SINCRONIZZAZIONE.').toUpperCase(),
      });
      setIsDiffModalVisible(false);
    } finally {
      setIsLoadingDiff(false);
      setMappingProgress(null);
    }
  };

  const handleProposalsApplied = (result: MalSyncApplyResult) => {
    const updatedCache = getMalListCache();
    if (updatedCache) {
      queryClient.setQueryData(malQueryKey, updatedCache);
    } else {
      void queryClient.invalidateQueries({ queryKey: malQueryKey });
    }
    setDataRevision((r) => r + 1);
    setBannerMessage({
      type: result.failed > 0 ? 'info' : 'success',
      text:
        result.failed > 0
          ? `SINCRONIZZATI ${result.succeeded}/${result.total} TITOLI SU MYANIMELIST.`
          : `SINCRONIZZAZIONE COMPLETATA (${result.succeeded} AGGIORNATI SU MAL).`,
    });
  };

  const handleCardPress = async (entry: MalAnimeListEntry) => {
    if (resolvingMalId !== null) return;
    setResolvingMalId(entry.malId);
    setBannerMessage(null);
    try {
      const res = await resolveMalToAnimeWorld(entry);
      if (!isMountedRef.current) return;
      if (res.status === 'resolved') {
        navigate({ name: 'anime', animeId: res.animeId, title: entry.title });
      } else {
        setPickerState({
          visible: true,
          entry,
          reason: res.reason,
          candidates: res.candidates,
        });
      }
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      setBannerMessage({
        type: 'error',
        text: (err instanceof Error ? err.message : 'IMPOSSIBILE CERCARE LA SERIE SU ANIMEWORLD.').toUpperCase(),
      });
    } finally {
      if (isMountedRef.current) setResolvingMalId(null);
    }
  };

  const handleCardRemap = async (entry: MalAnimeListEntry) => {
    if (resolvingMalId !== null) return;
    setResolvingMalId(entry.malId);
    try {
      const res = await resolveMalToAnimeWorld(entry, { forcePicker: true });
      if (!isMountedRef.current) return;
      setPickerState({
        visible: true,
        entry,
        reason: 'manual_remap',
        candidates: res.status === 'needs_picker' ? res.candidates : [],
      });
    } catch {
      if (!isMountedRef.current) return;
      setPickerState({
        visible: true,
        entry,
        reason: 'manual_remap',
        candidates: [],
      });
    } finally {
      if (isMountedRef.current) setResolvingMalId(null);
    }
  };

  const listCache = React.useMemo(
    () =>
      listsQuery.data || {
        watching: [],
        plan_to_watch: [],
        completed: [],
        updatedAt: 0,
      },
    [listsQuery.data]
  );

  const localDiffSnapshot = React.useMemo(() => {
    if (!authStatus.isConnected) {
      return { proposals: [], unmapped: [], alreadySyncedCount: 0 };
    }
    return computeLocalAppToMalDiffSnapshot(listCache);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authStatus.isConnected, listCache, dataRevision]);

  const proposalByMalId = React.useMemo(() => {
    const map = new Map<number, MalSyncProposal>();
    for (const p of localDiffSnapshot.proposals) {
      map.set(p.malId, p);
    }
    return map;
  }, [localDiffSnapshot.proposals]);

  const idMapStore = React.useMemo(() => {
    return getMalIdMapStore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataRevision]);

  const activeEntries = React.useMemo(() => {
    const rawList =
      activeTab === 'watching'
        ? listCache.watching
        : activeTab === 'plan_to_watch'
        ? listCache.plan_to_watch
        : listCache.completed;

    const queryLower = filterQuery.trim().toLowerCase();
    const filtered = queryLower
      ? rawList.filter((item) => {
          if (item.title.toLowerCase().includes(queryLower)) return true;
          if (item.alternativeTitles?.en?.toLowerCase().includes(queryLower)) return true;
          if (item.alternativeTitles?.ja?.toLowerCase().includes(queryLower)) return true;
          if (
            Array.isArray(item.alternativeTitles?.synonyms) &&
            item.alternativeTitles.synonyms.some((s) => s.toLowerCase().includes(queryLower))
          ) {
            return true;
          }
          return false;
        })
      : rawList;

    if (sortBy === 'title') {
      return [...filtered].sort((a, b) => a.title.localeCompare(b.title));
    }
    if (sortBy === 'score') {
      return [...filtered].sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (b.mean || 0) - (a.mean || 0);
      });
    }
    return [...filtered].sort((a, b) => {
      const taRaw = a.updatedAt ? Date.parse(a.updatedAt) : 0;
      const tbRaw = b.updatedAt ? Date.parse(b.updatedAt) : 0;
      const ta = Number.isFinite(taRaw) ? taRaw : 0;
      const tb = Number.isFinite(tbRaw) ? tbRaw : 0;
      return tb - ta;
    });
  }, [activeTab, listCache, filterQuery, sortBy]);

  const rowVirtualizer = useVirtualizer({
    count: activeEntries.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => ESTIMATED_ROW_HEIGHT,
    overscan: 6,
    initialRect: { width: 920, height: 640 },
  });

  const syncProposalsCount = localDiffSnapshot.proposals.length;
  const isInitialLoading = Boolean(
    authStatus.isConnected && listsQuery.isLoading && !listsQuery.data
  );

  return (
    <div className={styles.root} data-testid="mal-view">
      <header className={styles.header}>
        <div className={styles.headerLeft}>
          <button
            type="button"
            className={styles.iconCircleBtn}
            onClick={() => (onBack ? onBack() : goBack())}
            aria-label="TORNA INDIETRO"
          >
            <ArrowLeft size={17} />
          </button>

          <div className={styles.headerTitleBlock}>
            <div className={styles.headerTitleRow}>
              <img src={malSvg} alt="" className={styles.headerLogo} aria-hidden="true" />
              <h1 className={styles.headerTitle}>MYANIMELIST</h1>
            </div>
            {authStatus.isConnected && authStatus.username && (
              <span className={styles.headerUsername}>
                @{authStatus.username}
                {authStatus.isKuroSyncLinked
                  ? ` • ${(authStatus.kuroSyncProfileName || 'KUROSYNC').toUpperCase()}`
                  : ''}
              </span>
            )}
          </div>
        </div>

        <div className={styles.headerActions}>
          {authStatus.isConnected && (
            <>
              <button
                type="button"
                className={styles.iconCircleBtn}
                onClick={() => void handleRefresh()}
                aria-label="AGGIORNA LISTE MYANIMELIST"
                title="AGGIORNA LISTE MAL"
                disabled={isRefreshing}
              >
                <RefreshCw size={16} className={isRefreshing ? styles.spin : undefined} />
              </button>

              <button
                type="button"
                className={styles.syncHeaderBtn}
                style={{
                  backgroundColor:
                    syncProposalsCount > 0 ? theme.colors.primary : undefined,
                  borderColor:
                    syncProposalsCount > 0 ? theme.colors.primary : undefined,
                  color: syncProposalsCount > 0 ? primaryContrast : undefined,
                }}
                onClick={() => void handleOpenSyncDiff()}
                aria-label={`SINCRONIZZA APP SU MYANIMELIST (${syncProposalsCount} PROPOSTE)`}
                data-testid="mal-sync-open-btn"
              >
                <CloudUpload size={16} />
                <span>SINCRONIZZA</span>
                {syncProposalsCount > 0 && (
                  <span
                    className={styles.syncBadge}
                    style={{
                      backgroundColor: primaryContrast,
                      color: theme.colors.primary,
                    }}
                  >
                    {syncProposalsCount}
                  </span>
                )}
              </button>
            </>
          )}

          <button
            type="button"
            className={styles.iconCircleBtn}
            onClick={() => setIsSettingsVisible(true)}
            aria-label="IMPOSTAZIONI MYANIMELIST"
            data-testid="mal-settings-open-btn"
          >
            <Settings size={17} />
          </button>
        </div>
      </header>

      {!authStatus.isConnected ? (
        <div className={styles.connectScroll}>
          <MalConnectCard
            onConnected={() => {
              const next = MalAuthService.getStatus();
              setAuthStatus(next);
              void queryClient.invalidateQueries({
                queryKey: getMalQueryKey(next.profileScopeId),
              });
            }}
          />
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1, minHeight: 0 }}>
          <div className={styles.controlsSection}>
            <div className={styles.tabsRow} role="tablist" aria-label="LISTE MYANIMELIST">
              {(
                [
                  { id: 'watching', label: `IN CORSO (${listCache.watching.length})` },
                  {
                    id: 'plan_to_watch',
                    label: `DA GUARDARE (${listCache.plan_to_watch.length})`,
                  },
                  { id: 'completed', label: `COMPLETATI (${listCache.completed.length})` },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={styles.tabBtn}
                    style={{
                      backgroundColor: active ? theme.colors.primary : undefined,
                      borderColor: active ? theme.colors.primary : undefined,
                      color: active ? primaryContrast : undefined,
                    }}
                    onClick={() => setActiveTab(tab.id)}
                    data-testid={`mal-tab-${tab.id}`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className={styles.searchAndSortRow}>
              <div className={styles.searchBox}>
                <Search size={15} color={theme.colors.textMuted} aria-hidden="true" />
                <input
                  key={searchInputKey}
                  ref={searchInputRef}
                  type="text"
                  className={styles.searchInput}
                  placeholder="FILTRA TITOLI IN LISTA..."
                  defaultValue={lastNativeSearchRef.current}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  data-testid="mal-filter-input"
                />
                {hasSearchText && (
                  <button
                    type="button"
                    className={styles.clearInputBtn}
                    onClick={handleClearSearch}
                    aria-label="CANCELLA FILTRO RICERCA"
                  >
                    <XCircle size={15} />
                  </button>
                )}
              </div>

              <button
                type="button"
                className={styles.sortChip}
                onClick={handleCycleSort}
                aria-label={`ORDINAMENTO: ${SORT_LABELS[sortBy]}`}
                data-testid="mal-sort-btn"
              >
                <ArrowUpDown size={15} color={theme.colors.primary} />
                <span>{SORT_LABELS[sortBy]}</span>
              </button>
            </div>
          </div>

          {bannerMessage ? (
            <button
              type="button"
              className={`${styles.inlineBanner} ${styles.inlineBannerBtn}`}
              style={{
                borderColor:
                  bannerMessage.type === 'error'
                    ? '#EF4444'
                    : bannerMessage.type === 'success'
                    ? '#10B981'
                    : theme.colors.primary,
                color:
                  bannerMessage.type === 'error'
                    ? '#EF4444'
                    : bannerMessage.type === 'success'
                    ? '#10B981'
                    : theme.colors.primary,
                backgroundColor:
                  bannerMessage.type === 'error'
                    ? 'rgba(239, 68, 68, 0.1)'
                    : bannerMessage.type === 'success'
                    ? 'rgba(16, 185, 129, 0.1)'
                    : 'var(--kuro-surface)',
              }}
              onClick={() => setBannerMessage(null)}
            >
              {bannerMessage.type === 'error' ? (
                <AlertCircle size={16} />
              ) : bannerMessage.type === 'success' ? (
                <CheckCircle2 size={16} />
              ) : (
                <Info size={16} />
              )}
              <span>{bannerMessage.text}</span>
            </button>
          ) : listsQuery.isError && listsQuery.data ? (
            <button
              type="button"
              className={`${styles.inlineBanner} ${styles.inlineBannerBtn}`}
              style={{
                borderColor: '#F59E0B',
                color: '#F59E0B',
                backgroundColor: 'rgba(245, 158, 11, 0.1)',
              }}
              onClick={() => void handleRefresh()}
            >
              <CloudOff size={16} />
              <span>MODALITÀ OFFLINE: MOSTRATI DATI IN CACHE. CLICCA PER RIPROVARE.</span>
            </button>
          ) : null}

          {isInitialLoading ? (
            <MalListSkeleton />
          ) : listsQuery.isError && !listsQuery.data ? (
            <div className={styles.emptyState}>
              <div
                className={styles.emptyIconCircle}
                style={{
                  borderColor: '#EF4444',
                  backgroundColor: 'rgba(239, 68, 68, 0.1)',
                }}
              >
                <AlertCircle size={30} color="#EF4444" />
              </div>
              <h2 className={styles.emptyTitle}>IMPOSSIBILE CARICARE LE LISTE MAL</h2>
              <p className={styles.emptySubtitle}>
                {((listsQuery.error as Error | null)?.message ||
                  'CONTROLLA LA CONNESSIONE E RIPROVA.').toUpperCase()}
              </p>
              <button
                type="button"
                className={styles.primaryBtn}
                style={{
                  backgroundColor: theme.colors.primary,
                  color: primaryContrast,
                }}
                onClick={() => void handleRefresh()}
              >
                <RefreshCw size={16} />
                <span>RIPROVA</span>
              </button>
            </div>
          ) : activeEntries.length === 0 ? (
            <div className={styles.emptyState}>
              <div className={styles.emptyIconCircle}>
                {filterQuery.trim() ? (
                  <Search size={28} color={theme.colors.textMuted} />
                ) : (
                  <FolderOpen size={28} color={theme.colors.textMuted} />
                )}
              </div>
              <h2 className={styles.emptyTitle}>
                {filterQuery.trim() ? 'NESSUN TITOLO TROVATO' : 'NESSUN ANIME IN QUESTA LISTA'}
              </h2>
              <p className={styles.emptySubtitle}>
                {filterQuery.trim()
                  ? 'MODIFICA O AZZERA IL FILTRO DI RICERCA PER VEDERE TUTTI I TITOLI.'
                  : activeTab === 'watching'
                  ? "INIZIA UNA SERIE O SINCRONIZZA I PROGRESSI DALL'APP SU MYANIMELIST."
                  : 'AGGIUNGI TITOLI DALLA SCHEDA DETTAGLI ANIME O DIRETTAMENTE SU MAL.'}
              </p>
              {filterQuery.trim() && (
                <button
                  type="button"
                  className={styles.primaryBtn}
                  style={{
                    backgroundColor: theme.colors.primary,
                    color: primaryContrast,
                  }}
                  onClick={handleClearSearch}
                >
                  <span>AZZERA FILTRO</span>
                </button>
              )}
            </div>
          ) : (
            <div ref={scrollContainerRef} className={styles.listWrapper}>
              <div
                style={{
                  height: rowVirtualizer.getTotalSize(),
                  position: 'relative',
                  width: '100%',
                }}
              >
                {(() => {
                  const virtualItems = rowVirtualizer.getVirtualItems();
                  const visibleItems =
                    virtualItems.length > 0
                      ? virtualItems
                      : activeEntries.slice(0, 20).map((_, index) => ({
                          key: `fallback-${index}`,
                          index,
                          start: index * ESTIMATED_ROW_HEIGHT,
                        }));

                  return visibleItems.map((virtualRow) => {
                    const item = activeEntries[virtualRow.index];
                    if (!item) return null;
                    const malMap = idMapStore.byMalId[item.malId];
                    const animeMap = malMap?.primaryAnimeId
                      ? idMapStore.byAnimeId[malMap.primaryAnimeId]
                      : undefined;

                    return (
                      <div
                        key={virtualRow.key}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          transform: `translateY(${virtualRow.start}px)`,
                          paddingBottom: 10,
                        }}
                      >
                        <MalAnimeCard
                          entry={item}
                          mappedAnimeId={malMap?.primaryAnimeId}
                          mappedAudio={animeMap?.audio}
                          pendingProposal={proposalByMalId.get(item.malId)}
                          isResolving={resolvingMalId === item.malId}
                          onPress={(e) => void handleCardPress(e)}
                          onRemapPress={(e) => void handleCardRemap(e)}
                          onEditPress={(e) => setEditingEntry(e)}
                        />
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          )}
        </div>
      )}

      <MalSyncDiffModal
        isVisible={isDiffModalVisible}
        onClose={() => setIsDiffModalVisible(false)}
        diff={diffResult}
        isLoadingDiff={isLoadingDiff}
        mappingProgress={mappingProgress}
        onProposalsApplied={handleProposalsApplied}
        onIgnoredChanged={() => setDataRevision((r) => r + 1)}
        onOpenUnmappedAnime={(item) => {
          setIsDiffModalVisible(false);
          navigate({ name: 'anime', animeId: item.animeId, title: item.title });
        }}
      />

      <MalMatchPickerModal
        isVisible={pickerState.visible}
        entry={pickerState.entry}
        reason={pickerState.reason}
        initialCandidates={pickerState.candidates}
        onClose={() => setPickerState((prev) => ({ ...prev, visible: false }))}
        onSelectCandidate={(cand) => {
          const targetTitle = pickerState.entry?.title || cand.title;
          setPickerState((prev) => ({ ...prev, visible: false }));
          setDataRevision((r) => r + 1);
          navigate({ name: 'anime', animeId: cand.id, title: targetTitle });
        }}
        onMappingCleared={() => setDataRevision((r) => r + 1)}
      />

      <MalEntrySheet
        isVisible={Boolean(editingEntry)}
        malId={editingEntry?.malId || null}
        animeId={
          editingEntry ? idMapStore.byMalId[editingEntry.malId]?.primaryAnimeId : undefined
        }
        animeTitle={editingEntry?.title || ''}
        totalEpisodesHint={editingEntry?.numEpisodes}
        thumbnail={editingEntry?.mainPicture?.large || editingEntry?.mainPicture?.medium}
        initialEntry={editingEntry}
        onClose={() => setEditingEntry(null)}
        onUpdated={() => {
          const updatedCache = getMalListCache();
          if (updatedCache) {
            queryClient.setQueryData(malQueryKey, updatedCache);
          }
          setDataRevision((r) => r + 1);
        }}
      />

      <MalSettingsModal
        isVisible={isSettingsVisible}
        onClose={() => setIsSettingsVisible(false)}
        onLoggedOut={() => {
          queryClient.removeQueries({ queryKey: malQueryKey });
          setAuthStatus(MalAuthService.getStatus());
          setDataRevision((r) => r + 1);
        }}
        onSettingsChanged={() => setDataRevision((r) => r + 1)}
      />
    </div>
  );
};
