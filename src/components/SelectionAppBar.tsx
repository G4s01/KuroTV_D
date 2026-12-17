import React from 'react';
import { CheckCheck, Trash2, X } from 'lucide-react';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './SelectionAppBar.module.css';

export interface SelectionAppBarProps {
  title: string;
  totalCount: number;
  showCountBadge?: boolean;
  selectedCount: number;
  isAllSelected: boolean;
  onCancelSelection: () => void;
  onToggleSelectAll: () => void;
  onTrashPress?: () => void;
  showNormalTrash?: boolean;
  normalTrashLabel?: string;
  selectionTrashLabel?: string;
  rightActions?: React.ReactNode;
}

export const SelectionAppBar = React.memo<SelectionAppBarProps>(
  function SelectionAppBar({
    title,
    totalCount,
    showCountBadge = true,
    selectedCount,
    isAllSelected,
    onCancelSelection,
    onToggleSelectAll,
    onTrashPress,
    showNormalTrash = false,
    normalTrashLabel = 'SVUOTA',
    selectionTrashLabel = 'RIMUOVI SELEZIONATI',
    rightActions,
  }) {
    const { theme } = useTheme();
    const isSelectionMode = selectedCount > 0;

    if (isSelectionMode) {
      return (
        <header className={styles.appBar}>
          <div className={styles.leftGroup}>
            <button
              type="button"
              className={styles.circleBtn}
              onClick={onCancelSelection}
              aria-label="ANNULLA SELEZIONE"
              title="ANNULLA SELEZIONE"
            >
              <X size={18} aria-hidden="true" />
            </button>
            <h1 className={styles.title}>
              {selectedCount === 1
                ? '1 SELEZIONATO'
                : `${selectedCount} SELEZIONATI`}
            </h1>
          </div>

          <div className={styles.actionsRow}>
            <button
              type="button"
              className={styles.circleBtn}
              style={
                isAllSelected
                  ? {
                      borderColor: theme.colors.primary,
                      background: `${theme.colors.primary}22`,
                      color: theme.colors.primary,
                    }
                  : undefined
              }
              onClick={onToggleSelectAll}
              aria-label={isAllSelected ? 'DESELEZIONA TUTTI' : 'SELEZIONA TUTTI'}
              title={isAllSelected ? 'DESELEZIONA TUTTI' : 'SELEZIONA TUTTI'}
            >
              <CheckCheck size={18} aria-hidden="true" />
            </button>

            {onTrashPress && (
              <button
                type="button"
                className={styles.dangerCircleBtn}
                onClick={onTrashPress}
                aria-label={selectionTrashLabel}
                title={selectionTrashLabel}
              >
                <Trash2 size={18} aria-hidden="true" />
              </button>
            )}
          </div>
        </header>
      );
    }

    return (
      <header className={styles.appBar}>
        <div className={styles.leftGroup}>
          <h1 className={styles.title}>{title}</h1>
          {showCountBadge && (
            <span
              className={styles.countBadge}
              style={{
                background: theme.colors.primary,
                color: getContrastTextColor(theme.colors.primary),
              }}
            >
              {totalCount}
            </span>
          )}
        </div>

        <div className={styles.actionsRow}>
          {rightActions}
          {showNormalTrash && onTrashPress && totalCount > 0 && (
            <button
              type="button"
              className={styles.actionPill}
              onClick={onTrashPress}
              aria-label={normalTrashLabel}
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>{normalTrashLabel}</span>
            </button>
          )}
        </div>
      </header>
    );
  }
);
