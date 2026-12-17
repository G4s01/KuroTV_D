import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { ConfirmModal } from '@/components/ConfirmModal';
import { FilterBottomSheet, type FilterState } from '@/components/FilterBottomSheet';
import { HomeScreenSkeleton } from '@/components/skeleton';
import { useResponsiveLayout } from '@/hooks';
import { useRouter } from '@/router';
import { DownloadService } from '@/services/downloads';
import {
  animeDetailQueryOptions,
  animeQueryKeys,
  homeQueryOptions,
} from '@/services/queries';
import { AnimeWorldScraper } from '@/services/scraper';
import {
  AppStorage,
  syncCaughtUpWithHomeList,
  syncCaughtUpWithRemote,
  type ContinueWatchingItem,
  type SearchHistoryItem,
} from '@/services/storage';
import { getContrastTextColor, useTheme } from '@/theme';
import type { AnimeItem, SearchFilter } from '@/types';
import { ContinueWatchingSection } from './ContinueWatchingSection';
import { HeroBannerSection } from './HeroBannerSection';
import { HomeAppBar } from './HomeAppBar';
import { HomeSection } from './HomeSection';
import { RecommendedCarouselSection } from './RecommendedCarouselSection';
import { SearchFilterChips } from './SearchFilterChips';
import { SearchHistoryList } from './SearchHistoryList';
import { SearchResultsGrid } from './SearchResultsGrid';
import styles from './home.module.css';

export interface HomeViewProps {
  searchTriggerToken?: number;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
}

