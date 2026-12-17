import React from 'react';
import { Skeleton } from './Skeleton';
import { AnimeCardSkeleton } from './AnimeCardSkeleton';
import styles from './Skeleton.module.css';

export const ExploreScreenSkeleton: React.FC = () => {
  return (
    <div className={styles.pageWrap} aria-hidden="true">
      <div className={styles.sectionHeader}>
        <Skeleton width={200} height={24} borderRadius={4} />
        <Skeleton width={120} height={36} borderRadius={10} />
      </div>
      <div className={styles.cardsGrid}>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((k) => (
          <AnimeCardSkeleton key={`explore-skel-${k}`} />
        ))}
      </div>
    </div>
  );
};
