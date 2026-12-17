import React from 'react';
import { Skeleton } from './Skeleton';
import styles from './Skeleton.module.css';

export interface EpisodeItemSkeletonProps {
  variant?: 'grid' | 'list';
}

export const EpisodeItemSkeleton: React.FC<EpisodeItemSkeletonProps> = ({
  variant = 'grid',
}) => {
  if (variant === 'grid') {
    return (
      <div className={styles.epGrid}>
        <Skeleton width="100%" height={52} borderRadius={12} />
      </div>
    );
  }

  return (
    <div className={styles.epList}>
      <div className={styles.epListLeft}>
        <Skeleton width={32} height={32} borderRadius="50%" />
        <div className={styles.epListInfo}>
          <Skeleton width="65%" height={14} borderRadius={3} />
          <Skeleton width="35%" height={11} borderRadius={3} />
        </div>
      </div>
      <Skeleton width={24} height={24} borderRadius="50%" />
    </div>
  );
};
