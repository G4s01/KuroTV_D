import React from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './FilterBottomSheet.module.css';

export interface FilterState {
  genres?: string[];
  genre?: string;
  year?: string;
  type?: string;
  status?: string;
  sort?: string;
  dub?: string;
}

export interface FilterBottomSheetProps {
  isVisible: boolean;
  onClose: () => void;
  filters: FilterState;
  onApply: (newFilters: FilterState) => void;
  onReset: () => void;
}

export const ANIME_GENRES = [
  { id: '3', label: 'Arti Marziali' },
  { id: '5', label: 'Avanguardia' },
  { id: '2', label: 'Avventura' },
  { id: '1', label: 'Azione' },
  { id: '47', label: 'Bambini' },
  { id: '4', label: 'Commedia' },
  { id: '6', label: 'Demoni' },
  { id: '7', label: 'Drammatico' },
  { id: '8', label: 'Ecchi' },
  { id: '9', label: 'Fantasy' },
  { id: '10', label: 'Gioco' },
  { id: '11', label: 'Harem' },
  { id: '43', label: 'Hentai' },
  { id: '13', label: 'Horror' },
  { id: '49', label: 'Isekai' },
  { id: '14', label: 'Josei' },
  { id: '16', label: 'Magia' },
  { id: '18', label: 'Mecha' },
  { id: '19', label: 'Militari' },
  { id: '21', label: 'Mistero' },
  { id: '20', label: 'Musicale' },
  { id: '22', label: 'Parodia' },
  { id: '23', label: 'Polizia' },
  { id: '24', label: 'Psicologico' },
  { id: '46', label: 'Romantico' },
  { id: '26', label: 'Samurai' },
  { id: '28', label: 'Sci-Fi' },
  { id: '27', label: 'Scolastico' },
  { id: '29', label: 'Seinen' },
  { id: '25', label: 'Sentimentale' },
  { id: '30', label: 'Shoujo' },
  { id: '31', label: 'Shoujo Ai' },
  { id: '32', label: 'Shounen' },
  { id: '33', label: 'Shounen Ai' },
  { id: '34', label: 'Slice of Life' },
  { id: '37', label: 'Soprannaturale' },
  { id: '35', label: 'Spazio' },
  { id: '36', label: 'Sport' },
  { id: '12', label: 'Storico' },
  { id: '38', label: 'Superpoteri' },
  { id: '39', label: 'Thriller' },
  { id: '40', label: 'Vampiri' },
  { id: '48', label: 'Veicoli' },
  { id: '41', label: 'Yaoi' },
  { id: '42', label: 'Yuri' },
] as const;

export const ANIME_DUB = [
  { label: 'DOPPIATI', value: '1' },
  { label: 'SOTTOTITOLATI', value: '0' },
] as const;

export const ANIME_TYPES = [
  { label: 'SERIE TV', value: '0' },
  { label: 'FILM ANIME', value: '4' },
  { label: 'OAV', value: '1' },
  { label: 'ONA', value: '2' },
  { label: 'SPECIAL', value: '3' },
] as const;

export const ANIME_STATUSES = [
  { label: 'IN CORSO', value: '0' },
  { label: 'COMPLETATO', value: '1' },
  { label: 'NON RILASCIATO', value: '2' },
] as const;

export const ANIME_SORTS = [
  { label: 'PIÙ RECENTI', value: '5' },
  { label: 'ULTIME AGGIUNTE', value: '1' },
  { label: 'PIÙ VISTI', value: '6' },
  { label: 'MEGLIO VALUTATI', value: '7' },
  { label: 'A-Z', value: '2' },
  { label: 'Z-A', value: '3' },
] as const;