export const HomeView: React.FC<HomeViewProps> = ({
  searchTriggerToken = 0,
  searchInputRef,
}) => {
  const { theme } = useTheme();
  const { numColumns, cardWidth, cardHeight } = useResponsiveLayout();
  const { currentRoute, navigate } = useRouter();
  const isVisibleOnScreen = currentRoute.name === 'home';
  const queryClient = useQueryClient();

  const {
    data: homeData,
    isLoading,
    isError,
    refetch,
    isRefetching,
  } = useQuery(homeQueryOptions());

  const [continueWatching, setContinueWatching] = React.useState<ContinueWatchingItem[]>(
    () => AppStorage.getContinueWatching()
  );
  const [itemToRemove, setItemToRemove] = React.useState<ContinueWatchingItem | null>(null);
  const [focusedIndex, setFocusedIndex] = React.useState(0);
  const [isHeroPlayLoading, setIsHeroPlayLoading] = React.useState(false);

  // Search state (preserved when navigating to Detail & returning)
  const [isSearchActive, setIsSearchActive] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [debouncedQuery, setDebouncedQuery] = React.useState('');
  const [syncInputToken, setSyncInputToken] = React.useState(0);
  const [filterState, setFilterState] = React.useState<FilterState>({});
  const [isFilterSheetVisible, setIsFilterSheetVisible] = React.useState(false);
  const [searchHistoryList, setSearchHistoryList] = React.useState<SearchHistoryItem[]>([]);
  const [isClearAllSearchConfirmOpen, setIsClearAllSearchConfirmOpen] = React.useState(false);
  const [activeDownloadsCount, setActiveDownloadsCount] = React.useState(() =>
    DownloadService.getActiveDownloadsCount()
  );

  React.useEffect(() => {
    return DownloadService.addListListener(() => {
      setActiveDownloadsCount(DownloadService.getActiveDownloadsCount());
    });
  }, []);

  const isSearchHistoryActive = AppStorage.isSearchHistoryEnabled();

  React.useEffect(() => {
    if (searchTriggerToken > 0) {
      setIsSearchActive(true);
      requestAnimationFrame(() => searchInputRef?.current?.focus());
    }
  }, [searchTriggerToken, searchInputRef]);

  React.useEffect(() => {
    if (isSearchActive) {
      setSearchHistoryList(AppStorage.getSearchHistory());
    }
  }, [isSearchActive]);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
    }, AppStorage.getSearchDebounceMs());
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Escape closes search when Home is visible and modal sheets are closed
  React.useEffect(() => {
    if (!isVisibleOnScreen || !isSearchActive || isFilterSheetVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIsSearchActive(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isVisibleOnScreen, isSearchActive, isFilterSheetVisible]);

  // Smart Continue Watching sync with Home list
  React.useEffect(() => {
    if (!homeData) return;
    const candidates = [
      ...(homeData.all || []),
      ...(homeData.newAdded || []),
      ...(homeData.sliders || []),
    ];
    syncCaughtUpWithHomeList(candidates).then((updated) => {
      if (updated) {
        setContinueWatching(AppStorage.getContinueWatching());
      }
    });
  }, [homeData]);

  // Periodic background remote check for caught-up series on Home focus
  React.useEffect(() => {
    if (!isVisibleOnScreen) return;
    setContinueWatching(AppStorage.getContinueWatching());
    syncCaughtUpWithRemote(false).then((updated) => {
      if (updated) {
        setContinueWatching(AppStorage.getContinueWatching());
      }
    });
  }, [isVisibleOnScreen]);

  React.useEffect(() => {
    return AppStorage.addSettingsListener(() => {
      setContinueWatching(AppStorage.getContinueWatching());
    });
  }, []);

  // Auto-record settled search query to history after idle
  React.useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!isSearchActive || trimmed.length < 2) return;
    const timer = setTimeout(() => {
      AppStorage.addSearchHistory(trimmed);
      setSearchHistoryList(AppStorage.getSearchHistory());
    }, 2000);
    return () => clearTimeout(timer);
  }, [searchQuery, isSearchActive]);

  const activeGenres = filterState.genres || (filterState.genre ? [filterState.genre] : []);
  const activeFilterCount =
    activeGenres.length +
    (filterState.dub ? 1 : 0) +
    (filterState.type ? 1 : 0) +
    (filterState.status ? 1 : 0) +
    (filterState.sort ? 1 : 0);

  const hasSearchInput = Boolean(debouncedQuery || activeFilterCount > 0);

  const {
    data: searchResults,
    isLoading: isSearchLoading,
    isError: isSearchError,
    refetch: refetchSearch,
  } = useQuery({
    queryKey: ['home-search', debouncedQuery, filterState],
    queryFn: async ({ signal }) => {
      if (debouncedQuery && activeFilterCount === 0) {
        return AnimeWorldScraper.searchAnime(debouncedQuery, signal);
      }
      const filter: SearchFilter = {
        query: debouncedQuery || undefined,
        genres: activeGenres.length > 0 ? activeGenres : undefined,
        genre: activeGenres.length === 1 ? activeGenres[0] : undefined,
        type: filterState.type,
        status: filterState.status,
        order: filterState.sort,
        sort: filterState.sort,
        dub: filterState.dub,
      };
      return AnimeWorldScraper.searchAnime(filter, signal);
    },
    enabled: isSearchActive && hasSearchInput,
    staleTime: 5 * 60 * 1000,
  });

  const recommendedList = React.useMemo<AnimeItem[]>(() => {
    if (homeData?.sliders && homeData.sliders.length > 0) {
      return homeData.sliders.slice(0, 8);
    }
    return (homeData?.all || []).slice(0, 8);
  }, [homeData]);

  const safeFocusedIndex =
    recommendedList.length > 0
      ? Math.min(focusedIndex, recommendedList.length - 1)
      : 0;

  const handleRefresh = React.useCallback(async () => {
    await Promise.all([
      refetch(),
      queryClient.invalidateQueries({ queryKey: animeQueryKeys.all }),
    ]);
    await syncCaughtUpWithRemote(true);
    setContinueWatching(AppStorage.getContinueWatching());
  }, [refetch, queryClient]);

  const navigateToAnime = React.useCallback(
    (animeId: string, title?: string) => {
      if (!animeId) return;
      if (isSearchActive && searchQuery.trim().length >= 2) {
        AppStorage.addSearchHistory(searchQuery.trim());
        setSearchHistoryList(AppStorage.getSearchHistory());
      }
      navigate({ name: 'anime', animeId, title });
    },
    [isSearchActive, searchQuery, navigate]
  );

  const handlePlayHero = React.useCallback(
    async (item: AnimeItem) => {
      if (!item?.id || isHeroPlayLoading) return;
      setIsHeroPlayLoading(true);
      try {
        const detail = await queryClient.fetchQuery(
          animeDetailQueryOptions(item.id, queryClient)
        );
        const firstEp = detail?.episodes?.[0];
        if (firstEp) {
          navigate({
            name: 'player',
            episodeId: firstEp.id,
            animeId: detail.id,
            episodeNumber: firstEp.number,
            animeTitle: detail.title,
          });
        } else {
          navigateToAnime(item.id, item.title);
        }
      } catch {
        navigateToAnime(item.id, item.title);
      } finally {
        setIsHeroPlayLoading(false);
      }
    },
    [isHeroPlayLoading, queryClient, navigate, navigateToAnime]
  );

  const handleContinueItemPress = React.useCallback(
    (item: ContinueWatchingItem) => {
      if (item.isCaughtUp) {
        navigateToAnime(item.animeId, item.title);
        return;
      }
      navigate({
        name: 'player',
        episodeId: item.episodeId,
        animeId: item.animeId,
        episodeNumber: item.episodeNumber,
        animeTitle: item.title,
      });
    },
    [navigate, navigateToAnime]
  );

  const removeFilter = (key: keyof FilterState) => {
    setFilterState((prev) => {
      const next = { ...prev };
      delete next[key];
      if (key === 'genre') delete next.genres;
      if (key === 'genres') delete next.genre;
      return next;
    });
  };

  const removeGenre = (genreId: string) => {
    setFilterState((prev) => {
      const current = prev.genres || (prev.genre ? [prev.genre] : []);
      const remaining = current.filter((id) => id !== genreId);
      return {
        ...prev,
        genres: remaining.length > 0 ? remaining : undefined,
        genre: remaining.length === 1 ? remaining[0] : undefined,
      };
    });
  };

  const handleSelectSearchHistory = (queryText: string) => {
    setSearchQuery(queryText);
    setDebouncedQuery(queryText);
    setSyncInputToken((t) => t + 1);
  };

  const handleDeleteSearchHistoryItem = (queryText: string) => {
    AppStorage.removeSearchHistoryItem(queryText);
    setSearchHistoryList(AppStorage.getSearchHistory());
  };

  return (
    <div className={styles.homeRoot}>
      <HomeAppBar
        isSearchActive={isSearchActive}
        searchQuery={searchQuery}
        externalSyncToken={syncInputToken}
        activeFilterCount={activeFilterCount}
        activeDownloadsCount={activeDownloadsCount}
        isRefreshing={isRefetching}
        searchInputRef={searchInputRef}
        onSearchFocus={() => setIsSearchActive(true)}
        onChangeQuery={(val) => {
          setIsSearchActive(true);
          setSearchQuery(val);
        }}
        onClearQuery={() => {
          setSearchQuery('');
          setDebouncedQuery('');
          setSyncInputToken((t) => t + 1);
        }}
        onCloseSearch={() => {
          setIsSearchActive(false);
          setSearchQuery('');
          setDebouncedQuery('');
          setFilterState({});
          setSyncInputToken((t) => t + 1);
        }}
        onOpenFilters={() => {
          setIsSearchActive(true);
          setIsFilterSheetVisible(true);
        }}
        onRefresh={handleRefresh}
        onOpenDownloads={() => navigate({ name: 'downloads' })}
        onOpenSchedule={() => navigate({ name: 'explore' })}
      />

      {isSearchActive ? (
        <>
          <SearchFilterChips
            filterState={filterState}
            activeGenres={activeGenres}
            activeFilterCount={activeFilterCount}
            onRemoveGenre={removeGenre}
            onRemoveFilter={removeFilter}
            onResetAll={() => setFilterState({})}
          />

          {hasSearchInput ? (
            <SearchResultsGrid
              items={searchResults?.items || []}
              isLoading={isSearchLoading}
              isError={isSearchError}
              numColumns={numColumns}
              cardWidth={cardWidth}
              cardHeight={cardHeight}
              onRetry={() => refetchSearch()}
              onNavigateToAnime={navigateToAnime}
            />
          ) : isSearchHistoryActive ? (
            <SearchHistoryList
              items={searchHistoryList}
              onSelectQuery={handleSelectSearchHistory}
              onDeleteQuery={handleDeleteSearchHistoryItem}
              onRequestClearAll={() => setIsClearAllSearchConfirmOpen(true)}
            />
          ) : null}
        </>
      ) : isLoading && !homeData ? (
        <HomeScreenSkeleton />
      ) : isError && !homeData ? (
        <div className={styles.emptyState}>
          <AlertCircle size={38} color={theme.colors.error} aria-hidden="true" />
          <p className={styles.emptyTitle}>IMPOSSIBILE CARICARE IL CATALOGO</p>
          <p className={styles.emptySubtitle}>
            CONTROLLA LA CONNESSIONE O CAMBIA DOMINIO ANIMEWORLD DALLE IMPOSTAZIONI.
          </p>
          <button
            type="button"
            className={styles.retryBtn}
            style={{
              background: theme.colors.primary,
              color: getContrastTextColor(theme.colors.primary),
            }}
            onClick={() => refetch()}
          >
            RIPROVA
          </button>
        </div>
      ) : (
        <>
          <HeroBannerSection
            recommendedList={recommendedList}
            safeFocusedIndex={safeFocusedIndex}
            isHeroPlayLoading={isHeroPlayLoading}
            onSelectIndex={setFocusedIndex}
            onPlayHero={handlePlayHero}
            onNavigateToAnime={navigateToAnime}
          />

          <RecommendedCarouselSection
            recommendedList={recommendedList}
            safeFocusedIndex={safeFocusedIndex}
            onSelectRecommended={setFocusedIndex}
          />

          <ContinueWatchingSection
            items={continueWatching}
            onItemPress={handleContinueItemPress}
            onRemoveItem={setItemToRemove}
          />

          <HomeSection
            title="ULTIMI EPISODI"
            items={homeData?.all || []}
            cardWidth={cardWidth}
            cardHeight={cardHeight}
            onItemPress={(item) => navigateToAnime(item.id, item.title)}
          />

          <HomeSection
            title="SUB ITA"
            items={homeData?.subITA || []}
            cardWidth={cardWidth}
            cardHeight={cardHeight}
            onItemPress={(item) => navigateToAnime(item.id, item.title)}
          />

          <HomeSection
            title="DOPPIATI ITA"
            items={homeData?.dubbed || []}
            cardWidth={cardWidth}
            cardHeight={cardHeight}
            onItemPress={(item) => navigateToAnime(item.id, item.title)}
          />

          <HomeSection
            title="TENDENZE"
            items={homeData?.trending || []}
            cardWidth={cardWidth}
            cardHeight={cardHeight}
            onItemPress={(item) => navigateToAnime(item.id, item.title)}
          />

          <HomeSection
            title="IN CORSO"
            items={homeData?.ongoing || []}
            cardWidth={cardWidth}
            cardHeight={cardHeight}
            onItemPress={(item) => navigateToAnime(item.id, item.title)}
          />

          <HomeSection
            title="NUOVE AGGIUNTE"
            items={homeData?.newAdded || []}
            cardWidth={cardWidth}
            cardHeight={cardHeight}
            onItemPress={(item) => navigateToAnime(item.id, item.title)}
          />

          <HomeSection
            title={homeData?.upcomingTitle || 'PROSSIME USCITE'}
            items={homeData?.upcoming || []}
            cardWidth={cardWidth}
            cardHeight={cardHeight}
            onItemPress={(item) => navigateToAnime(item.id, item.title)}
          />
        </>
      )}

      <FilterBottomSheet
        isVisible={isFilterSheetVisible}
        onClose={() => setIsFilterSheetVisible(false)}
        filters={filterState}
        onApply={(next) => {
          setFilterState(next);
          setIsSearchActive(true);
        }}
        onReset={() => setFilterState({})}
      />

      <ConfirmModal
        visible={Boolean(itemToRemove)}
        title="RIMUOVI DA RIPRENDI"
        message={
          itemToRemove
            ? `VUOI RIMUOVERE "${itemToRemove.title.toUpperCase()}" DALLA SEZIONE RIPRENDI A GUARDARE?`
            : ''
        }
        variant="danger"
        confirmText="RIMUOVI"
        cancelText="ANNULLA"
        onConfirm={() => {
          if (itemToRemove) {
            AppStorage.removeContinueWatching(itemToRemove.animeId);
            setContinueWatching(AppStorage.getContinueWatching());
          }
          setItemToRemove(null);
        }}
        onCancel={() => setItemToRemove(null)}
      />

      <ConfirmModal
        visible={isClearAllSearchConfirmOpen}
        title="SVUOTA RICERCHE"
        message="VUOI ELIMINARE TUTTE LE RICERCHE RECENTI?"
        variant="danger"
        confirmText="SVUOTA"
        cancelText="ANNULLA"
        onConfirm={() => {
          AppStorage.clearSearchHistory();
          setSearchHistoryList([]);
          setIsClearAllSearchConfirmOpen(false);
        }}
        onCancel={() => setIsClearAllSearchConfirmOpen(false)}
      />
    </div>
  );
};
