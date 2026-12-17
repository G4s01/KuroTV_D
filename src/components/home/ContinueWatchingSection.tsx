import React from 'react';
import {
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Film,
  Minus,
  Play,
} from 'lucide-react';
import type { ContinueWatchingItem } from '@/services/storage';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './home.module.css';

export interface ContinueWatchingSectionProps {
  items: ContinueWatchingItem[];
  onItemPress: (item: ContinueWatchingItem) => void;
  onRemoveItem: (item: ContinueWatchingItem) => void;
}

export const ContinueWatchingSection = React.memo(function ContinueWatchingSection({
  items,
  onItemPress,
  onRemoveItem,
}: ContinueWatchingSectionProps) {
  const { theme } = useTheme();
  const trackRef = React.useRef<HTMLDivElement>(null);

  if (items.length === 0) return null;

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = trackRef.current;
    if (!el) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) {
      el.scrollLeft += e.deltaY;
    }
  };

  const scrollByStep = (direction: -1 | 1) => {
    trackRef.current?.scrollBy({ left: direction * 440, behavior: 'smooth' });
  };

  return (
    <section aria-label="RIPRENDI A GUARDARE" className={styles.section}>
      <div className={styles.sectionHeader}>
        <div className={styles.sectionTitleGroup}>
          <h2 className={styles.sectionTitle}>RIPRENDI A GUARDARE</h2>
          <span
            className={styles.sectionBadge}
            style={{
              background: theme.colors.primary,
              color: getContrastTextColor(theme.colors.primary),
            }}
          >
            {items.length}
          </span>
        </div>
      </div>

      <div className={styles.carouselOuter}>
        <button
          type="button"
          className={`${styles.carouselArrowBtn} ${styles.carouselArrowLeft}`}
          onClick={() => scrollByStep(-1)}
          aria-label="SCORRI RIPRENDI A GUARDARE A SINISTRA"
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </button>

        <div ref={trackRef} className={styles.carouselTrack} onWheel={handleWheel}>
          {items.map((item) => (
            <div
              key={`${item.animeId}-${item.episodeId}`}
              role="button"
              tabIndex={0}
              className={styles.continueCard}
              onClick={() => onItemPress(item)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onItemPress(item);
                }
              }}
              aria-label={
                item.isCaughtUp
                  ? `${item.title.toUpperCase()} (IN PARI)`
                  : `RIPRENDI ${item.title.toUpperCase()}`
              }
            >
              <div className={styles.continueThumbWrap}>
                {item.thumbnail ? (
                  <img
                    src={item.thumbnail}
                    alt={item.title}
                    loading="lazy"
                    className={styles.continueThumb}
                  />
                ) : (
                  <div className={styles.continueFallback}>
                    <Film size={24} aria-hidden="true" />
                  </div>
                )}

                <button
                  type="button"
                  className={styles.removeContinueBtn}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveItem(item);
                  }}
                  aria-label={`RIMUOVI ${item.title.toUpperCase()} DA RIPRENDI A GUARDARE`}
                  title="RIMUOVI"
                >
                  <Minus size={13} aria-hidden="true" />
                </button>

                {item.isCaughtUp && <span className={styles.caughtUpBadge}>IN PARI</span>}

                <div className={styles.playCenterOverlay}>
                  {item.isCaughtUp ? (
                    <CheckCheck size={28} color={theme.colors.success} aria-hidden="true" />
                  ) : (
                    <Play size={28} color="#ffffff" fill="#ffffff" aria-hidden="true" />
                  )}
                </div>

                <div className={styles.progressBarWrap}>
                  <div
                    className={styles.progressBarFill}
                    style={{
                      width: item.isCaughtUp
                        ? '100%'
                        : `${Math.min(100, item.percentage || 0)}%`,
                      background: item.isCaughtUp
                        ? theme.colors.success
                        : theme.colors.primary,
                    }}
                  />
                </div>
              </div>

              <span className={styles.continueTitle}>{item.title}</span>
              <span
                className={styles.continueSubtitle}
                style={item.isCaughtUp ? { color: theme.colors.success } : undefined}
              >
                {item.isCaughtUp
                  ? `EP. ${item.episodeNumber} • IN PARI`
                  : `EPISODIO ${item.episodeNumber} (${item.percentage}%)`}
              </span>
            </div>
          ))}
        </div>

        <button
          type="button"
          className={`${styles.carouselArrowBtn} ${styles.carouselArrowRight}`}
          onClick={() => scrollByStep(1)}
          aria-label="SCORRI RIPRENDI A GUARDARE A DESTRA"
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
});
