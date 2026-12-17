import React from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Download,
  Layers,
  Minus,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { EpisodeBatch } from '@/components/BatchBottomSheet';
import { getContrastTextColor, useTheme } from '@/theme';
import type { Episode } from '@/types';
import styles from './DownloadOptionsSheet.module.css';

type DownloadMenuStep = 'menu' | 'batch' | 'range';

export interface DownloadOptionsSheetProps {
  isVisible: boolean;
  onClose: () => void;
  episodes: Episode[];
  batches: EpisodeBatch[];
  currentBatchId: string;
  onDownloadAll: () => void;
  onDownloadBatches: (selectedBatches: EpisodeBatch[]) => void;
  onDownloadRange: (startEpisode: number, endEpisode: number) => void;
}

export const DownloadOptionsSheet: React.FC<DownloadOptionsSheetProps> = ({
  isVisible,
  onClose,
  episodes,
  batches,
  currentBatchId,
  onDownloadAll,
  onDownloadBatches,
  onDownloadRange,
}) => {
  const { theme } = useTheme();
  const dialogRef = React.useRef<HTMLDialogElement>(null);

  const [step, setStep] = React.useState<DownloadMenuStep>('menu');
  const [selectedBatchIds, setSelectedBatchIds] = React.useState<Set<string>>(
    () => new Set()
  );

  const { minEpisode, maxEpisode, totalEpisodesCount } = React.useMemo(() => {
    if (episodes.length > 0) {
      let minVal = Infinity;
      let maxVal = -Infinity;
      for (const ep of episodes) {
        if (ep.number < minVal) minVal = ep.number;
        if (ep.number > maxVal) maxVal = ep.number;
      }
      if (Number.isFinite(minVal) && Number.isFinite(maxVal)) {
        return {
          minEpisode: minVal,
          maxEpisode: maxVal,
          totalEpisodesCount: episodes.length,
        };
      }
    }
    if (batches.length > 0) {
      let minVal = Infinity;
      let maxVal = -Infinity;
      for (const b of batches) {
        if (b.start < minVal) minVal = b.start;
        if (b.end > maxVal) maxVal = b.end;
      }
      return {
        minEpisode: minVal,
        maxEpisode: maxVal,
        totalEpisodesCount: Math.max(0, maxVal - minVal + 1),
      };
    }
    return { minEpisode: 1, maxEpisode: 1, totalEpisodesCount: 0 };
  }, [episodes, batches]);

  const [startText, setStartText] = React.useState(String(minEpisode));
  const [endText, setEndText] = React.useState(String(maxEpisode));

  React.useEffect(() => {
    if (isVisible) {
      setStep('menu');
      const initialSet = new Set<string>();
      if (batches.some((b) => b.id === currentBatchId)) {
        initialSet.add(currentBatchId);
      } else if (batches.length > 0) {
        initialSet.add(batches[0].id);
      }
      setSelectedBatchIds(initialSet);
      setStartText(String(minEpisode));
      setEndText(String(maxEpisode));
    }
  }, [isVisible, batches, currentBatchId, minEpisode, maxEpisode]);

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

  const clampEpisode = (val: number) =>
    Math.max(minEpisode, Math.min(maxEpisode, val));

  const parsedStart = clampEpisode(Number.parseInt(startText, 10) || minEpisode);
  const parsedEnd = clampEpisode(Number.parseInt(endText, 10) || maxEpisode);
  const effectiveStart = Math.min(parsedStart, parsedEnd);
  const effectiveEnd = Math.max(parsedStart, parsedEnd);

  const selectedRangeCount =
    totalEpisodesCount === 0
      ? 0
      : episodes.length > 0
      ? episodes.filter(
          (ep) => ep.number >= effectiveStart && ep.number <= effectiveEnd
        ).length
      : Math.max(0, effectiveEnd - effectiveStart + 1);

  const selectedBatches = batches.filter((b) => selectedBatchIds.has(b.id));
  const selectedBatchEpisodesCount =
    selectedBatches.length === 0
      ? 0
      : episodes.length > 0
      ? episodes.filter((ep) =>
          selectedBatches.some((b) => ep.number >= b.start && ep.number <= b.end)
        ).length
      : selectedBatches.reduce(
          (sum, b) => sum + Math.max(0, b.end - b.start + 1),
          0
        );

  const getBatchCount = (batch: EpisodeBatch) => {
    if (episodes.length > 0) {
      return episodes.filter(
        (ep) => ep.number >= batch.start && ep.number <= batch.end
      ).length;
    }
    return Math.max(0, batch.end - batch.start + 1);
  };

  const toggleBatch = (batchId: string) => {
    setSelectedBatchIds((prev) => {
      const next = new Set(prev);
      if (next.has(batchId)) {
        next.delete(batchId);
      } else {
        next.add(batchId);
      }
      return next;
    });
  };

  const toggleAllBatches = () => {
    setSelectedBatchIds((prev) =>
      prev.size === batches.length ? new Set() : new Set(batches.map((b) => b.id))
    );
  };

  const primaryContrast = getContrastTextColor(theme.colors.primary);

  const stepTitle =
    step === 'batch'
      ? 'SCARICA PER BATCH'
      : step === 'range'
      ? 'INTERVALLO PERSONALIZZATO'
      : 'SCARICA EPISODI';

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-label={stepTitle}
      onCancel={(e) => {
        e.preventDefault();
        if (step !== 'menu') {
          setStep('menu');
        } else {
          onClose();
        }
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          {step !== 'menu' ? (
            <button
              type="button"
              className={styles.backBtn}
              onClick={() => setStep('menu')}
              aria-label="INDIETRO"
            >
              <ArrowLeft size={16} aria-hidden="true" />
            </button>
          ) : (
            <Download
              size={18}
              style={{ color: theme.colors.primary }}
              aria-hidden="true"
            />
          )}
          <h2 className={styles.title}>{stepTitle}</h2>
        </div>

        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          aria-label="CHIUDI OPZIONI DOWNLOAD"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className={styles.body}>
        {step === 'menu' && (
          <>
            <button
              type="button"
              className={styles.menuOptionBtn}
              onClick={() => {
                onDownloadAll();
                onClose();
              }}
              disabled={totalEpisodesCount === 0}
              data-testid="dl-option-all"
            >
              <div className={styles.menuOptionLeft}>
                <Download
                  size={18}
                  style={{ color: theme.colors.primary }}
                  aria-hidden="true"
                />
                <div>
                  <span className={styles.menuOptionTitle}>
                    SCARICA TUTTI ({totalEpisodesCount})
                  </span>
                  <span className={styles.menuOptionSub}>
                    AGGIUNGE L&apos;INTERA SERIE ALLA CODA FIFO OFFLINE
                  </span>
                </div>
              </div>
              <ChevronRight size={16} aria-hidden="true" />
            </button>

            {batches.length > 0 && (
              <button
                type="button"
                className={styles.menuOptionBtn}
                onClick={() => setStep('batch')}
                data-testid="dl-option-batch"
              >
                <div className={styles.menuOptionLeft}>
                  <Layers
                    size={18}
                    style={{ color: theme.colors.primary }}
                    aria-hidden="true"
                  />
                  <div>
                    <span className={styles.menuOptionTitle}>
                      SCARICA PER BATCH ({batches.length})
                    </span>
                    <span className={styles.menuOptionSub}>
                      SELEZIONA UNO O PIÙ INTERVALLI DI PUNTATE
                    </span>
                  </div>
                </div>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              className={styles.menuOptionBtn}
              onClick={() => setStep('range')}
              disabled={totalEpisodesCount === 0}
              data-testid="dl-option-range"
            >
              <div className={styles.menuOptionLeft}>
                <SlidersHorizontal
                  size={18}
                  style={{ color: theme.colors.primary }}
                  aria-hidden="true"
                />
                <div>
                  <span className={styles.menuOptionTitle}>
                    INTERVALLO PERSONALIZZATO
                  </span>
                  <span className={styles.menuOptionSub}>
                    SCEGLI EPISODIO INIZIALE E FINALE ({minEpisode}-{maxEpisode})
                  </span>
                </div>
              </div>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </>
        )}

        {step === 'batch' && (
          <>
            <div className={styles.batchHeaderRow}>
              <span className={styles.rangeLabel}>
                SELEZIONATI: {selectedBatchIds.size} / {batches.length}
              </span>
              <button
                type="button"
                className={styles.selectAllBtn}
                onClick={toggleAllBatches}
              >
                {selectedBatchIds.size === batches.length
                  ? 'DESELEZIONA TUTTI'
                  : 'SELEZIONA TUTTI'}
              </button>
            </div>

            <div className={styles.batchGrid}>
              {batches.map((batch) => {
                const selected = selectedBatchIds.has(batch.id);
                return (
                  <button
                    key={batch.id}
                    type="button"
                    className={styles.batchChip}
                    style={
                      selected
                        ? {
                            backgroundColor: theme.colors.primary,
                            borderColor: theme.colors.primary,
                            color: primaryContrast,
                          }
                        : undefined
                    }
                    onClick={() => toggleBatch(batch.id)}
                    aria-pressed={selected}
                  >
                    <span className={styles.batchChipLabel}>{batch.label}</span>
                    <span className={styles.batchChipCount}>
                      {getBatchCount(batch)} EP.
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className={styles.confirmBtn}
              style={{
                backgroundColor: theme.colors.primary,
                color: primaryContrast,
              }}
              disabled={selectedBatchEpisodesCount === 0}
              onClick={() => {
                onDownloadBatches(selectedBatches);
                onClose();
              }}
              data-testid="dl-confirm-batch"
            >
              <Download size={15} aria-hidden="true" />
              <span>SCARICA {selectedBatchEpisodesCount} EPISODI</span>
            </button>
          </>
        )}

        {step === 'range' && (
          <>
            <div className={styles.rangeRow}>
              <div className={styles.rangeField}>
                <label className={styles.rangeLabel} htmlFor="dl-range-start">
                  DA EPISODIO
                </label>
                <div className={styles.stepperRow}>
                  <button
                    type="button"
                    className={styles.stepBtn}
                    onClick={() =>
                      setStartText(String(clampEpisode(parsedStart - 1)))
                    }
                    aria-label="DECREMENTA INIZIO"
                  >
                    <Minus size={14} aria-hidden="true" />
                  </button>
                  <input
                    id="dl-range-start"
                    type="number"
                    min={minEpisode}
                    max={maxEpisode}
                    className={styles.rangeInput}
                    value={startText}
                    onChange={(e) => setStartText(e.target.value)}
                  />
                  <button
                    type="button"
                    className={styles.stepBtn}
                    onClick={() =>
                      setStartText(String(clampEpisode(parsedStart + 1)))
                    }
                    aria-label="INCREMENTA INIZIO"
                  >
                    <Plus size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className={styles.rangeField}>
                <label className={styles.rangeLabel} htmlFor="dl-range-end">
                  A EPISODIO
                </label>
                <div className={styles.stepperRow}>
                  <button
                    type="button"
                    className={styles.stepBtn}
                    onClick={() => setEndText(String(clampEpisode(parsedEnd - 1)))}
                    aria-label="DECREMENTA FINE"
                  >
                    <Minus size={14} aria-hidden="true" />
                  </button>
                  <input
                    id="dl-range-end"
                    type="number"
                    min={minEpisode}
                    max={maxEpisode}
                    className={styles.rangeInput}
                    value={endText}
                    onChange={(e) => setEndText(e.target.value)}
                  />
                  <button
                    type="button"
                    className={styles.stepBtn}
                    onClick={() => setEndText(String(clampEpisode(parsedEnd + 1)))}
                    aria-label="INCREMENTA FINE"
                  >
                    <Plus size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            <p className={styles.summaryHint}>
              EP. {effectiveStart} - EP. {effectiveEnd} • {selectedRangeCount}{' '}
              {selectedRangeCount === 1 ? 'EPISODIO' : 'EPISODI'}
            </p>

            <button
              type="button"
              className={styles.confirmBtn}
              style={{
                backgroundColor: theme.colors.primary,
                color: primaryContrast,
              }}
              disabled={selectedRangeCount === 0}
              onClick={() => {
                onDownloadRange(effectiveStart, effectiveEnd);
                onClose();
              }}
              data-testid="dl-confirm-range"
            >
              <Download size={15} aria-hidden="true" />
              <span>SCARICA INTERVALLO ({selectedRangeCount})</span>
            </button>
          </>
        )}
      </div>
    </dialog>
  );
};
