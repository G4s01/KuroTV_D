import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { AnimeCard } from '@/components/AnimeCard';
import { getContrastTextColor, useTheme } from '@/theme';
import type { AnimeItem } from '@/types';
import styles from './home.module.css';

export interface HomeSectionProps {
  title: string;
  items: AnimeItem[];
  cardWidth?: number;
  cardHeight?: number;
  onItemPress: (item: AnimeItem) => void;
}

export const HomeSection = React.memo(function HomeSection({
  title,
  items,
  cardWidth = 148,
  cardHeight = 215,
  onItemPress,
}: HomeSectionProps) {
  const { theme } = useTheme();
  const trackRef = React.useRef<HTMLDivElement>(null);

  if (!items || items.length === 0) return null;

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = trackRef.current;
    if (!el) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) {
      el.scrollLeft += e.deltaY;
    }
  };

  const scrollByStep = (direction: -1 | 1) => {
    trackRef.current?.scrollBy({ left: direction * 520, behavior: 'smooth' });
  };

  return (
    <section aria-label={title.toUpperCase()} className={styles.section}>
      <div className={styles.sectionHeader}>
        <div className={styles.sectionTitleGroup}>
          <h2 className={styles.sectionTitle}>{title}</h2>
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
          aria-label={`SCORRI ${title.toUpperCase()} A SINISTRA`}
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </button>

        <div ref={trackRef} className={styles.carouselTrack} onWheel={handleWheel}>
          {items.map((item, idx) => (
            <AnimeCard
              key={`${title}-${item.id}-${idx}`}
              anime={item}
              width={cardWidth}
              height={cardHeight}
              onPress={() => onItemPress(item)}
            />
          ))}
        </div>

        <button
          type="button"
          className={`${styles.carouselArrowBtn} ${styles.carouselArrowRight}`}
          onClick={() => scrollByStep(1)}
          aria-label={`SCORRI ${title.toUpperCase()} A DESTRA`}
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
});
