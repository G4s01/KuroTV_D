import React from 'react';
import { MalSyncSummaryCard } from '@/components/mal';
import { SettingsHeader } from './SettingsChrome';
import { SyncSettingsCard } from './SyncSettingsCard';
import styles from './settings.module.css';

export interface SyncSettingsPageViewProps {
  onBack: () => void;
  onOpenDevicesScreen: () => void;
  onOpenMalScreen: () => void;
}

export const SyncSettingsPageView: React.FC<SyncSettingsPageViewProps> = ({
  onBack,
  onOpenDevicesScreen,
  onOpenMalScreen,
}) => {
  return (
    <section aria-label="SINCRONIZZAZIONE" className={styles.pageContainer}>
      <SettingsHeader
        title="SINCRONIZZAZIONE"
        subtitle="KUROSYNC PROFILI, DISPOSITIVI E MYANIMELIST"
        onBack={onBack}
      />
      <div className={styles.cardsGrid}>
        <SyncSettingsCard onOpenDevicesScreen={onOpenDevicesScreen} />
        <MalSyncSummaryCard onOpenMalScreen={onOpenMalScreen} />
      </div>
    </section>
  );
};
