import React from 'react';
import { Layers, X } from 'lucide-react';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './BatchBottomSheet.module.css';

export interface EpisodeBatch {
  id: string;
  label: string;
  start: number;
  end: number;
  startIndex?: number;
  endIndex?: number;
}

export interface BatchBottomSheetProps {
  isVisible: boolean;
  onClose: () => void;
  batches: EpisodeBatch[];
  currentBatchId: string;
  onSelectBatch: (batch: EpisodeBatch) => void;
}

export const BatchBottomSheet: React.FC<BatchBottomSheetProps> = ({
  isVisible,
  onClose,
  batches,
  currentBatchId,
  onSelectBatch,
}) => {
  const { theme } = useTheme();
  const dialogRef = React.useRef<HTMLDialogElement>(null);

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

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-label="INTERVALLO PUNTATE"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onClose();
        }
      }}
    >
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <Layers size={18} style={{ color: theme.colors.primary }} aria-hidden="true" />
          <h2 className={styles.title}>INTERVALLO PUNTATE</h2>
        </div>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          aria-label="CHIUDI INTERVALLI"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className={styles.grid}>
        {batches.map((batch) => {
          const isSelected = batch.id === currentBatchId;
          return (
            <button
              key={batch.id}
              type="button"
              className={styles.batchBtn}
              style={
                isSelected
                  ? {
                      backgroundColor: theme.colors.primary,
                      borderColor: theme.colors.primary,
                      color: primaryContrast,
                    }
                  : undefined
              }
              onClick={() => {
                onSelectBatch(batch);
                onClose();
              }}
              aria-pressed={isSelected}
            >
              {batch.label}
            </button>
          );
        })}
      </div>
    </dialog>
  );
};
