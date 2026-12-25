import React from 'react';
import {
  ArrowDownUp,
  ChevronLeft,
  ChevronRight,
  Search,
  User,
  X,
} from 'lucide-react';
import { getContrastTextColor, useTheme } from '@/theme';
import type { CommentScope, CommentSortOrder } from '@/types';
import {
  normalizeAuthorName,
  type CommentAuthorFilter,
  type CommentAuthorOption,
} from './comment-filters';
import styles from './comments.module.css';

export interface CommentsToolbarProps {
  scope: CommentScope;
  hasEpisodeScope: boolean;
  episodeNumber?: number;
  canSwitchPrevEpisode?: boolean;
  canSwitchNextEpisode?: boolean;
  onScopeChange: (scope: CommentScope) => void;
  onPrevEpisode?: () => void;
  onNextEpisode?: () => void;
  searchDraft: string;
  appliedSearch: string;
  onSearchDraftChange: (value: string) => void;
  onSubmitSearch: () => void;
  onClearSearch: () => void;
  authors: CommentAuthorOption[];
  authorFilter: CommentAuthorFilter | null;
  onAuthorFilterChange: (filter: CommentAuthorFilter | null) => void;
  sortOrder: CommentSortOrder;
  onToggleSort: () => void;
  totalCount: number;
  filteredCount: number;
  onResetAllFilters: () => void;
}

