import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getContrastTextColor, useTheme } from '@/theme';
import type { AnimeItem } from '@/types';
import styles from './home.module.css';

export interface RecommendedCarouselSectionProps {
  recommendedList: AnimeItem[];
  safeFocusedIndex: number;
  onSelectRecommended: (index: number) => void;
}

export const RecommendedCarouselSection = React.memo(function RecommendedCarouselSection({
  recommendedList,
  safeFocusedIndex,
  onSelectRecommended,
}: RecommendedCarouselSectionProps) {
  const { theme } = useTheme();
  const trackRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const targetCard = track.children[safeFocusedIndex] as HTMLElement | undefined;
    if (targetCard && typeof targetCard.scrollIntoView === 'function') {
      targetCard.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  }, [safeFocusedIndex]);

  if (recommendedList.length === 0) return null;

  const primaryContrast = getContrastTextColor(theme.colors.primary);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = trackRef.current;
    if (!el) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) {
      el.scrollLeft += e.deltaY;
    }
  };

  const scrollByStep = (direction: -1 | 1) => {
    trackRef.current?.scrollBy({ left: direction * 360, behavior: 'smooth' });
  };

  return (
    <section aria-label="RACCOMANDATI" className={styles.section}>
      <div className={styles.sectionHeader}>
        <div className={styles.sectionTitleGroup}>
          <h2 className={styles.sectionTitle}>RACCOMANDATI</h2>
          <span
            className={styles.sectionBadge}
            style={{ background: theme.colors.primary, color: primaryContrast }}
          >
            {safeFocusedIndex + 1}/{recommendedList.length}
          </span>
        </div>
      </div>

      <div className={styles.carouselOuter}>
        <button
          type="button"
          className={`${styles.carouselArrowBtn} ${styles.carouselArrowLeft}`}
          onClick={() => scrollByStep(-1)}
          aria-label="SCORRI RACCOMANDATI A SINISTRA"
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </button>

        <div ref={trackRef} className={styles.carouselTrack} onWheel={handleWheel}>
          {recommendedList.map((item, index) => {
            const isFocused = index === safeFocusedIndex;
            const img = item.thumbnail || item.banner || item.image || '';
            return (
              <button
                key={`recommended-${item.id}-${index}`}
                type="button"
                className={styles.recommendedCard}
                style={{
                  borderColor: isFocused ? theme.colors.primary : undefined,
                }}
                onClick={() => onSelectRecommended(index)}
                aria-label={`RACCOMANDATO NUMERO ${index + 1}: ${item.title.toUpperCase()}`}
              >
                {img && (
                  <img
                    src={img}
                    alt={item.title}
                    loading="lazy"
                    className={styles.recommendedImage}
                  />
                )}
                <div className={styles.recommendedOverlay} />

                <span
                  className={styles.rankBadge}
                  style={
                    isFocused
                      ? {
                          background: theme.colors.primary,
                          borderColor: theme.colors.primary,
                          color: primaryContrast,
                        }
                      : {
                          background: 'rgba(0, 0, 0, 0.78)',
                          color: '#ffffff',
                        }
                  }
                >
                  #{index + 1}
                </span>

                <span className={styles.recommendedTitle}>{item.title}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className={`${styles.carouselArrowBtn} ${styles.carouselArrowRight}`}
          onClick={() => scrollByStep(1)}
          aria-label="SCORRI RACCOMANDATI A DESTRA"
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
});
