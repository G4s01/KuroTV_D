import React from 'react';
import { Skeleton } from './Skeleton';
import { EpisodeItemSkeleton } from './EpisodeItemSkeleton';
import styles from './Skeleton.module.css';

export const AnimeDetailScreenSkeleton: React.FC = () => {
  return (
    <div className={styles.masterDetail} aria-hidden="true">
      <div className={styles.section}>
        <Skeleton width="100%" height={420} borderRadius={16} />
        <Skeleton width="85%" height={24} borderRadius={4} />
        <div className={styles.row}>
          <Skeleton width={130} height={44} borderRadius={12} />
          <Skeleton width={44} height={44} borderRadius={12} />
          <Skeleton width={44} height={44} borderRadius={12} />
        </div>
        <Skeleton width="100%" height={140} borderRadius={12} />
      </div>

      <div className={styles.section}>
        <Skeleton width={160} height={18} borderRadius={4} />
        <Skeleton width="100%" height={84} borderRadius={12} />
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))',
            gap: 10,
          }}
        >
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((k) => (
            <EpisodeItemSkeleton key={`detail-ep-${k}`} variant="grid" />
          ))}
        </div>
      </div>
    </div>
  );
};