export const CommentsToolbar: React.FC<CommentsToolbarProps> = ({
  scope,
  hasEpisodeScope,
  episodeNumber,
  canSwitchPrevEpisode = false,
  canSwitchNextEpisode = false,
  onScopeChange,
  onPrevEpisode,
  onNextEpisode,
  searchDraft,
  appliedSearch,
  onSearchDraftChange,
  onSubmitSearch,
  onClearSearch,
  authors,
  authorFilter,
  onAuthorFilterChange,
  sortOrder,
  onToggleSort,
  totalCount,
  filteredCount,
  onResetAllFilters,
}) => {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  const selectedAuthorKey = React.useMemo(() => {
    if (!authorFilter) return '';
    const match = authors.find(
      (a) =>
        (authorFilter.id && a.id === authorFilter.id) ||
        normalizeAuthorName(a.name) === normalizeAuthorName(authorFilter.name)
    );
    return match ? match.key : '__custom__';
  }, [authorFilter, authors]);

  const hasActiveFilters = Boolean(appliedSearch.trim() || authorFilter);
  const showEpNav =
    scope === 'episode' &&
    hasEpisodeScope &&
    Boolean(onPrevEpisode || onNextEpisode);

  const handleSelectAuthor = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (!val) {
      onAuthorFilterChange(null);
      return;
    }
    const found = authors.find((a) => a.key === val);
    if (found) {
      onAuthorFilterChange({ name: found.name, id: found.id });
    }
  };

  return (
    <div className={styles.toolbar}>
      <div className={styles.scopeRow}>
        <div
          className={styles.scopeTabs}
          role="group"
          aria-label="AMBITO COMMENTI"
        >
          {hasEpisodeScope && (
            <button
              type="button"
              className={styles.scopeTab}
              aria-pressed={scope === 'episode'}
              style={
                scope === 'episode'
                  ? {
                      backgroundColor: theme.colors.primary,
                      borderColor: theme.colors.primary,
                      color: primaryContrast,
                    }
                  : undefined
              }
              onClick={() => onScopeChange('episode')}
              data-testid="comments-scope-episode"
            >
              EPISODIO{typeof episodeNumber === 'number' ? ` ${episodeNumber}` : ''}
            </button>
          )}
          <button
            type="button"
            className={styles.scopeTab}
            aria-pressed={scope === 'anime'}
            style={
              scope === 'anime'
                ? {
                    backgroundColor: theme.colors.primary,
                    borderColor: theme.colors.primary,
                    color: primaryContrast,
                  }
                : undefined
            }
            onClick={() => onScopeChange('anime')}
            data-testid="comments-scope-anime"
          >
            SERIE
          </button>
        </div>

        {showEpNav && (
          <div className={styles.epNavGroup} aria-label="CAMBIA EPISODIO">
            <button
              type="button"
              className={styles.epNavBtn}
              disabled={!canSwitchPrevEpisode}
              onClick={onPrevEpisode}
              aria-label="COMMENTI EPISODIO PRECEDENTE"
              title="EPISODIO PRECEDENTE"
            >
              <ChevronLeft size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={styles.epNavBtn}
              disabled={!canSwitchNextEpisode}
              onClick={onNextEpisode}
              aria-label="COMMENTI EPISODIO SUCCESSIVO"
              title="EPISODIO SUCCESSIVO"
            >
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <form
        className={styles.searchForm}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmitSearch();
        }}
        role="search"
      >
        <div className={styles.searchInputWrap}>
          <Search
            size={14}
            className={styles.searchIcon}
            aria-hidden="true"
          />
          <input
            type="search"
            className={`${styles.searchInput} kuro-raw-text`}
            placeholder="CERCA NEI COMMENTI..."
            value={searchDraft}
            onChange={(e) => onSearchDraftChange(e.target.value)}
            aria-label="CERCA NEI COMMENTI"
            data-testid="comments-search-input"
          />
          {(searchDraft.length > 0 || appliedSearch.length > 0) && (
            <button
              type="button"
              className={styles.searchClearBtn}
              onClick={onClearSearch}
              aria-label="PULISCI RICERCA COMMENTI"
            >
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </div>

        <button
          type="submit"
          className={styles.searchSubmitBtn}
          style={{
            backgroundColor: theme.colors.primary,
            borderColor: theme.colors.primary,
            color: primaryContrast,
          }}
          data-testid="comments-search-submit"
        >
          CERCA
        </button>
      </form>

      <div className={styles.filtersRow}>
        <label className={styles.userFilterWrap}>
          <User size={13} className={styles.userFilterIcon} aria-hidden="true" />
          <select
            className={styles.userFilterSelect}
            value={selectedAuthorKey}
            onChange={handleSelectAuthor}
            aria-label="FILTRA PER UTENTE"
            data-testid="comments-user-select"
          >
            <option value="">
              TUTTI GLI UTENTI ({authors.length})
            </option>
            {selectedAuthorKey === '__custom__' && authorFilter && (
              <option value="__custom__">
                @{authorFilter.name} (0)
              </option>
            )}
            {authors.map((author) => (
              <option key={author.key} value={author.key}>
                {author.name} ({author.count})
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          className={styles.sortBtn}
          onClick={onToggleSort}
          title={
            sortOrder === 'newest'
              ? 'ORDINE: PIÙ RECENTI'
              : 'ORDINE: MENO RECENTI'
          }
          data-testid="comments-sort-toggle"
        >
          <ArrowDownUp size={13} aria-hidden="true" />
          <span>{sortOrder === 'newest' ? 'RECENTI' : 'MENO RECENTI'}</span>
        </button>

        <span
          className={styles.countLabel}
          data-testid="comments-count-label"
        >
          {hasActiveFilters ? `${filteredCount} / ${totalCount}` : `${totalCount}`}
        </span>
      </div>

      {hasActiveFilters && (
        <div className={styles.activeChipsRow}>
          {authorFilter && (
            <button
              type="button"
              className={styles.activeChip}
              onClick={() => onAuthorFilterChange(null)}
              aria-label={`RIMUOVI FILTRO UTENTE ${authorFilter.name.toUpperCase()}`}
              data-testid="comments-active-author-chip"
            >
              <span>UTENTE: @{authorFilter.name}</span>
              <X size={12} aria-hidden="true" />
            </button>
          )}
          {appliedSearch.trim() && (
            <button
              type="button"
              className={styles.activeChip}
              onClick={onClearSearch}
              aria-label="RIMUOVI FILTRO RICERCA"
              data-testid="comments-active-search-chip"
            >
              <span>CERCA: &ldquo;{appliedSearch.trim()}&rdquo;</span>
              <X size={12} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className={styles.resetFiltersBtn}
            onClick={onResetAllFilters}
            data-testid="comments-reset-filters"
          >
            AZZERA
          </button>
        </div>
      )}
    </div>
  );
};
