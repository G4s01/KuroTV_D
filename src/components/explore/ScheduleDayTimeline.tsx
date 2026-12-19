import React from 'react';
import { CheckCircle2, ChevronRight, Clock, Film, PauseCircle } from 'lucide-react';
import { useTheme } from '@/theme';
import type { ScheduleItem } from '@/types';
import {
  getScheduleItemStatusLabel,
  groupScheduleItemsByTime,
} from './schedule-utils';
import styles from './explore.module.css';

export interface ScheduleDayTimelineProps {
  dayId: string;
  items: ScheduleItem[];
  isToday: boolean;
  onOpenAnime: (animeId: string, title?: string) => void;
}

export const ScheduleDayTimeline: React.FC<ScheduleDayTimelineProps> = ({
  dayId,
  items,
  isToday,
  onOpenAnime,
}) => {
  const { theme } = useTheme();
  const slots = React.useMemo(
    () => groupScheduleItemsByTime(items, isToday),
    [items, isToday]
  );

  return (
    <div className={styles.timeline} role="list" aria-label="TIMELINE ORARIA">
      {slots.map((slot, slotIdx) => {
        const isLast = slotIdx === slots.length - 1;
        const isTbd = slot.minutes === null;

        const badgeStyle: React.CSSProperties = slot.isNext
          ? {
              borderColor: theme.colors.primary,
              color: theme.colors.primary,
              background: `${theme.colors.primary}18`,
            }
          : slot.allDone
            ? {
                borderColor: theme.colors.success,
                color: theme.colors.success,
                background: 'rgba(16, 185, 129, 0.12)',
              }
            : slot.allPaused
              ? {
                  borderColor: theme.colors.warning,
                  color: theme.colors.warning,
                  background: 'rgba(245, 158, 11, 0.12)',
                }
              : {
                  borderColor: theme.colors.border,
                  color: isTbd ? theme.colors.textMuted : theme.colors.text,
                  background: theme.colors.card,
                };

        const trackColor = slot.isNext
          ? theme.colors.primary
          : slot.allDone
            ? theme.colors.success
            : theme.colors.border;

        return (
          <div
            key={`${dayId}-slot-${slot.key}`}
            className={styles.timeSlotRow}
            role="listitem"
          >
            <div className={styles.timeRail}>
              <div className={styles.timeBadge} style={badgeStyle}>
                <span className={styles.timeBadgeText}>
                  {isTbd ? 'N/D' : slot.timeLabel}
                </span>
                {slot.isNext && (
                  <span
                    className={styles.nextSlotDot}
                    style={{ background: theme.colors.primary }}
                    aria-hidden="true"
                  />
                )}
              </div>
              {slot.items.length > 1 && (
                <span className={styles.slotCount}>
                  {slot.items.length} TITOLI
                </span>
              )}
              {!isLast && (
                <div
                  className={styles.timelineTrack}
                  style={{ background: trackColor }}
                  aria-hidden="true"
                />
              )}
            </div>

            <div className={styles.slotCardsGrid}>
              {slot.items.map((item, idx) => {
                const isDone = Boolean(item.isDone);
                const isPause = Boolean(item.isPause);
                const isNextItem = slot.isNext && !isDone && !isPause;
                const statusLabel = getScheduleItemStatusLabel(item, isNextItem);

                const statusStyle: React.CSSProperties = isDone
                  ? {
                      background: 'rgba(16, 185, 129, 0.14)',
                      color: theme.colors.success,
                      borderColor: theme.colors.success,
                    }
                  : isPause
                    ? {
                        background: 'rgba(245, 158, 11, 0.14)',
                        color: theme.colors.warning,
                        borderColor: theme.colors.warning,
                      }
                    : isNextItem
                      ? {
                          background: `${theme.colors.primary}1A`,
                          color: theme.colors.primary,
                          borderColor: theme.colors.primary,
                        }
                      : {
                          background: theme.colors.card,
                          color: theme.colors.textSecondary,
                          borderColor: theme.colors.border,
                        };

                return (
                  <button
                    key={`${dayId}-${slot.key}-${item.id}-${idx}`}
                    type="button"
                    className={styles.scheduleCard}
                    onClick={() => onOpenAnime(item.id, item.title)}
                    aria-label={`${item.title}${item.episode ? `, ${item.episode}` : ''}${slot.minutes !== null ? `, alle ${slot.timeLabel}` : ''}`}
                  >
                    <div className={styles.cardPosterWrap}>
                      {item.poster ? (
                        <img
                          src={item.poster}
                          alt=""
                          loading="lazy"
                          className={styles.cardPoster}
                        />
                      ) : (
                        <div className={styles.cardPosterFallback} aria-hidden="true">
                          <Film size={18} />
                        </div>
                      )}
                    </div>

                    <div className={styles.cardBody}>
                      <span className={styles.cardTitle}>{item.title}</span>
                      {item.japaneseTitle && (
                        <span className={styles.cardJTitle}>{item.japaneseTitle}</span>
                      )}
                      <div className={styles.cardMetaRow}>
                        {item.episode && (
                          <span className={styles.episodePill}>
                            {item.episode.toUpperCase()}
                          </span>
                        )}
                        <span className={styles.statusPill} style={statusStyle}>
                          {isDone ? (
                            <CheckCircle2 size={11} aria-hidden="true" />
                          ) : isPause ? (
                            <PauseCircle size={11} aria-hidden="true" />
                          ) : (
                            <Clock size={11} aria-hidden="true" />
                          )}
                          <span>{statusLabel}</span>
                        </span>
                      </div>
                    </div>

                    <ChevronRight
                      size={16}
                      className={styles.cardChevron}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};
