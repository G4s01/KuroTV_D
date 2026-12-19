import React from 'react';
import { ChevronLeft, ChevronRight, Info, Loader2, Play } from 'lucide-react';
import type { TmdbBackdropResult } from '@/services/tmdb';
import { getContrastTextColor, useTheme } from '@/theme';
import type { AnimeItem } from '@/types';
import styles from './home.module.css';

export interface HeroBannerSectionProps {
  recommendedList: AnimeItem[];
  safeFocusedIndex: number;
  isHeroPlayLoading: boolean;
  tmdbBackdrops?: Record<string, TmdbBackdropResult>;
  sectionRef?: React.RefObject<HTMLElement | null>;
  onSelectIndex: (index: number) => void;
  onPlayHero: (item: AnimeItem) => void;
  onNavigateToAnime: (animeId: string, title?: string) => void;
}

export const HeroBannerSection = React.memo(function HeroBannerSection({
  recommendedList,
  safeFocusedIndex,
  isHeroPlayLoading,
  tmdbBackdrops,
  sectionRef,
  onSelectIndex,
  onPlayHero,
  onNavigateToAnime,
}: HeroBannerSectionProps) {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  if (recommendedList.length === 0) return null;

  const focusedItem = recommendedList[safeFocusedIndex] || recommendedList[0];
  const heroImage =
    tmdbBackdrops?.[focusedItem.id]?.backdropUrl ||
    focusedItem.banner ||
    focusedItem.image ||
    focusedItem.thumbnail ||
    '';

  const goPrev = () => {
    const nextIdx =
      safeFocusedIndex <= 0 ? recommendedList.length - 1 : safeFocusedIndex - 1;
    onSelectIndex(nextIdx);
  };

  const goNext = () => {
    const nextIdx =
      safeFocusedIndex >= recommendedList.length - 1 ? 0 : safeFocusedIndex + 1;
    onSelectIndex(nextIdx);
  };

  return (
    <section
      ref={sectionRef}
      aria-label="IN EVIDENZA"
      className={styles.heroContainer}
    >
      {heroImage && (
        <img
          key={`${focusedItem.id}-${safeFocusedIndex}`}
          src={heroImage}
          alt={focusedItem.title}
          className={styles.heroImage}
        />
      )}
      <div className={styles.heroOverlay} />

      {recommendedList.length > 1 && (
        <>
          <button
            type="button"
            className={`${styles.heroArrowBtn} ${styles.heroArrowLeft}`}
            onClick={goPrev}
            aria-label="SLIDE PRECEDENTE"
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`${styles.heroArrowBtn} ${styles.heroArrowRight}`}
            onClick={goNext}
            aria-label="SLIDE SUCCESSIVA"
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </>
      )}

      <div className={styles.heroContent}>
        <div className={styles.heroBadgeRow}>
          <span
            className={styles.heroRankBadge}
            style={{ background: theme.colors.primary, color: primaryContrast }}
          >
            #{safeFocusedIndex + 1} RACCOMANDATO
          </span>
          {focusedItem.subOrDub && (
            <span className={styles.heroSubBadge}>{focusedItem.subOrDub}</span>
          )}
          {focusedItem.badge && (
            <span className={styles.heroSubBadge}>{focusedItem.badge}</span>
          )}
        </div>

        <h2 className={styles.heroTitle}>{focusedItem.title}</h2>

        {focusedItem.synopsis && (
          <p className={styles.heroSynopsis}>{focusedItem.synopsis}</p>
        )}

        <div className={styles.heroActionsRow}>
          <button
            type="button"
            className={styles.heroPlayBtn}
            style={{ background: theme.colors.primary, color: primaryContrast }}
            onClick={() => onPlayHero(focusedItem)}
            disabled={isHeroPlayLoading}
            aria-label={`RIPRODUCI ${focusedItem.title.toUpperCase()}`}
          >
            {isHeroPlayLoading ? (
              <Loader2 size={16} className={styles.refreshSpin} aria-hidden="true" />
            ) : (
              <Play size={16} fill="currentColor" aria-hidden="true" />
            )}
            <span>RIPRODUCI</span>
          </button>

          <button
            type="button"
            className={styles.heroInfoBtn}
            onClick={() => onNavigateToAnime(focusedItem.id, focusedItem.title)}
            aria-label={`DETTAGLI ${focusedItem.title.toUpperCase()}`}
          >
            <Info size={16} aria-hidden="true" />
            <span>SCHEDA ANIME</span>
          </button>
        </div>
      </div>

      {recommendedList.length > 1 && (
        <div className={styles.heroDots} role="tablist" aria-label="SLIDE RACCOMANDATE">
          {recommendedList.map((item, idx) => {
            const active = idx === safeFocusedIndex;
            return (
              <button
                key={`hero-dot-${item.id}-${idx}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`SLIDE ${idx + 1}: ${item.title.toUpperCase()}`}
                className={styles.heroDot}
                style={{
                  width: active ? 22 : 8,
                  background: active ? theme.colors.primary : undefined,
                }}
                onClick={() => onSelectIndex(idx)}
              />
            );
          })}
        </div>
      )}
    </section>
  );
});
