import React from 'react';
import { FastForward, SkipForward } from 'lucide-react';
import { useTheme } from '@/theme';
import styles from './AniSkipButton.module.css';

export interface AniSkipButtonProps {
  variant?: 'skip' | 'next';
  onSkip: () => void;
  startTime?: number;
  endTime?: number;
  currentTime: number;
  durationSeconds?: number;
  onTimeout?: () => void;
}

const DEFAULT_BUTTON_DURATION = 10;

export const AniSkipButton: React.FC<AniSkipButtonProps> = ({
  variant = 'skip',
  onSkip,
  startTime,
  endTime,
  currentTime,
  durationSeconds,
  onTimeout,
}) => {
  const { theme } = useTheme();
  const timeoutFiredRef = React.useRef(false);

  const totalInterval =
    typeof endTime === 'number' && typeof startTime === 'number' && endTime > startTime
      ? Math.max(1, endTime - startTime)
      : DEFAULT_BUTTON_DURATION;

  const targetDuration =
    typeof durationSeconds === 'number' && durationSeconds > 0
      ? durationSeconds
      : durationSeconds === 0
        ? totalInterval
        : DEFAULT_BUTTON_DURATION;

  const maxDuration = Math.min(targetDuration, totalInterval);
  const start = startTime ?? currentTime;
  const elapsed = Math.max(0, currentTime - start);
  const remaining = Math.max(0, maxDuration - elapsed);
  const ratio = Math.max(0, Math.min(1, remaining / maxDuration));
  const widthPercent = `${Math.round(ratio * 1000) / 10}%`;

  React.useEffect(() => {
    timeoutFiredRef.current = false;
  }, [startTime, endTime, variant]);

  React.useEffect(() => {
    if (elapsed >= maxDuration && !timeoutFiredRef.current) {
      timeoutFiredRef.current = true;
      onTimeout?.();
    }
  }, [elapsed, maxDuration, onTimeout]);

  const isNextVariant = variant === 'next';
  const label = isNextVariant ? 'PROSSIMO' : 'SALTA';
  const ariaLabel = isNextVariant
    ? "PROSSIMO EPISODIO. PREMI PER PASSARE ALL'EPISODIO SUCCESSIVO"
    : 'SALTA INTRO O SIGLA (TASTO S)';

  return (
    <button
      type="button"
      className={styles.button}
      onClick={(e) => {
        e.stopPropagation();
        onSkip();
      }}
      aria-label={ariaLabel}
    >
      <span className={styles.topBorderTrack} aria-hidden="true">
        <span
          className={styles.depletingFill}
          style={{
            display: 'block',
            width: widthPercent,
            background: theme.colors.primary,
          }}
        />
      </span>

      <span className={styles.content}>
        {isNextVariant ? (
          <SkipForward size={16} color={theme.colors.primary} aria-hidden="true" />
        ) : (
          <FastForward size={16} color={theme.colors.primary} aria-hidden="true" />
        )}
        <span className={styles.label}>{label}</span>
      </span>

      <span className={styles.bottomBorderTrack} aria-hidden="true">
        <span
          className={styles.depletingFill}
          style={{
            display: 'block',
            width: widthPercent,
            background: theme.colors.primary,
          }}
        />
      </span>
    </button>
  );
};
