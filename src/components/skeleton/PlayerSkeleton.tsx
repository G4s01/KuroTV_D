import React from 'react';
import { Skeleton } from './Skeleton';
import styles from './Skeleton.module.css';

export const PlayerSkeleton: React.FC = () => {
  return (
    <div className={styles.playerBox} aria-hidden="true">
      <div className={styles.sectionHeader}>
        <div className={styles.row}>
          <Skeleton width={44} height={44} borderRadius="50%" />
          <div className={styles.epListInfo}>
            <Skeleton width={180} height={16} borderRadius={4} />
            <Skeleton width={100} height={12} borderRadius={4} />
          </div>
        </div>
        <div className={styles.row}>
          <Skeleton width={44} height={44} borderRadius="50%" />
          <Skeleton width={44} height={44} borderRadius="50%" />
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'center', gap: 20, alignItems: 'center' }}>
        <Skeleton width={44} height={44} borderRadius="50%" />
        <Skeleton width={64} height={64} borderRadius="50%" />
        <Skeleton width={44} height={44} borderRadius="50%" />
      </div>

      <div className={styles.section}>
        <Skeleton width="100%" height={6} borderRadius={3} />
        <div className={styles.sectionHeader}>
          <Skeleton width={100} height={14} borderRadius={4} />
          <div className={styles.row}>
            <Skeleton width={44} height={34} borderRadius={16} />
            <Skeleton width={44} height={34} borderRadius={16} />
          </div>
        </div>
      </div>
    </div>
  );
};
