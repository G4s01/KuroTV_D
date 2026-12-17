import React from 'react';
import { Skeleton } from './Skeleton';
import { AnimeCardSkeleton } from './AnimeCardSkeleton';
import styles from './Skeleton.module.css';

export const HomeScreenSkeleton: React.FC = () => {
  return (
    <div className={styles.pageWrap} aria-hidden="true">
      <div className={styles.heroBox}>
        <Skeleton width="100%" height="100%" borderRadius={0} />
        <div className={styles.heroContent}>
          <Skeleton width={110} height={22} borderRadius={4} />
          <Skeleton width="60%" height={28} borderRadius={4} />
          <Skeleton width="38%" height={18} borderRadius={4} />
          <div className={styles.row}>
            <Skeleton width={132} height={44} borderRadius={999} />
            <Skeleton width={104} height={44} borderRadius={999} />
          </div>
        </div>
      </div>

      <div className={styles.section}>
        <div className={styles.sectionHeader}>
          <Skeleton width={180} height={18} borderRadius={4} />
          <Skeleton width={70} height={14} borderRadius={4} />
        </div>
        <div className={styles.cardsGrid}>
          {[1, 2, 3, 4, 5, 6].map((k) => (
            <AnimeCardSkeleton key={`home-skel-1-${k}`} />
          ))}
        </div>
      </div>

      <div className={styles.section}>
        <div className={styles.sectionHeader}>
          <Skeleton width={160} height={18} borderRadius={4} />
          <Skeleton width={70} height={14} borderRadius={4} />
        </div>
        <div className={styles.cardsGrid}>
          {[1, 2, 3, 4, 5, 6].map((k) => (
            <AnimeCardSkeleton key={`home-skel-2-${k}`} />
          ))}
        </div>
      </div>
    </div>
  );
};
