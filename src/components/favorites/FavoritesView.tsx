import React from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Heart } from 'lucide-react';
import malIconUrl from '@/assets/icons/myanimelist.svg';
import { AnimeCard } from '@/components/AnimeCard';
import { ConfirmModal } from '@/components/ConfirmModal';
import { SelectionAppBar } from '@/components/SelectionAppBar';
import { useMultiSelection, useResponsiveLayout } from '@/hooks';
import { useRouter } from '@/router';
import { AppStorage } from '@/services/storage';
import { useTheme } from '@/theme';
import type { AnimeItem } from '@/types';
import styles from './favorites.module.css';

const getFavoriteKey = (item: AnimeItem) => item.id;

export const FavoritesView: React.FC = () => {
  const { theme } = useTheme();
  const { navigate } = useRouter();
  const { numColumns, cardWidth, cardHeight } = useResponsiveLayout();
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);

  const [favorites, setFavorites] = React.useState<AnimeItem[]>(() =>
    AppStorage.getFavorites()
  );
  const [confirmRemoveOpen, setConfirmRemoveOpen] = React.useState(false);

  const loadFavorites = React.useCallback(() => {
    setFavorites(AppStorage.getFavorites());
  }, []);

  React.useEffect(() => {
    return AppStorage.addSettingsListener(() => {
      loadFavorites();
    });
  }, [loadFavorites]);

  const {
    selectedKeys,
    selectedCount,
    isSelectionMode,
    isAllSelected,
    isItemSelected,
    toggleSelection,
    toggleSelectAll,
    clearSelection,
    getSelectedItems,
  } = useMultiSelection(favorites, getFavoriteKey);

  // Escape exits selection mode cleanly
  React.useEffect(() => {
    if (!isSelectionMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        clearSelection();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isSelectionMode, clearSelection]);

  const rows = React.useMemo(() => {
    const chunked: AnimeItem[][] = [];
    for (let i = 0; i < favorites.length; i += numColumns) {
      chunked.push(favorites.slice(i, i + numColumns));
    }
    return chunked;
  }, [favorites, numColumns]);

  const rowHeight = cardHeight + 62;
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => rowHeight,
    overscan: 3,
    initialRect: { width: 1200, height: 800 },
  });

  const selectedItems = React.useMemo(() => getSelectedItems(), [getSelectedItems]);
  const confirmMessage =
    selectedItems.length === 1
      ? `VUOI RIMUOVERE "${selectedItems[0].title.toUpperCase()}" DAI PREFERITI?`
      : `VUOI RIMUOVERE ${selectedItems.length} ANIME SELEZIONATI DAI PREFERITI?`;

  return (
    <div className={styles.root}>
      <SelectionAppBar
        title="I MIEI PREFERITI"
        totalCount={favorites.length}
        selectedCount={selectedCount}
        isAllSelected={isAllSelected}
        onCancelSelection={clearSelection}
        onToggleSelectAll={toggleSelectAll}
        onTrashPress={() => {
          if (selectedCount > 0) setConfirmRemoveOpen(true);
        }}
        selectionTrashLabel="RIMUOVI SELEZIONATI"
        rightActions={
          <button
            type="button"
            onClick={() => navigate({ name: 'mal' })}
            aria-label="APRI LISTE MYANIMELIST"
            title="MYANIMELIST"
            style={{
              width: 38,
              height: 38,
              borderRadius: '999px',
              border: '1px solid rgba(46, 81, 162, 0.7)',
              background: '#2E51A2',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              padding: 0,
            }}
          >
            <img
              src={malIconUrl}
              alt=""
              style={{ width: 24, height: 24, borderRadius: '999px' }}
              aria-hidden="true"
            />
          </button>
        }
      />

      {favorites.length === 0 ? (
        <div className={styles.emptyBox}>
          <Heart size={38} color={theme.colors.textMuted} aria-hidden="true" />
          <h2 className={styles.emptyTitle}>NESSUN ANIME NEI PREFERITI</h2>
          <p className={styles.emptyDesc}>
            AGGIUNGI LE TUE SERIE PREFERITE DALLA SCHEDA DETTAGLIO ANIME PER TROVARLE QUI SUBITO.
          </p>
        </div>
      ) : (
        <div ref={scrollContainerRef} className={styles.scrollArea}>
          <div
            style={{
              height: rowVirtualizer.getTotalSize(),
              position: 'relative',
              width: '100%',
            }}
          >
            {(() => {
              const virtualItems = rowVirtualizer.getVirtualItems();
              const visibleRows =
                virtualItems.length > 0
                  ? virtualItems
                  : rows.slice(0, 12).map((_, idx) => ({
                      key: `fallback-row-${idx}`,
                      index: idx,
                      start: idx * rowHeight,
                    }));

              return visibleRows.map((virtualRow) => {
                const rowItems = rows[virtualRow.index] || [];
                return (
                  <div
                    key={virtualRow.key}
                    className={styles.virtualRow}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${virtualRow.start}px)`,
                      gridTemplateColumns: `repeat(${numColumns}, ${cardWidth}px)`,
                    }}
                  >
                    {rowItems.map((item) => {
                      const selected = isItemSelected(item);
                      return (
                        <AnimeCard
                          key={item.id}
                          anime={item}
                          width={cardWidth}
                          height={cardHeight}
                          selectionMode={isSelectionMode}
                          isSelected={selected}
                          onToggleSelect={() => toggleSelection(item)}
                          onRemoveFavorite={() => {
                            AppStorage.removeFavorite(item.id);
                            loadFavorites();
                          }}
                          onPress={() => {
                            if (isSelectionMode) {
                              toggleSelection(item);
                            } else {
                              navigate({ name: 'anime', animeId: item.id, title: item.title });
                            }
                          }}
                        />
                      );
                    })}
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}

      <ConfirmModal
        visible={confirmRemoveOpen}
        title="RIMUOVI PREFERITI"
        message={confirmMessage}
        variant="danger"
        confirmText="RIMUOVI"
        cancelText="ANNULLA"
        onConfirm={() => {
          const ids = Array.from(selectedKeys);
          if (ids.length > 0) {
            AppStorage.removeFavorites(ids);
          }
          clearSelection();
          setConfirmRemoveOpen(false);
          loadFavorites();
        }}
        onCancel={() => setConfirmRemoveOpen(false)}
      />
    </div>
  );
};
