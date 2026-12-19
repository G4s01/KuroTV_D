import React from 'react';
import { Trash2 } from 'lucide-react';
import { ConfirmModal } from '@/components/ConfirmModal';
import { AppStorage, type HistoryRetentionDays } from '@/services/storage/app-storage';
import {
  HistorySlider,
  RETENTION_STEPS,
  SEARCH_RETENTION_STEPS,
} from './PlayerPreferenceSliders';
import { SettingsHeader } from './SettingsChrome';
import styles from './settings.module.css';

export interface HistorySettingsViewProps {
  onBack: () => void;
}

export const HistorySettingsView: React.FC<HistorySettingsViewProps> = ({ onBack }) => {
  const [watchRetention, setWatchRetention] = React.useState<HistoryRetentionDays>(() =>
    AppStorage.getHistoryRetentionDays()
  );
  const [searchRetention, setSearchRetention] = React.useState<HistoryRetentionDays>(() =>
    AppStorage.getSearchHistoryRetentionDays()
  );
  const [confirmClearWatch, setConfirmClearWatch] = React.useState(false);
  const [confirmClearSearch, setConfirmClearSearch] = React.useState(false);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  React.useEffect(() => {
    return AppStorage.addSettingsListener((next) => {
      setWatchRetention(next.historyRetentionDays);
      setSearchRetention(next.searchHistoryRetentionDays ?? 90);
    });
  }, []);

  return (
    <section aria-label="CRONOLOGIA E PRIVACY" className={styles.pageContainer}>
      <SettingsHeader
        title="CRONOLOGIA & PRIVACY"
        subtitle="CONSERVAZIONE EPISODI VISTI E RICERCHE LOCALI"
        onBack={onBack}
      />

      {feedback && (
        <div className={styles.noticeBox} role="status">
          <span>{feedback}</span>
        </div>
      )}

      <div className={styles.cardsGrid}>
        <div className={styles.card}>
          <h2 className={styles.cardTitle}>CRONOLOGIA EPISODI VISTI</h2>
          <HistorySlider
            value={watchRetention}
            steps={RETENTION_STEPS}
            accessibilityLabelPrefix="RITENZIONE CRONOLOGIA EPISODI"
            onChange={(days) => {
              setWatchRetention(days);
              AppStorage.setHistoryRetentionDays(days);
            }}
          />
          <div className={styles.cardFooter}>
            <button
              type="button"
              className={styles.dangerBtn}
              onClick={() => setConfirmClearWatch(true)}
              data-testid="clear-watch-history-btn"
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>SVUOTA CRONOLOGIA VISIONI</span>
            </button>
          </div>
        </div>

        <div className={styles.card}>
          <h2 className={styles.cardTitle}>CRONOLOGIA DI RICERCA</h2>
          <HistorySlider
            value={searchRetention}
            steps={SEARCH_RETENTION_STEPS}
            accessibilityLabelPrefix="RITENZIONE CRONOLOGIA RICERCHE"
            onChange={(days) => {
              setSearchRetention(days);
              AppStorage.setSearchHistoryRetentionDays(days);
            }}
          />
          <div className={styles.cardFooter}>
            <button
              type="button"
              className={styles.dangerBtn}
              onClick={() => setConfirmClearSearch(true)}
              data-testid="clear-search-history-btn"
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>SVUOTA CRONOLOGIA RICERCHE</span>
            </button>
          </div>
        </div>
      </div>

      <ConfirmModal
        visible={confirmClearWatch}
        title="SVUOTA CRONOLOGIA VISIONI"
        message="ELIMINARE TUTTI GLI EPISODI DALLA CRONOLOGIA DI VISIONE? I PROGRESSI ATTIVI IN RIPRENDI A GUARDARE VERRANNO MANTENUTI."
        variant="danger"
        confirmText="ELIMINA"
        cancelText="ANNULLA"
        onConfirm={() => {
          AppStorage.clearWatchHistory();
          setConfirmClearWatch(false);
          setFeedback('CRONOLOGIA VISIONI SVUOTATA.');
        }}
        onCancel={() => setConfirmClearWatch(false)}
      />

      <ConfirmModal
        visible={confirmClearSearch}
        title="SVUOTA CRONOLOGIA RICERCHE"
        message="ELIMINARE TUTTE LE QUERY RECENTI DALLA CRONOLOGIA DI RICERCA?"
        variant="danger"
        confirmText="ELIMINA"
        cancelText="ANNULLA"
        onConfirm={() => {
          AppStorage.clearSearchHistory();
          setConfirmClearSearch(false);
          setFeedback('CRONOLOGIA RICERCHE SVUOTATA.');
        }}
        onCancel={() => setConfirmClearSearch(false)}
      />
    </section>
  );
};
