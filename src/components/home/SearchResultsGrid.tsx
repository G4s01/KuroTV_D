import React from 'react';
import { AlertCircle, Loader2, SearchX } from 'lucide-react';
import { AnimeCard } from '@/components/AnimeCard';
import { AnimeCardSkeleton } from '@/components/skeleton';
import { getContrastTextColor, useTheme } from '@/theme';
import type { AnimeItem } from '@/types';
import styles from './home.module.css';

export interface SearchResultsGridProps {
  items: AnimeItem[];
  isLoading: boolean;
  isError: boolean;
  numColumns: number;
  cardWidth: number;
  cardHeight: number;
  currentPage?: number;
  totalPages?: number;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  onLoadMore?: () => void;
  onRetry: () => void;
  onNavigateToAnime: (animeId: string, title?: string) => void;
}

export const SearchResultsGrid = React.memo(function SearchResultsGrid({
  items,
  isLoading,
  isError,
  numColumns,
  cardWidth,
  cardHeight,
  currentPage = 1,
  totalPages = 1,
  hasNextPage = false,
  isFetchingNextPage = false,
  onLoadMore,
  onRetry,
  onNavigateToAnime,
}: SearchResultsGridProps) {
  const { theme } = useTheme();
  const sentinelRef = React.useRef<HTMLDivElement | null>(null);
  const gridStyle: React.CSSProperties = {
    gridTemplateColumns: `repeat(${numColumns}, ${cardWidth}px)`,
  };

  React.useEffect(() => {
    if (!hasNextPage || isFetchingNextPage || !onLoadMore) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const node = sentinelRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onLoadMore();
        }
      },
      { rootMargin: '280px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, onLoadMore, items.length]);

  if (isLoading) {
    return (
      <div className={styles.resultsGrid} style={gridStyle}>
        {Array.from({ length: Math.max(8, numColumns * 2) }, (_, idx) => (
          <AnimeCardSkeleton key={idx} width={cardWidth} />
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <div className={styles.emptyState}>
        <AlertCircle size={36} color={theme.colors.error} aria-hidden="true" />
        <p className={styles.emptyTitle}>ERRORE DURANTE LA RICERCA</p>
        <p className={styles.emptySubtitle}>
          VERIFICA LA CONNESSIONE O IL DOMINIO ANIMEWORLD NELLE IMPOSTAZIONI.
        </p>
        <button
          type="button"
          className={styles.retryBtn}
          style={{
            background: theme.colors.primary,
            color: getContrastTextColor(theme.colors.primary),
          }}
          onClick={onRetry}
        >
          RIPROVA
        </button>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className={styles.emptyState}>
        <SearchX size={36} color={theme.colors.textMuted} aria-hidden="true" />
        <p className={styles.emptyTitle}>NESSUN ANIME TROVATO</p>
        <p className={styles.emptySubtitle}>
          PROVA CON ALTRE PAROLE CHIAVE O RIMUOVI QUALCHE FILTRO.
        </p>
      </div>
    );
  }

  const pageSummary =
    totalPages > 1 ? ` • PAGINA ${currentPage} DI ${totalPages}` : '';

  return (
    <div className={styles.resultsContainer}>
      <div className={styles.resultsMetaBar}>
        <p className={styles.resultsCountText}>
          {items.length} {items.length === 1 ? 'RISULTATO' : 'RISULTATI'}
          {pageSummary}
        </p>
      </div>

      <div className={styles.resultsGrid} style={gridStyle}>
        {items.map((item) => (
          <AnimeCard
            key={item.id}
            anime={item}
            width={cardWidth}
            height={cardHeight}
            onPress={() => onNavigateToAnime(item.id, item.title)}
          />
        ))}
      </div>

      {hasNextPage && onLoadMore && (
        <>
          <div ref={sentinelRef} className={styles.loadMoreSentinel} aria-hidden="true" />
          <div className={styles.loadMoreRow}>
            <button
              type="button"
              className={styles.loadMoreBtn}
              onClick={onLoadMore}
              disabled={isFetchingNextPage}
            >
              {isFetchingNextPage && (
                <Loader2 size={15} className={styles.refreshSpin} aria-hidden="true" />
              )}
              <span>
                {isFetchingNextPage
                  ? 'CARICAMENTO ALTRI RISULTATI...'
                  : `CARICA ALTRI RISULTATI (${currentPage}/${totalPages})`}
              </span>
            </button>
          </div>
        </>
      )}
    </div>
  );
});
