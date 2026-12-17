import React from 'react';
import { AlertCircle, SearchX } from 'lucide-react';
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
  onRetry,
  onNavigateToAnime,
}: SearchResultsGridProps) {
  const { theme } = useTheme();
  const gridStyle: React.CSSProperties = {
    gridTemplateColumns: `repeat(${numColumns}, ${cardWidth}px)`,
  };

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

  return (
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
  );
});
