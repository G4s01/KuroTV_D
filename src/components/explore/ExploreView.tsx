import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CalendarDays,
  Clock,
  Film,
  Flame,
  ListOrdered,
  PlayCircle,
  RefreshCw,
} from 'lucide-react';
import { ScheduleScreenSkeleton } from '@/components/skeleton';
import { useRouter } from '@/router';
import { scheduleQueryOptions } from '@/services/queries';
import { getContrastTextColor, useTheme } from '@/theme';
import { ScheduleDayTimeline } from './ScheduleDayTimeline';
import { ScheduleWeekGrid } from './ScheduleWeekGrid';
import {
  formatCountdown,
  formatDayTabParts,
  getDaySummaryCounts,
} from './schedule-utils';
import styles from './explore.module.css';

type ScheduleViewMode = 'day' | 'week';

export const ExploreView: React.FC = () => {
  const { theme } = useTheme();
  const { goBack, navigate } = useRouter();
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  const { data: scheduleData, isLoading, isError, refetch, isRefetching } = useQuery(
    scheduleQueryOptions()
  );

  const [selectedDayId, setSelectedDayId] = React.useState('');
  const [viewMode, setViewMode] = React.useState<ScheduleViewMode>('day');
  const [, setTick] = React.useState(0);

  React.useEffect(() => {
    if (scheduleData?.days && scheduleData.days.length > 0) {
      setSelectedDayId((prev) => {
        if (prev && scheduleData.days.some((d) => d.dayId === prev)) return prev;
        const today = scheduleData.days.find((d) => d.isToday);
        return today ? today.dayId : scheduleData.days[0].dayId;
      });
    }
  }, [scheduleData]);

  React.useEffect(() => {
    if (!scheduleData?.hero?.countdownTimestamp) return;
    const interval = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(interval);
  }, [scheduleData?.hero?.countdownTimestamp]);

  const activeDay =
    scheduleData?.days?.find((d) => d.dayId === selectedDayId) ||
    scheduleData?.days?.[0];

  const activeSummary = React.useMemo(
    () => getDaySummaryCounts(activeDay?.items ?? []),
    [activeDay]
  );

  const showHero = Boolean(scheduleData?.hero) && Boolean(activeDay?.isToday || !activeDay);
  const heroItem = scheduleData?.hero;
  const countdownText = formatCountdown(heroItem?.countdownTimestamp);

  const openAnime = (animeId: string, title?: string) => {
    if (!animeId) return;
    navigate({ name: 'anime', animeId, title });
  };

  const handleSelectDayFromWeek = (dayId: string) => {
    setSelectedDayId(dayId);
    setViewMode('day');
  };

  const hasDays = Boolean(scheduleData?.days && scheduleData.days.length > 0);

  return (
    <div className={styles.root}>
      <header className={styles.appBar}>
        <div className={styles.leftGroup}>
          <button
            type="button"
            className={styles.circleBtn}
            onClick={goBack}
            aria-label="TORNA INDIETRO"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <div className={styles.titleBlock}>
            <div className={styles.titleRow}>
              <Calendar size={18} color={theme.colors.primary} aria-hidden="true" />
              <h1 className={styles.title}>PALINSESTO SETTIMANALE</h1>
            </div>
            <p className={styles.weekLabel}>
              {(scheduleData?.weekLabel || 'SETTIMANA IN CORSO').toUpperCase()}
            </p>
          </div>
        </div>

        <div className={styles.headerActions}>
          {hasDays && (
            <div className={styles.viewToggle} role="group" aria-label="MODALITÀ VISTA">
              <button
                type="button"
                className={styles.viewToggleBtn}
                aria-pressed={viewMode === 'day'}
                style={
                  viewMode === 'day'
                    ? {
                        background: theme.colors.primary,
                        color: primaryContrast,
                      }
                    : undefined
                }
                onClick={() => setViewMode('day')}
              >
                <ListOrdered size={14} aria-hidden="true" />
                <span>GIORNO</span>
              </button>
              <button
                type="button"
                className={styles.viewToggleBtn}
                aria-pressed={viewMode === 'week'}
                style={
                  viewMode === 'week'
                    ? {
                        background: theme.colors.primary,
                        color: primaryContrast,
                      }
                    : undefined
                }
                onClick={() => setViewMode('week')}
              >
                <CalendarDays size={14} aria-hidden="true" />
                <span>SETTIMANA</span>
              </button>
            </div>
          )}

          <button
            type="button"
            className={styles.circleBtn}
            onClick={() => refetch()}
            disabled={isRefetching}
            aria-label="AGGIORNA PALINSESTO"
            title="AGGIORNA PALINSESTO"
          >
            <RefreshCw
              size={16}
              className={isRefetching ? styles.spinIcon : undefined}
              aria-hidden="true"
            />
          </button>
        </div>
      </header>

      {isLoading && !scheduleData ? (
        <ScheduleScreenSkeleton />
      ) : isError && !scheduleData ? (
        <div className={styles.emptyBox}>
          <AlertCircle size={36} color={theme.colors.error} aria-hidden="true" />
          <strong>IMPOSSIBILE CARICARE IL PALINSESTO</strong>
          <span className={styles.emptySub}>
            VERIFICA LA CONNESSIONE O LA SORGENTE E RIPROVA.
          </span>
          <button
            type="button"
            className={styles.retryBtn}
            style={{ background: theme.colors.primary, color: primaryContrast }}
            onClick={() => refetch()}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>RIPROVA</span>
          </button>
        </div>
      ) : (
        <>
          {viewMode === 'week' && hasDays && scheduleData?.days ? (
            <ScheduleWeekGrid
              days={scheduleData.days}
              onSelectDay={handleSelectDayFromWeek}
              onOpenAnime={openAnime}
            />
          ) : (
            <>
              {hasDays && scheduleData?.days && (
                <div className={styles.dayBar} role="tablist" aria-label="GIORNI SETTIMANA">
                  {scheduleData.days.map((day) => {
                    const isSelected = day.dayId === activeDay?.dayId;
                    const { shortLabel } = formatDayTabParts(day);
                    return (
                      <button
                        key={day.dayId}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        aria-label={`${day.dayName}${day.dayLabel ? ` ${day.dayLabel}` : ''}${day.isToday ? ' (Oggi)' : ''}, ${day.count} uscite`}
                        title={`${day.dayName.toUpperCase()}${day.dayLabel ? ` ${day.dayLabel.toUpperCase()}` : ''} • ${day.count} USCITE`}
                        className={styles.dayTab}
                        style={
                          isSelected
                            ? {
                                background: theme.colors.primary,
                                borderColor: theme.colors.primary,
                                color: primaryContrast,
                              }
                            : day.isToday
                              ? {
                                  borderColor: theme.colors.primary,
                                }
                              : undefined
                        }
                        onClick={() => setSelectedDayId(day.dayId)}
                      >
                        <div className={styles.dayTabTop}>
                          <span className={styles.dayTabTitle}>{shortLabel}</span>
                          {day.isToday && (
                            <span
                              className={styles.todayDot}
                              style={{
                                background: isSelected
                                  ? primaryContrast
                                  : theme.colors.primary,
                              }}
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        <span
                          className={styles.dayTabMeta}
                          style={
                            isSelected ? { color: primaryContrast, opacity: 0.85 } : undefined
                          }
                        >
                          {day.isToday ? `OGGI • ${day.count}` : `${day.count} USCITE`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {showHero && heroItem && (
                <button
                  type="button"
                  className={styles.heroCard}
                  style={{ borderColor: theme.colors.primary }}
                  onClick={() => openAnime(heroItem.id, heroItem.title)}
                  aria-label={`Prossima uscita: ${heroItem.title}`}
                >
                  <div className={styles.heroPosterWrap}>
                    {heroItem.poster ? (
                      <img
                        src={heroItem.poster}
                        alt=""
                        className={styles.heroPoster}
                      />
                    ) : (
                      <div className={styles.cardPosterFallback} aria-hidden="true">
                        <Film size={22} />
                      </div>
                    )}
                  </div>
                  <div className={styles.heroInfo}>
                    <div className={styles.heroTopRow}>
                      <span
                        className={styles.heroBadge}
                        style={{
                          background: theme.colors.primary,
                          color: primaryContrast,
                        }}
                      >
                        <Flame size={11} aria-hidden="true" />
                        <span>PROSSIMA USCITA</span>
                      </span>
                      {heroItem.timeLabel && (
                        <span className={styles.heroTimeLabel}>
                          {heroItem.timeLabel.toUpperCase()}
                        </span>
                      )}
                      {countdownText && (
                        <span
                          className={styles.heroCountdown}
                          style={{
                            borderColor: theme.colors.primary,
                            color: theme.colors.primary,
                          }}
                        >
                          {countdownText}
                        </span>
                      )}
                    </div>
                    <h2 className={styles.heroTitle}>{heroItem.title}</h2>
                    <div className={styles.heroMetaRow}>
                      {heroItem.episode && (
                        <span
                          className={styles.heroEpisode}
                          style={{ color: theme.colors.primary }}
                        >
                          {heroItem.episode.toUpperCase()}
                        </span>
                      )}
                      {heroItem.japaneseTitle && (
                        <span className={styles.heroJTitle}>
                          {heroItem.japaneseTitle}
                        </span>
                      )}
                    </div>
                  </div>
                  <PlayCircle
                    size={30}
                    color={theme.colors.primary}
                    className={styles.heroPlayIcon}
                    aria-hidden="true"
                  />
                </button>
              )}

              {activeDay && (
                <div className={styles.dayHeaderStrip}>
                  <div className={styles.dayHeaderLeft}>
                    <h2 className={styles.dayHeading}>
                      {activeDay.dayName.toUpperCase()}
                      {activeDay.dayLabel ? ` ${activeDay.dayLabel.toUpperCase()}` : ''}
                    </h2>
                    {activeDay.isToday && (
                      <span
                        className={styles.todayPill}
                        style={{
                          background: `${theme.colors.primary}20`,
                          color: theme.colors.primary,
                          borderColor: theme.colors.primary,
                        }}
                      >
                        OGGI
                      </span>
                    )}
                  </div>

                  <div className={styles.daySummaryPills}>
                    <span className={styles.summaryPill}>
                      {activeDay.items.length} TOTALE
                    </span>
                    {activeSummary.done > 0 && (
                      <span
                        className={styles.summaryPill}
                        style={{
                          color: theme.colors.success,
                          borderColor: theme.colors.success,
                        }}
                      >
                        {activeSummary.done} USCITI
                      </span>
                    )}
                    {activeSummary.upcoming > 0 && (
                      <span className={styles.summaryPill}>
                        {activeSummary.upcoming} IN ARRIVO
                      </span>
                    )}
                    {activeSummary.paused > 0 && (
                      <span
                        className={styles.summaryPill}
                        style={{
                          color: theme.colors.warning,
                          borderColor: theme.colors.warning,
                        }}
                      >
                        {activeSummary.paused} IN PAUSA
                      </span>
                    )}
                  </div>
                </div>
              )}

              {activeDay && activeDay.items.length > 0 ? (
                <ScheduleDayTimeline
                  dayId={activeDay.dayId}
                  items={activeDay.items}
                  isToday={activeDay.isToday}
                  onOpenAnime={openAnime}
                />
              ) : (
                <div className={styles.emptyBox}>
                  <Calendar size={32} aria-hidden="true" />
                  <strong>NESSUNA USCITA PREVISTA IN QUESTO GIORNO</strong>
                </div>
              )}
            </>
          )}

          {scheduleData?.unscheduled && scheduleData.unscheduled.length > 0 && (
            <section className={styles.unscheduledSection} aria-label="SENZA DATA FISSA">
              <div className={styles.unscheduledHeader}>
                <div className={styles.titleRow}>
                  <Clock size={15} color={theme.colors.textSecondary} aria-hidden="true" />
                  <h2 className={styles.sectionHeading}>
                    SENZA DATA FISSA
                  </h2>
                </div>
                <span className={styles.summaryPill}>
                  {scheduleData.unscheduled.length} TITOLI
                </span>
              </div>

              <div className={styles.unscheduledGrid}>
                {scheduleData.unscheduled.map((item, idx) => (
                  <button
                    key={`unscheduled-${item.id}-${idx}`}
                    type="button"
                    className={styles.unscheduledCard}
                    onClick={() => openAnime(item.id, item.title)}
                  >
                    <div className={styles.unscheduledPosterWrap}>
                      {item.poster ? (
                        <img
                          src={item.poster}
                          alt=""
                          loading="lazy"
                          className={styles.cardPoster}
                        />
                      ) : (
                        <div className={styles.cardPosterFallback} aria-hidden="true">
                          <Film size={16} />
                        </div>
                      )}
                    </div>
                    <div className={styles.cardBody}>
                      <span className={styles.cardTitle}>{item.title}</span>
                      <div className={styles.cardMetaRow}>
                        {item.episode && (
                          <span className={styles.episodePill}>
                            {item.episode.toUpperCase()}
                          </span>
                        )}
                        <span className={styles.unscheduledTag}>
                          <Clock size={10} aria-hidden="true" />
                          <span>{(item.tag || 'VARIABILE').toUpperCase()}</span>
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