export const FilterBottomSheet: React.FC<FilterBottomSheetProps> = ({
  isVisible,
  onClose,
  filters,
  onApply,
  onReset,
}) => {
  const { theme } = useTheme();
  const dialogRef = React.useRef<HTMLDialogElement>(null);

  const [selectedGenres, setSelectedGenres] = React.useState<string[]>([]);
  const [selectedDub, setSelectedDub] = React.useState<string | undefined>(filters.dub);
  const [selectedType, setSelectedType] = React.useState<string | undefined>(filters.type);
  const [selectedStatus, setSelectedStatus] = React.useState<string | undefined>(filters.status);
  const [selectedSort, setSelectedSort] = React.useState<string | undefined>(filters.sort);
  const [genreSearch, setGenreSearch] = React.useState('');

  React.useEffect(() => {
    if (filters.genres && filters.genres.length > 0) {
      setSelectedGenres(filters.genres);
    } else if (filters.genre) {
      setSelectedGenres([filters.genre]);
    } else {
      setSelectedGenres([]);
    }
    setSelectedDub(filters.dub);
    setSelectedType(filters.type);
    setSelectedStatus(filters.status);
    setSelectedSort(filters.sort);
    if (!isVisible) {
      setGenreSearch('');
    }
  }, [filters, isVisible]);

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

  if (!isVisible) return null;

  const primaryContrast = getContrastTextColor(theme.colors.primary);
  const activeCount =
    selectedGenres.length +
    (selectedDub ? 1 : 0) +
    (selectedType ? 1 : 0) +
    (selectedStatus ? 1 : 0) +
    (selectedSort ? 1 : 0);

  const toggleGenre = (id: string) => {
    setSelectedGenres((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const renderSingleSelectSection = (
    title: string,
    options: ReadonlyArray<{ label: string; value: string }>,
    current: string | undefined,
    onSelect: (next: string | undefined) => void
  ) => (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>{title}</h3>
      <div className={styles.chipGrid}>
        {options.map((opt) => {
          const active = current === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              className={styles.chip}
              aria-pressed={active}
              style={
                active
                  ? {
                      background: theme.colors.primary,
                      borderColor: theme.colors.primary,
                      color: primaryContrast,
                    }
                  : undefined
              }
              onClick={() => onSelect(active ? undefined : opt.value)}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );

  const handleApply = () => {
    onApply({
      genres: selectedGenres.length > 0 ? selectedGenres : undefined,
      genre: selectedGenres.length === 1 ? selectedGenres[0] : undefined,
      dub: selectedDub,
      type: selectedType,
      status: selectedStatus,
      sort: selectedSort,
    });
    onClose();
  };

  const handleReset = () => {
    setSelectedGenres([]);
    setSelectedDub(undefined);
    setSelectedType(undefined);
    setSelectedStatus(undefined);
    setSelectedSort(undefined);
    setGenreSearch('');
    onReset();
  };

  const normalizedGenreQuery = genreSearch.trim().toLowerCase();
  const visibleGenres = normalizedGenreQuery
    ? ANIME_GENRES.filter((genre) => genre.label.toLowerCase().includes(normalizedGenreQuery))
    : ANIME_GENRES;

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby="filter-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <SlidersHorizontal size={18} color={theme.colors.primary} aria-hidden="true" />
          <h2 id="filter-modal-title" className={styles.title}>
            FILTRI AVANZATI
          </h2>
          {activeCount > 0 && (
            <span
              className={styles.countPill}
              style={{ background: theme.colors.primary, color: primaryContrast }}
            >
              {activeCount}
            </span>
          )}
        </div>

        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          aria-label="CHIUDI FILTRI"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className={styles.body}>
        <div className={styles.primaryFiltersGrid}>
          {renderSingleSelectSection('AUDIO', ANIME_DUB, selectedDub, setSelectedDub)}
          {renderSingleSelectSection('STATO', ANIME_STATUSES, selectedStatus, setSelectedStatus)}
          {renderSingleSelectSection('FORMATO', ANIME_TYPES, selectedType, setSelectedType)}
          {renderSingleSelectSection('ORDINAMENTO', ANIME_SORTS, selectedSort, setSelectedSort)}
        </div>

        <div className={styles.section}>
          <div className={styles.sectionHeaderRow}>
            <div className={styles.sectionTitleGroup}>
              <h3 className={styles.sectionTitle}>
                GENERI ({ANIME_GENRES.length} • MODALITÀ AND)
              </h3>
              {selectedGenres.length > 0 && (
                <>
                  <span
                    className={styles.countPill}
                    style={{ background: theme.colors.primary, color: primaryContrast }}
                  >
                    {selectedGenres.length}
                  </span>
                  <button
                    type="button"
                    className={styles.sectionClearBtn}
                    onClick={() => setSelectedGenres([])}
                  >
                    AZZERA
                  </button>
                </>
              )}
            </div>

            <div className={styles.genreSearchWrap}>
              <Search size={13} color={theme.colors.textMuted} aria-hidden="true" />
              <input
                type="search"
                className={`${styles.genreSearchInput} kuro-raw-text`}
                placeholder="FILTRA GENERI..."
                value={genreSearch}
                onChange={(e) => setGenreSearch(e.target.value)}
                aria-label="FILTRA ELENCO GENERI"
              />
              {genreSearch.length > 0 && (
                <button
                  type="button"
                  className={styles.genreClearSearchBtn}
                  onClick={() => setGenreSearch('')}
                  aria-label="PULISCI FILTRO GENERI"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {visibleGenres.length > 0 ? (
            <div className={styles.genreGrid}>
              {visibleGenres.map((genre) => {
                const active = selectedGenres.includes(genre.id);
                return (
                  <button
                    key={genre.id}
                    type="button"
                    className={styles.chip}
                    aria-pressed={active}
                    style={
                      active
                        ? {
                            background: theme.colors.primary,
                            borderColor: theme.colors.primary,
                            color: primaryContrast,
                          }
                        : undefined
                    }
                    onClick={() => toggleGenre(genre.id)}
                  >
                    {genre.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className={styles.noGenreMatch}>
              NESSUN GENERE CORRISPONDE A &ldquo;{genreSearch.trim().toUpperCase()}&rdquo;
            </p>
          )}
        </div>
      </div>

      <div className={styles.footer}>
        <span className={styles.footerSummary}>
          {activeCount > 0
            ? `${activeCount} ${activeCount === 1 ? 'FILTRO SELEZIONATO' : 'FILTRI SELEZIONATI'}`
            : 'NESSUN FILTRO ATTIVO'}
        </span>
        <div className={styles.footerActions}>
          <button type="button" className={styles.resetBtn} onClick={handleReset}>
            AZZERA TUTTO
          </button>
          <button
            type="button"
            className={styles.applyBtn}
            style={{ background: theme.colors.primary, color: primaryContrast }}
            onClick={handleApply}
          >
            APPLICA FILTRI
          </button>
        </div>
      </div>
    </dialog>
  );
};
