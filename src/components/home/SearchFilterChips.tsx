import React from 'react';
import { X } from 'lucide-react';
import {
  ANIME_DUB,
  ANIME_GENRES,
  ANIME_SORTS,
  ANIME_STATUSES,
  ANIME_TYPES,
  type FilterState,
} from '@/components/FilterBottomSheet';
import { useTheme } from '@/theme';
import styles from './home.module.css';

export interface SearchFilterChipsProps {
  filterState: FilterState;
  activeGenres: string[];
  activeFilterCount: number;
  onRemoveGenre: (genreId: string) => void;
  onRemoveFilter: (key: keyof FilterState) => void;
  onResetAll: () => void;
}

export const SearchFilterChips = React.memo(function SearchFilterChips({
  filterState,
  activeGenres,
  activeFilterCount,
  onRemoveGenre,
  onRemoveFilter,
  onResetAll,
}: SearchFilterChipsProps) {
  const { theme } = useTheme();

  if (activeFilterCount === 0) return null;

  return (
    <div className={styles.filterChipsRow}>
      {activeGenres.map((genreId) => {
        const label = ANIME_GENRES.find((g) => g.id === genreId)?.label || genreId;
        return (
          <button
            key={`chip-genre-${genreId}`}
            type="button"
            className={styles.filterChip}
            onClick={() => onRemoveGenre(genreId)}
            aria-label={`RIMUOVI GENERE ${label.toUpperCase()}`}
          >
            <span>{label.toUpperCase()}</span>
            <X size={12} color={theme.colors.primary} aria-hidden="true" />
          </button>
        );
      })}

      {filterState.dub && (
        <button
          type="button"
          className={styles.filterChip}
          onClick={() => onRemoveFilter('dub')}
        >
          <span>{ANIME_DUB.find((d) => d.value === filterState.dub)?.label}</span>
          <X size={12} color={theme.colors.primary} aria-hidden="true" />
        </button>
      )}

      {filterState.type && (
        <button
          type="button"
          className={styles.filterChip}
          onClick={() => onRemoveFilter('type')}
        >
          <span>{ANIME_TYPES.find((t) => t.value === filterState.type)?.label}</span>
          <X size={12} color={theme.colors.primary} aria-hidden="true" />
        </button>
      )}

      {filterState.status && (
        <button
          type="button"
          className={styles.filterChip}
          onClick={() => onRemoveFilter('status')}
        >
          <span>{ANIME_STATUSES.find((s) => s.value === filterState.status)?.label}</span>
          <X size={12} color={theme.colors.primary} aria-hidden="true" />
        </button>
      )}

      {filterState.sort && (
        <button
          type="button"
          className={styles.filterChip}
          onClick={() => onRemoveFilter('sort')}
        >
          <span>{ANIME_SORTS.find((s) => s.value === filterState.sort)?.label}</span>
          <X size={12} color={theme.colors.primary} aria-hidden="true" />
        </button>
      )}

      <button type="button" className={styles.clearAllChip} onClick={onResetAll}>
        RIMUOVI FILTRI
      </button>
    </div>
  );
});
