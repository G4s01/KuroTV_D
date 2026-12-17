import React from 'react';
import {
  ArrowLeft,
  Calendar,
  CloudDownload,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { CURRENT_CHANGELOG } from '@/constants/changelog';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './home.module.css';

export interface HomeAppBarProps {
  isSearchActive: boolean;
  searchQuery: string;
  externalSyncToken: number;
  activeFilterCount: number;
  activeDownloadsCount: number;
  isRefreshing: boolean;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  onSearchFocus: () => void;
  onChangeQuery: (value: string) => void;
  onClearQuery: () => void;
  onCloseSearch: () => void;
  onOpenFilters: () => void;
  onRefresh: () => void;
  onOpenDownloads: () => void;
  onOpenSchedule: () => void;
}

export const HomeAppBar = React.memo(function HomeAppBar({
  isSearchActive,
  searchQuery,
  externalSyncToken,
  activeFilterCount,
  activeDownloadsCount,
  isRefreshing,
  searchInputRef,
  onSearchFocus,
  onChangeQuery,
  onClearQuery,
  onCloseSearch,
  onOpenFilters,
  onRefresh,
  onOpenDownloads,
  onOpenSchedule,
}: HomeAppBarProps) {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);
  const internalInputRef = React.useRef<HTMLInputElement | null>(null);
  const [localValue, setLocalValue] = React.useState(searchQuery);

  React.useEffect(() => {
    setLocalValue(searchQuery);
  }, [externalSyncToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setLocalValue(val);
    onChangeQuery(val);
  };

  const handleClear = () => {
    setLocalValue('');
    onClearQuery();
    (searchInputRef?.current || internalInputRef.current)?.focus();
  };

  return (
    <header className={styles.appBar}>
      <div className={styles.brandGroup}>
        {isSearchActive ? (
          <button
            type="button"
            className={styles.actionIconBtn}
            onClick={onCloseSearch}
            aria-label="CHIUDI RICERCA"
            title="TORNA ALLA HOME (ESC)"
          >
            <ArrowLeft size={17} aria-hidden="true" />
          </button>
        ) : (
          <>
            <h1 className={styles.brandTitle}>
              KURO<span className={styles.brandAccent}>TV</span> DESKTOP
            </h1>
            <span
              style={{
                fontSize: 10,
                fontWeight: 800,
                padding: '3px 7px',
                borderRadius: 6,
                background: 'var(--kuro-card)',
                border: '1px solid var(--kuro-border)',
                color: 'var(--kuro-text-muted)',
              }}
            >
              V{CURRENT_CHANGELOG.version}
            </span>
          </>
        )}
      </div>

      <div className={styles.appBarActions} style={{ flex: isSearchActive ? 1 : undefined }}>
        <div
          className={styles.searchInputWrap}
          style={{
            flex: isSearchActive ? 1 : undefined,
            minWidth: isSearchActive ? 220 : 250,
            height: 38,
          }}
        >
          <Search size={15} color={theme.colors.textMuted} aria-hidden="true" />
          <input
            ref={(el) => {
              internalInputRef.current = el;
              if (searchInputRef && 'current' in searchInputRef) {
                (searchInputRef as React.MutableRefObject<HTMLInputElement | null>).current = el;
              }
            }}
            type="search"
            className={`${styles.searchInput} kuro-raw-text`}
            placeholder="CERCA ANIME (CTRL+K)..."
            value={localValue}
            onFocus={onSearchFocus}
            onChange={handleChange}
            aria-label="CERCA ANIME"
          />
          {localValue.length > 0 && (
            <button
              type="button"
              className={styles.historyDeleteBtn}
              onClick={handleClear}
              aria-label="PULISCI RICERCA"
              title="PULISCI"
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>

        <button
          type="button"
          className={styles.actionBtn}
          style={activeFilterCount > 0 ? { borderColor: theme.colors.primary } : undefined}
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
                color: primaryContrast,
              }}
            >
              {activeFilterCount}
            </span>
          )}
        </button>

        <button
          type="button"
          className={styles.actionBtn}
          onClick={onOpenSchedule}
          title="PALINSESTO SETTIMANALE"
          aria-label="PALINSESTO SETTIMANALE"
        >
          <Calendar size={15} aria-hidden="true" />
          <span>PALINSESTO</span>
        </button>

        {!isSearchActive && (
          <>
            <button
              type="button"
              className={styles.actionIconBtn}
              onClick={onOpenDownloads}
              title="SCARICATI"
              aria-label="SCARICATI"
            >
              <CloudDownload size={17} aria-hidden="true" />
              {activeDownloadsCount > 0 && (
                <span
                  className={styles.badgeCount}
                  style={{
                    background: theme.colors.primary,
                    color: primaryContrast,
                  }}
                >
                  {activeDownloadsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              className={styles.actionIconBtn}
              onClick={onRefresh}
              disabled={isRefreshing}
              title="AGGIORNA CATALOGO"
              aria-label="AGGIORNA CATALOGO"
            >
              <RefreshCw
                size={16}
                className={isRefreshing ? styles.refreshSpin : undefined}
                aria-hidden="true"
              />
            </button>
          </>
        )}
      </div>
    </header>
  );
});
