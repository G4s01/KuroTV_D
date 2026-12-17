import React from 'react';
import { Skeleton } from './Skeleton';
import styles from './Skeleton.module.css';

export interface AnimeCardSkeletonProps {
  width?: string | number;
}

export const AnimeCardSkeleton: React.FC<AnimeCardSkeletonProps> = ({ width }) => {
  return (
    <div className={styles.card} style={width ? { width } : undefined}>
      <div className={styles.cardPoster}>
        <Skeleton width="100%" height="100%" borderRadius={12} />
        <div className={styles.cardBadge}>
          <Skeleton width={44} height={18} borderRadius={4} />
        </div>
      </div>
      <div className={styles.cardLines}>
        <Skeleton width="88%" height={12} borderRadius={3} />
        <Skeleton width="55%" height={12} borderRadius={3} />
      </div>
    </div>
  );
};
