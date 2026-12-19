import React from 'react';
import { Calendar, CheckCircle2, Film, PauseCircle } from 'lucide-react';
import { useTheme } from '@/theme';
import type { ScheduleDay } from '@/types';
import {
  formatDayTabParts,
  groupScheduleItemsByTime,
} from './schedule-utils';
import styles from './explore.module.css';

export interface ScheduleWeekGridProps {
  days: ScheduleDay[];
  onSelectDay: (dayId: string) => void;
  onOpenAnime: (animeId: string, title?: string) => void;
}

export const ScheduleWeekGrid: React.FC<ScheduleWeekGridProps> = ({
  days,
  onSelectDay,
  onOpenAnime,
}) => {
  const { theme } = useTheme();

  return (
    <div className={styles.weekGridScroll} aria-label="VISTA SETTIMANALE">
      <div
        className={styles.weekGrid}
        style={{
          gridTemplateColumns: `repeat(${Math.max(days.length, 1)}, minmax(220px, 1fr))`,
        }}
      >
        {days.map((day) => {
          const { abbr, dateNum } = formatDayTabParts(day);
          const slots = groupScheduleItemsByTime(day.items, day.isToday);

          return (
            <section
              key={`week-col-${day.dayId}`}
              className={styles.weekColumn}
              style={
                day.isToday
                  ? { borderColor: theme.colors.primary }
                  : undefined
              }
              aria-label={`${day.dayName}${day.dayLabel ? ` ${day.dayLabel}` : ''}`}
            >
              <button
                type="button"
                className={styles.weekColHeader}
                onClick={() => onSelectDay(day.dayId)}
                title={`APRI ${day.dayName.toUpperCase()} IN VISTA GIORNALIERA`}
              >
                <div className={styles.weekColTitleGroup}>
                  <span className={styles.weekColDayName}>
                    {day.dayName.toUpperCase()}
                  </span>
                  <span className={styles.weekColDate}>
                    {day.dayLabel ? day.dayLabel.toUpperCase() : dateNum || abbr}
                  </span>
                </div>
                <div className={styles.weekColRight}>
                  {day.isToday && (
                    <span
                      className={styles.weekTodayBadge}
                      style={{
                        background: `${theme.colors.primary}22`,
                        color: theme.colors.primary,
                        borderColor: theme.colors.primary,
                      }}
                    >
                      OGGI
                    </span>
                  )}
                  <span className={styles.weekColCount}>{day.count}</span>
                </div>
              </button>

              <div className={styles.weekColBody}>
                {slots.length === 0 ? (
                  <div className={styles.weekEmpty}>
                    <Calendar size={16} aria-hidden="true" />
                    <span>NESSUNA USCITA</span>
                  </div>
                ) : (
                  slots.map((slot) => (
                    <div
                      key={`week-${day.dayId}-${slot.key}`}
                      className={styles.weekTimeGroup}
                    >
                      <div className={styles.weekTimeHeader}>
                        <span
                          className={styles.weekTimeLabel}
                          style={
                            slot.isNext
                              ? { color: theme.colors.primary }
                              : slot.allDone
                                ? { color: theme.colors.success }
                                : slot.allPaused
                                  ? { color: theme.colors.warning }
                                  : undefined
                          }
                        >
                          {slot.minutes === null ? 'ORARIO N/D' : slot.timeLabel}
                        </span>
                        <span className={styles.weekTimeLine} aria-hidden="true" />
                      </div>

                      {slot.items.map((item, idx) => (
                        <button
                          key={`week-${day.dayId}-${slot.key}-${item.id}-${idx}`}
                          type="button"
                          className={styles.weekItemCard}
                          onClick={() => onOpenAnime(item.id, item.title)}
                        >
                          {item.poster ? (
                            <img
                              src={item.poster}
                              alt=""
                              loading="lazy"
                              className={styles.weekItemPoster}
                            />
                          ) : (
                            <div
                              className={styles.weekItemPosterFallback}
                              aria-hidden="true"
                            >
                              <Film size={13} />
                            </div>
                          )}
                          <div className={styles.weekItemInfo}>
                            <span className={styles.weekItemTitle}>
                              {item.title}
                            </span>
                            <div className={styles.weekItemMeta}>
                              {item.episode && (
                                <span className={styles.weekItemEp}>
                                  {item.episode.toUpperCase()}
                                </span>
                              )}
                              {item.isDone && (
                                <CheckCircle2
                                  size={11}
                                  color={theme.colors.success}
                                  aria-label="USCITO"
                                />
                              )}
                              {item.isPause && (
                                <PauseCircle
                                  size={11}
                                  color={theme.colors.warning}
                                  aria-label="IN PAUSA"
                                />
                              )}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  ))
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
