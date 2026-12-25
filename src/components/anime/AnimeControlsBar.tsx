import React from 'react';
import {
  ChevronDown,
  Download,
  LayoutGrid,
  List,
  MessageSquare,
} from 'lucide-react';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './anime.module.css';

export interface AnimeControlsBarProps {
  totalEpisodes: number;
  hasBatches: boolean;
  currentBatchLabel: string;
  viewMode: 'grid' | 'list';
  onOpenBatches: () => void;
  onChangeViewMode: (mode: 'grid' | 'list') => void;
  onDownloadSeries?: () => void;
  onOpenComments?: () => void;
}

export const AnimeControlsBar: React.FC<AnimeControlsBarProps> = ({
  totalEpisodes,
  hasBatches,
  currentBatchLabel,
  viewMode,
  onOpenBatches,
  onChangeViewMode,
  onDownloadSeries,
  onOpenComments,
}) => {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  return (
    <div className={styles.controlsBar}>
      <h2 className={styles.sectionHeading}>PUNTATE ({totalEpisodes})</h2>

      <div className={styles.controlsRight}>
        {onOpenComments && (
          <button
            type="button"
            className={styles.downloadSeriesBtn}
            onClick={onOpenComments}
            data-testid="anime-series-comments-btn"
          >
            <MessageSquare size={14} aria-hidden="true" />
            <span>COMMENTI</span>
          </button>
        )}

        {onDownloadSeries && (
          <button
            type="button"
            className={styles.downloadSeriesBtn}
            onClick={onDownloadSeries}
            data-testid="anime-series-download-btn"
          >
            <Download size={14} aria-hidden="true" />
            <span>SCARICA</span>
          </button>
        )}

        {hasBatches && (
          <button
            type="button"
            className={styles.batchPill}
            onClick={onOpenBatches}
            data-testid="anime-batch-button"
          >
            <span>{currentBatchLabel}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </button>
        )}

        <div className={styles.viewSwitcher} role="group" aria-label="VISTA EPISODI">
          <button
            type="button"
            className={styles.viewBtn}
            style={
              viewMode === 'grid'
                ? { backgroundColor: theme.colors.primary, color: primaryContrast }
                : undefined
            }
            onClick={() => onChangeViewMode('grid')}
            aria-label="VISTA A GRIGLIA"
            aria-pressed={viewMode === 'grid'}
          >
            <LayoutGrid size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.viewBtn}
            style={
              viewMode === 'list'
                ? { backgroundColor: theme.colors.primary, color: primaryContrast }
                : undefined
            }
            onClick={() => onChangeViewMode('list')}
            aria-label="VISTA A LISTA"
            aria-pressed={viewMode === 'list'}
          >
            <List size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
