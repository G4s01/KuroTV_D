import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, Calendar, Clock, RefreshCw } from 'lucide-react';
import { ScheduleScreenSkeleton } from '@/components/skeleton';
import { useRouter } from '@/router';
import { scheduleQueryOptions } from '@/services/queries';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './explore.module.css';

function formatCountdown(targetTimestamp?: number): string | null {
  if (!targetTimestamp || !Number.isFinite(targetTimestamp)) return null;
  const targetMs =
    targetTimestamp < 1_000_000_000_000 ? targetTimestamp * 1000 : targetTimestamp;
  const diffSec = Math.max(0, Math.floor((targetMs - Date.now()) / 1000));
  if (diffSec === 0) return 'IN USCITA ORA';
  const hours = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const ExploreView: React.FC = () => {
  const { theme } = useTheme();
  const { goBack, navigate } = useRouter();
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  const { data: scheduleData, isLoading, isError, refetch, isRefetching } = useQuery(
    scheduleQueryOptions()
  );

  const [selectedDayId, setSelectedDayId] = React.useState('');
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

  const showHero = Boolean(scheduleData?.hero) && Boolean(activeDay?.isToday || !activeDay);
  const heroItem = scheduleData?.hero;
  const countdownText = formatCountdown(heroItem?.countdownTimestamp);

  const openAnime = (animeId: string, title?: string) => {
    if (!animeId) return;
    navigate({ name: 'anime', animeId, title });
  };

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
            <h1 className={styles.title}>PALINSESTO SETTIMANALE</h1>
            <p className={styles.weekLabel}>
              {(scheduleData?.weekLabel || 'SETTIMANA IN CORSO').toUpperCase()}
            </p>
          </div>
        </div>

        <button
          type="button"
          className={styles.circleBtn}
          onClick={() => refetch()}
          disabled={isRefetching}
          aria-label="AGGIORNA PALINSESTO"
          title="AGGIORNA PALINSESTO"
        >
          <RefreshCw size={16} aria-hidden="true" />
        </button>
      </header>

      {isLoading && !scheduleData ? (
        <ScheduleScreenSkeleton />
      ) : isError && !scheduleData ? (
        <div className={styles.emptyBox}>
          <AlertCircle size={32} color={theme.colors.error} aria-hidden="true" />
          <strong>ERRORE NEL CARICAMENTO DEL PALINSESTO</strong>
          <button
            type="button"
            className={styles.dayPill}
            style={{ background: theme.colors.primary, color: primaryContrast, border: 0 }}
            onClick={() => refetch()}
          >
            RIPROVA
          </button>
        </div>
      ) : (
        <>
          {scheduleData?.days && scheduleData.days.length > 0 && (
            <div className={styles.dayStrip} role="tablist" aria-label="GIORNI SETTIMANA">
              {scheduleData.days.map((day) => {
                const isSelected = day.dayId === activeDay?.dayId;
                return (
                  <button
                    key={day.dayId}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    className={styles.dayPill}
                    style={
                      isSelected
                        ? {
                            background: theme.colors.primary,
                            borderColor: theme.colors.primary,
                            color: primaryContrast,
                          }
                        : undefined
                    }
                    onClick={() => setSelectedDayId(day.dayId)}
                  >
                    <span>
                      {day.dayName.toUpperCase()}
                      {day.dayLabel ? ` ${day.dayLabel.toUpperCase()}` : ''}
                      {day.isToday ? ' • OGGI' : ''}
                    </span>
                    <span className={styles.dayCount}>({day.count})</span>
                  </button>
                );
              })}
            </div>
          )}

          {showHero && heroItem && (
            <button
              type="button"
              className={styles.heroCard}
              onClick={() => openAnime(heroItem.id, heroItem.title)}
            >
              {heroItem.poster && (
                <img
                  src={heroItem.poster}
                  alt={heroItem.title}
                  className={styles.heroPoster}
                />
              )}
              <div className={styles.heroInfo}>
                <span
                  className={styles.heroBadge}
                  style={{ background: theme.colors.primary, color: primaryContrast }}
                >
                  PROSSIMA USCITA
                </span>
                <h2 className={styles.heroTitle}>{heroItem.title}</h2>
                <p className={styles.heroMeta}>
                  {heroItem.episode ? `${heroItem.episode.toUpperCase()} • ` : ''}
                  {countdownText || heroItem.timeLabel?.toUpperCase() || 'IN ARRIVO'}
                </p>
              </div>
            </button>
          )}

          {activeDay && activeDay.items.length > 0 ? (
            <div className={styles.timelineList}>
              {activeDay.items.map((item) => {
                const pillStyle = item.isDone
                  ? {
                      background: 'rgba(16, 185, 129, 0.16)',
                      color: theme.colors.success,
                      border: `1px solid ${theme.colors.success}`,
                    }
                  : item.isPause
                    ? {
                        background: 'rgba(245, 158, 11, 0.16)',
                        color: theme.colors.warning,
                        border: `1px solid ${theme.colors.warning}`,
                      }
                    : {
                        background: theme.colors.card,
                        color: theme.colors.text,
                        border: `1px solid ${theme.colors.border}`,
                      };

                return (
                  <button
                    key={`${activeDay.dayId}-${item.id}-${item.time}`}
                    type="button"
                    className={styles.rowCard}
                    onClick={() => openAnime(item.id, item.title)}
                  >
                    {item.poster && (
                      <img
                        src={item.poster}
                        alt={item.title}
                        loading="lazy"
                        className={styles.rowPoster}
                      />
                    )}
                    <div className={styles.rowBody}>
                      <span className={styles.rowTitle}>{item.title}</span>
                      <span className={styles.rowSub}>
                        {item.episode ? `${item.episode.toUpperCase()} • ` : ''}
                        {item.time ? item.time : 'ORARIO NON DEFINITO'}
                      </span>
                    </div>
                    <span className={styles.statusPill} style={pillStyle}>
                      {item.isDone
                        ? 'USCITO'
                        : item.isPause
                          ? 'IN PAUSA'
                          : item.status || (item.time ? `ALLE ${item.time}` : 'ATTESO')}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className={styles.emptyBox}>
              <Calendar size={30} aria-hidden="true" />
              <strong>NESSUNA USCITA PREVISTA IN QUESTO GIORNO</strong>
            </div>
          )}

          {scheduleData?.unscheduled && scheduleData.unscheduled.length > 0 && (
            <>
              <h2 className={styles.sectionHeading}>
                SENZA DATA FISSA ({scheduleData.unscheduled.length})
              </h2>
              <div className={styles.timelineList}>
                {scheduleData.unscheduled.map((item) => (
                  <button
                    key={`unscheduled-${item.id}`}
                    type="button"
                    className={styles.rowCard}
                    onClick={() => openAnime(item.id, item.title)}
                  >
                    {item.poster && (
                      <img
                        src={item.poster}
                        alt={item.title}
                        loading="lazy"
                        className={styles.rowPoster}
                      />
                    )}
                    <div className={styles.rowBody}>
                      <span className={styles.rowTitle}>{item.title}</span>
                      <span className={styles.rowSub}>
                        {item.episode || 'EPISODIO IN ATTESA'}
                      </span>
                    </div>
                    <span
                      className={styles.statusPill}
                      style={{
                        background: theme.colors.card,
                        border: `1px solid ${theme.colors.border}`,
                        color: theme.colors.textSecondary,
                      }}
                    >
                      <Clock size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />
                      {item.tag || 'VARIABILE'}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};
