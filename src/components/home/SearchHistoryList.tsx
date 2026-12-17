import React from 'react';
import { Clock, Search, X } from 'lucide-react';
import type { SearchHistoryItem } from '@/services/storage';
import { useTheme } from '@/theme';
import styles from './home.module.css';

export interface SearchHistoryListProps {
  items: SearchHistoryItem[];
  onSelectQuery: (queryText: string) => void;
  onDeleteQuery: (queryText: string) => void;
  onRequestClearAll: () => void;
}

export const SearchHistoryList = React.memo(function SearchHistoryList({
  items,
  onSelectQuery,
  onDeleteQuery,
  onRequestClearAll,
}: SearchHistoryListProps) {
  const { theme } = useTheme();

  if (items.length === 0) {
    return (
      <div className={styles.emptyState}>
        <Search size={36} color={theme.colors.textMuted} aria-hidden="true" />
        <p className={styles.emptyTitle}>CERCA NEL CATALOGO ANIMEWORLD</p>
        <p className={styles.emptySubtitle}>
          DIGITA UN TITOLO OPPURE USA I FILTRI AVANZATI PER GENERE, AUDIO E FORMATO.
        </p>
      </div>
    );
  }

  return (
    <div className={styles.historyCard}>
      <div className={styles.historyHeader}>
        <h2 className={styles.historyHeading}>RICERCHE RECENTI</h2>
        <button
          type="button"
          className={styles.historyClearBtn}
          onClick={onRequestClearAll}
        >
          SVUOTA TUTTO
        </button>
      </div>

      {items.map((item) => (
        <div key={`${item.query}-${item.timestamp}`} className={styles.historyRow}>
          <button
            type="button"
            className={`${styles.historySelectBtn} kuro-raw-text`}
            onClick={() => onSelectQuery(item.query)}
          >
            <Clock size={14} color={theme.colors.textMuted} aria-hidden="true" />
            <span>{item.query}</span>
          </button>

          <button
            type="button"
            className={styles.historyDeleteBtn}
            onClick={() => onDeleteQuery(item.query)}
            aria-label={`RIMUOVI ${item.query}`}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
});
