import React from 'react';
import { DownloadSettingsCard } from './DownloadSettingsCard';
import { SettingsHeader } from './SettingsChrome';
import styles from './settings.module.css';

export interface DownloadsSettingsViewProps {
  onBack: () => void;
  onOpenDownloadsScreen: () => void;
}

export const DownloadsSettingsView: React.FC<DownloadsSettingsViewProps> = ({
  onBack,
  onOpenDownloadsScreen,
}) => {
  return (
    <section aria-label="IMPOSTAZIONI DOWNLOAD" className={styles.pageContainer}>
      <SettingsHeader
        title="DOWNLOAD OFFLINE"
        subtitle="CARTELLA SALVATAGGIO, SPAZIO DISCO E CODA FIFO"
        onBack={onBack}
      />
      <DownloadSettingsCard onOpenDownloadsScreen={onOpenDownloadsScreen} />
    </section>
  );
};
