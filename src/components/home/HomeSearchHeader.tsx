import React from 'react';
import { ArrowLeft, Search, SlidersHorizontal, X } from 'lucide-react';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './home.module.css';

export interface HomeSearchHeaderProps {
  queryValue: string;
  externalSyncToken: number;
  activeFilterCount: number;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onChangeQuery: (value: string) => void;
  onClearQuery: () => void;
  onCloseSearch: () => void;
  onOpenFilters: () => void;
}

export const HomeSearchHeader = React.memo(function HomeSearchHeader({
  queryValue,
  externalSyncToken,
  activeFilterCount,
  inputRef,
  onChangeQuery,
  onClearQuery,
  onCloseSearch,
  onOpenFilters,
}: HomeSearchHeaderProps) {
  const { theme } = useTheme();
  const internalInputRef = React.useRef<HTMLInputElement | null>(null);
  const [localValue, setLocalValue] = React.useState(queryValue);

  // Sync only when parent resets or picks a search history suggestion
  React.useEffect(() => {
    setLocalValue(queryValue);
  }, [externalSyncToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setLocalValue(val);
    onChangeQuery(val);
  };

  const handleClear = () => {
    setLocalValue('');
    onClearQuery();
    const target = inputRef?.current || internalInputRef.current;
    target?.focus();
  };

  return (
    <div className={styles.searchBarRow}>
      <button
        type="button"
        className={styles.actionIconBtn}
        onClick={onCloseSearch}
        aria-label="CHIUDI RICERCA"
        title="TORNA ALLA HOME (ESC)"
      >
        <ArrowLeft size={17} aria-hidden="true" />
      </button>

      <div className={styles.searchInputWrap}>
        <Search size={16} color={theme.colors.textMuted} aria-hidden="true" />
        <input
          ref={(el) => {
            internalInputRef.current = el;
            if (inputRef && 'current' in inputRef) {
              (inputRef as React.MutableRefObject<HTMLInputElement | null>).current = el;
            }
          }}
          type="search"
          className={`${styles.searchInput} kuro-raw-text`}
          placeholder="CERCA ANIME PER TITOLO O PAROLA CHIAVE..."
          value={localValue}
          onChange={handleChange}
          aria-label="CAMPO RICERCA ANIME"
          autoFocus
        />
        {localValue.length > 0 && (
          <button
            type="button"
            className={styles.historyDeleteBtn}
            onClick={handleClear}
            aria-label="PULISCI RICERCA"
            title="PULISCI"
          >
            <X size={15} aria-hidden="true" />
          </button>
        )}
      </div>

      <button
        type="button"
        className={styles.actionBtn}
        style={
          activeFilterCount > 0
            ? { borderColor: theme.colors.primary }
            : undefined
        }
        onClick={onOpenFilters}
        aria-label="FILTRI AVANZATI"
      >
        <SlidersHorizontal size={15} aria-hidden="true" />
        <span>FILTRI</span>
        {activeFilterCount > 0 && (
          <span
            className={styles.badgeCount}
            style={{
              position: 'static',
              background: theme.colors.primary,
              color: getContrastTextColor(theme.colors.primary),
            }}
          >
            {activeFilterCount}
          </span>
        )}
      </button>
    </div>
  );
});
