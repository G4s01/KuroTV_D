import React from 'react';
import { Check, Film, History, Play, Trash2 } from 'lucide-react';
import { ConfirmModal } from '@/components/ConfirmModal';
import { SelectionAppBar } from '@/components/SelectionAppBar';
import { useMultiSelection } from '@/hooks';
import { useRouter } from '@/router';
import { AppStorage, type WatchHistoryItem } from '@/services/storage';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './history.module.css';

const getHistoryItemKey = (item: WatchHistoryItem) =>
  `${item.animeId}::${item.episodeId}::${item.episodeNumber}`;

function formatWatchedAt(timestamp?: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return '';
  const date = new Date(timestamp);
  const now = new Date();
  const timeStr = date.toLocaleTimeString('it-IT', {
    hour: '2-digit',
    minute: '2-digit',
  });

  if (date.toDateString() === now.toDateString()) {
    return `OGGI ${timeStr}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return `IERI ${timeStr}`;
  }

  return `${date.toLocaleDateString('it-IT')} ${timeStr}`;
}

export const HistoryView: React.FC = () => {
  const { theme } = useTheme();
  const { navigate } = useRouter();
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  const [history, setHistory] = React.useState<WatchHistoryItem[]>(() =>
    AppStorage.getWatchHistory()
  );
  const [itemToDelete, setItemToDelete] = React.useState<WatchHistoryItem | null>(null);
  const [confirmClearAllOpen, setConfirmClearAllOpen] = React.useState(false);
  const [confirmDeleteSelectedOpen, setConfirmDeleteSelectedOpen] = React.useState(false);

  const loadHistory = React.useCallback(() => {
    setHistory(AppStorage.getWatchHistory());
  }, []);

  React.useEffect(() => {
    return AppStorage.addSettingsListener(() => {
      loadHistory();
    });
  }, [loadHistory]);

  const {
    selectedCount,
    isSelectionMode,
    isAllSelected,
    isItemSelected,
    toggleSelection,
    toggleSelectAll,
    clearSelection,
    getSelectedItems,
  } = useMultiSelection(history, getHistoryItemKey);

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

  const selectedItems = React.useMemo(() => getSelectedItems(), [getSelectedItems]);

  return (
    <div className={styles.root}>
      <SelectionAppBar
        title="CRONOLOGIA"
        totalCount={history.length}
        selectedCount={selectedCount}
        isAllSelected={isAllSelected}
        onCancelSelection={clearSelection}
        onToggleSelectAll={toggleSelectAll}
        showNormalTrash={history.length > 0}
        normalTrashLabel="SVUOTA TUTTA"
        selectionTrashLabel="RIMUOVI SELEZIONATI"
        onTrashPress={() => {
          if (isSelectionMode) {
            setConfirmDeleteSelectedOpen(true);
          } else if (history.length > 0) {
            setConfirmClearAllOpen(true);
          }
        }}
      />

      {history.length === 0 ? (
        <div className={styles.emptyBox}>
          <History size={38} color={theme.colors.textMuted} aria-hidden="true" />
          <h2 className={styles.emptyTitle}>NESSUN EPISODIO IN CRONOLOGIA</h2>
          <p className={styles.emptyDesc}>
            GLI EPISODI RIPRODOTTI VERRANNO ELENCATI QUI AUTOMATICAMENTE.
          </p>
        </div>
      ) : (
        <div className={styles.scrollArea}>
          <div className={styles.listContainer}>
            {history.map((item) => {
              const selected = isItemSelected(item);
              const progress = Math.min(100, item.progressPercent || 0);
              const isDone = item.isCompleted || progress >= 90;

              return (
                <div
                  key={getHistoryItemKey(item)}
                  className={styles.rowCard}
                  style={
                    selected
                      ? {
                          borderColor: theme.colors.primary,
                          background: `${theme.colors.primary}16`,
                        }
                      : undefined
                  }
                  onClick={(e) => {
                    if (isSelectionMode || e.ctrlKey || e.metaKey || e.shiftKey) {
                      toggleSelection(item);
                    } else {
                      navigate({
                        name: 'anime',
                        animeId: item.animeId,
                        title: item.title,
                      });
                    }
                  }}
                >
                  <button
                    type="button"
                    className={styles.checkboxBtn}
                    style={
                      selected
                        ? {
                            background: theme.colors.primary,
                            borderColor: theme.colors.primary,
                            color: primaryContrast,
                          }
                        : undefined
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSelection(item);
                    }}
                    aria-label={
                      selected
                        ? `DESELEZIONA ${item.title.toUpperCase()} EP ${item.episodeNumber}`
                        : `SELEZIONA ${item.title.toUpperCase()} EP ${item.episodeNumber}`
                    }
                  >
                    {selected && <Check size={13} strokeWidth={3} aria-hidden="true" />}
                  </button>

                  <div className={styles.thumbWrap}>
                    {item.thumbnail ? (
                      <img
                        src={item.thumbnail}
                        alt={item.title}
                        loading="lazy"
                        className={styles.thumbImg}
                      />
                    ) : (
                      <div className={styles.thumbFallback}>
                        <Film size={20} aria-hidden="true" />
                      </div>
                    )}
                    <div className={styles.progressTrack}>
                      <div
                        className={styles.progressFill}
                        style={{
                          width: `${progress}%`,
                          background: isDone ? theme.colors.success : theme.colors.primary,
                        }}
                      />
                    </div>
                  </div>

                  <div className={styles.rowContent}>
                    <h2 className={styles.rowTitle}>{item.title}</h2>
                    <div className={styles.rowMeta}>
                      <span>EPISODIO {item.episodeNumber}</span>
                      <span>• {progress}%</span>
                      {isDone && (
                        <span
                          className={styles.doneBadge}
                          style={{
                            background: 'rgba(16, 185, 129, 0.2)',
                            color: theme.colors.success,
                          }}
                        >
                          COMPLETATO
                        </span>
                      )}
                      {item.updatedAt && <span>• {formatWatchedAt(item.updatedAt)}</span>}
                    </div>
                  </div>

                  {!isSelectionMode && (
                    <div className={styles.rowActions}>
                      <button
                        type="button"
                        className={styles.iconBtn}
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate({
                            name: 'player',
                            episodeId: item.episodeId,
                            animeId: item.animeId,
                            episodeNumber: item.episodeNumber,
                            animeTitle: item.title,
                            episodeDataId: item.dataId,
                            serverId: item.serverId,
                            thumbnail: item.thumbnail,
                          });
                        }}
                        title={`RIPRENDI EPISODIO ${item.episodeNumber}`}
                        aria-label={`RIPRENDI ${item.title.toUpperCase()} EP ${item.episodeNumber}`}
                      >
                        <Play size={14} fill="currentColor" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        className={`${styles.iconBtn} ${styles.deleteBtn}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setItemToDelete(item);
                        }}
                        title="ELIMINA DALLA CRONOLOGIA"
                        aria-label={`ELIMINA ${item.title.toUpperCase()} EP ${item.episodeNumber}`}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <ConfirmModal
        visible={Boolean(itemToDelete)}
        title="RIMUOVI DALLA CRONOLOGIA"
        message={
          itemToDelete
            ? `VUOI RIMUOVERE "${itemToDelete.title.toUpperCase()}" (EPISODIO ${itemToDelete.episodeNumber}) DALLA CRONOLOGIA?`
            : ''
        }
        variant="danger"
        confirmText="RIMUOVI"
        cancelText="ANNULLA"
        onConfirm={() => {
          if (itemToDelete) {
            AppStorage.removeWatchHistoryItem(
              itemToDelete.animeId,
              itemToDelete.episodeId,
              itemToDelete.episodeNumber
            );
            loadHistory();
          }
          setItemToDelete(null);
        }}
        onCancel={() => setItemToDelete(null)}
      />

      <ConfirmModal
        visible={confirmDeleteSelectedOpen}
        title="RIMUOVI SELEZIONATI"
        message={`VUOI RIMUOVERE ${selectedItems.length} ELEMENTI SELEZIONATI DALLA CRONOLOGIA?`}
        variant="danger"
        confirmText="RIMUOVI"
        cancelText="ANNULLA"
        onConfirm={() => {
          if (selectedItems.length > 0) {
            AppStorage.removeWatchHistoryItems(
              selectedItems.map((i) => ({
                animeId: i.animeId,
                episodeId: i.episodeId,
                episodeNumber: i.episodeNumber,
              }))
            );
          }
          clearSelection();
          setConfirmDeleteSelectedOpen(false);
          loadHistory();
        }}
        onCancel={() => setConfirmDeleteSelectedOpen(false)}
      />

      <ConfirmModal
        visible={confirmClearAllOpen}
        title="SVUOTA CRONOLOGIA"
        message="VUOI CANCELLARE TUTTA LA CRONOLOGIA DI VISIONE?"
        variant="danger"
        confirmText="SVUOTA"
        cancelText="ANNULLA"
        onConfirm={() => {
          AppStorage.clearWatchHistory();
          clearSelection();
          setConfirmClearAllOpen(false);
          loadHistory();
        }}
        onCancel={() => setConfirmClearAllOpen(false)}
      />
    </div>
  );
};
