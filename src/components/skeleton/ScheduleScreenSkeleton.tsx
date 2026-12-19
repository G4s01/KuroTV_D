import React from 'react';
import { Skeleton } from './Skeleton';
import styles from './Skeleton.module.css';

export const ScheduleScreenSkeleton: React.FC = () => {
  return (
    <div className={styles.pageWrap} aria-hidden="true">
      <div className={styles.row} style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(100px, 1fr))', gap: 8 }}>
        {[1, 2, 3, 4, 5, 6, 7].map((k) => (
          <Skeleton key={`sched-day-${k}`} width="100%" height={54} borderRadius={12} />
        ))}
      </div>

      <Skeleton width="100%" height={126} borderRadius={14} />

      <div className={styles.section}>
        {[1, 2, 3, 4, 5].map((k) => (
          <div key={`sched-row-${k}`} className={styles.scheduleRow}>
            <Skeleton width={78} height={34} borderRadius={9} />
            <div className={styles.scheduleCard}>
              <Skeleton width={54} height={78} borderRadius={7} />
              <div className={styles.epListInfo}>
                <Skeleton width="75%" height={16} borderRadius={4} />
                <Skeleton width="45%" height={12} borderRadius={4} />
                <div className={styles.row}>
                  <Skeleton width={76} height={18} borderRadius={4} />
                  <Skeleton width={64} height={18} borderRadius={4} />
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
