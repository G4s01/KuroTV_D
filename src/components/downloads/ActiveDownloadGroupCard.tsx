import React from 'react';
import { ChevronDown, ChevronRight, XCircle } from 'lucide-react';
import { formatBytes, type DownloadItem } from '@/services/downloads';
import { useTheme } from '@/theme';
import { ActiveDownloadCard } from './ActiveDownloadCard';
import styles from './downloads.module.css';

export interface ActiveAnimeDownloadGroup {
  animeId: string;
  animeTitle: string;
  animeThumbnail: string;
  items: DownloadItem[];
  hasDownloading: boolean;
  primaryStatusPriority: number;
  earliestCreatedAt: number;
}

export interface ActiveDownloadGroupCardProps {
  group: ActiveAnimeDownloadGroup;
  hasMultipleSeries: boolean;
  isSeriesExpanded: boolean;
  onToggleSeriesExpand: (animeId: string) => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onCancel: (id: string) => void;
  onCancelGroup: (group: ActiveAnimeDownloadGroup) => void;
}

export const ActiveDownloadGroupCard: React.FC<ActiveDownloadGroupCardProps> =
  React.memo(function ActiveDownloadGroupCard({
    group,
    hasMultipleSeries,
    isSeriesExpanded,
    onToggleSeriesExpand,
    onPause,
    onResume,
    onCancel,
    onCancelGroup,
  }) {
    const { theme } = useTheme();
    const [isQueueExpanded, setIsQueueExpanded] = React.useState(false);

    const leadItem = group.items[0];
    if (!leadItem) return null;

    const remainingItems = group.items.length > 1 ? group.items.slice(1) : [];
    const shouldShowBody = !hasMultipleSeries || isSeriesExpanded;

    const knownSizeItems = group.items.filter((i) => i.totalBytes > 0);
    const totalKnownBytes = knownSizeItems.reduce(
      (sum, i) => sum + i.totalBytes,
      0
    );
    const sizeSummarySuffix =
      knownSizeItems.length > 0
        ? knownSizeItems.length === group.items.length
          ? ` • ~${formatBytes(totalKnownBytes)}`
          : ` • ${formatBytes(totalKnownBytes)} (${knownSizeItems.length}/${group.items.length})`
        : '';

    const statusSummary = group.hasDownloading
      ? `IN CORSO EP. ${leadItem.episodeNumber} (${leadItem.progress}%) • ${group.items.length} EP.${sizeSummarySuffix}`
      : `${group.items.length} ${
          group.items.length === 1 ? 'EPISODIO' : 'EPISODI'
        } IN CODA/PAUSA${sizeSummarySuffix}`;

    return (
      <div
        className={styles.activeGroupBox}
        style={
          group.hasDownloading ? { borderColor: theme.colors.primary } : undefined
        }
        data-testid={`active-group-${group.animeId}`}
      >
        <div className={styles.seriesAccordionHeader}>
          <button
            type="button"
            className={styles.seriesAccordionToggle}
            onClick={() => onToggleSeriesExpand(group.animeId)}
            aria-expanded={shouldShowBody}
          >
            {group.animeThumbnail ? (
              <img
                src={group.animeThumbnail}
                alt=""
                className={styles.seriesMiniPoster}
                aria-hidden="true"
              />
            ) : null}
            <div style={{ minWidth: 0, flex: 1 }}>
              <span className={styles.activeTitle}>
                {group.animeTitle.toUpperCase()}
              </span>
              <span className={styles.seriesSummaryText}>{statusSummary}</span>
            </div>
            {hasMultipleSeries &&
              (shouldShowBody ? (
                <ChevronDown size={16} aria-hidden="true" />
              ) : (
                <ChevronRight size={16} aria-hidden="true" />
              ))}
          </button>

          <button
            type="button"
            className={styles.deleteBtn}
            onClick={() => onCancelGroup(group)}
            title={`ANNULLA DOWNLOAD DI ${group.animeTitle}`}
            aria-label={`ANNULLA DOWNLOAD DI ${group.animeTitle}`}
            data-testid={`cancel-group-${group.animeId}`}
          >
            <XCircle size={16} aria-hidden="true" />
          </button>
        </div>

        {shouldShowBody && (
          <div className={styles.activeGroupItems}>
            <ActiveDownloadCard
              item={leadItem}
              onPause={onPause}
              onResume={onResume}
              onCancel={onCancel}
            />

            {remainingItems.length > 0 && (
              <>
                {remainingItems.length > 2 && !isQueueExpanded ? (
                  <>
                    <ActiveDownloadCard
                      item={remainingItems[0]}
                      onPause={onPause}
                      onResume={onResume}
                      onCancel={onCancel}
                    />
                    <button
                      type="button"
                      className={styles.queueCollapseToggle}
                      onClick={() => setIsQueueExpanded(true)}
                    >
                      MOSTRA ALTRI {remainingItems.length - 1} IN CODA
                    </button>
                  </>
                ) : (
                  <>
                    {remainingItems.map((item) => (
                      <ActiveDownloadCard
                        key={item.id}
                        item={item}
                        onPause={onPause}
                        onResume={onResume}
                        onCancel={onCancel}
                      />
                    ))}
                    {remainingItems.length > 2 && (
                      <button
                        type="button"
                        className={styles.queueCollapseToggle}
                        onClick={() => setIsQueueExpanded(false)}
                      >
                        COMPRIMI CODA
                      </button>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>
    );
  });
