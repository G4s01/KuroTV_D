import React from 'react';
import { Skeleton } from './Skeleton';
import styles from './Skeleton.module.css';

export const ScheduleScreenSkeleton: React.FC = () => {
  return (
    <div className={styles.pageWrap} aria-hidden="true">
      <Skeleton width="100%" height={110} borderRadius={12} />

      <div className={styles.row}>
        {[1, 2, 3, 4, 5, 6, 7].map((k) => (
          <Skeleton key={`sched-day-${k}`} width={82} height={44} borderRadius={12} />
        ))}
      </div>

      <div className={styles.section}>
        {[1, 2, 3, 4, 5].map((k) => (
          <div key={`sched-row-${k}`} className={styles.scheduleRow}>
            <Skeleton width={52} height={22} borderRadius={4} />
            <div className={styles.scheduleCard}>
              <Skeleton width={56} height={80} borderRadius={8} />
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
