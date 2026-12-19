import React from 'react';
import { List } from 'lucide-react';
import malSvg from '@/assets/icons/myanimelist.svg';
import {
  MalAuthService,
  MalSyncService,
  addMalDataListener,
  addMalSettingsListener,
  getMalSettings,
  type MalAuthStatus,
} from '@/services/mal';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './mal.module.css';

export interface MalSyncSummaryCardProps {
  onOpenMalScreen: () => void;
}

export const MalSyncSummaryCard: React.FC<MalSyncSummaryCardProps> = React.memo(
  function MalSyncSummaryCard({ onOpenMalScreen }) {
    const { theme } = useTheme();
    const primaryContrast = getContrastTextColor(theme.colors.primary);

    const [authStatus, setAuthStatus] = React.useState<MalAuthStatus>(() =>
      MalAuthService.getStatus()
    );
    const [malSettings, setMalSettings] = React.useState(() => getMalSettings());
    const [pendingCount, setPendingCount] = React.useState(() =>
      MalSyncService.getPendingUpdatesCount()
    );

    React.useEffect(() => {
      const refresh = () => {
        setAuthStatus(MalAuthService.getStatus());
        setMalSettings(getMalSettings());
        setPendingCount(MalSyncService.getPendingUpdatesCount());
      };
      refresh();
      const unsubData = addMalDataListener(refresh);
      const unsubSettings = addMalSettingsListener(setMalSettings);
      return () => {
        unsubData();
        unsubSettings();
      };
    }, []);

    return (
      <div className={styles.summaryCard} data-testid="mal-sync-summary-card">
        <div className={styles.header} style={{ paddingBottom: 0, borderBottom: 'none' }}>
          <div className={styles.headerTitleRow}>
            <img src={malSvg} alt="" className={styles.headerLogo} aria-hidden="true" />
            <h2 className={styles.headerTitle} style={{ fontSize: 14 }}>
              MYANIMELIST
            </h2>
          </div>

          <span
            className={styles.metaChip}
            style={{
              borderColor: authStatus.isConnected ? '#10B981' : 'var(--kuro-border)',
              color: authStatus.isConnected ? '#10B981' : 'var(--kuro-text-muted)',
              backgroundColor: authStatus.isConnected
                ? 'rgba(16, 185, 129, 0.12)'
                : 'var(--kuro-surface)',
            }}
          >
            {authStatus.isConnected ? 'CONNESSO' : 'NON ATTIVO'}
          </span>
        </div>

        {authStatus.isConnected ? (
          <div>
            <div className={styles.kvRow}>
              <span className={styles.kvLabel}>ACCOUNT</span>
              <span className={styles.kvValue} style={{ color: theme.colors.primary }}>
                @{authStatus.username || 'UTENTE'}
              </span>
            </div>
            <div className={styles.kvRow}>
              <span className={styles.kvLabel}>PROFILO</span>
              <span className={styles.kvValue}>
                {authStatus.isKuroSyncLinked
                  ? `${(authStatus.kuroSyncProfileName || 'PRINCIPALE').toUpperCase()} (KUROSYNC)`
                  : 'LOCALE'}
              </span>
            </div>
            <div className={styles.kvRow}>
              <span className={styles.kvLabel}>AUTO-SYNC PLAYER</span>
              <span className={styles.kvValue}>
                {malSettings.autoSyncMode === 'episodes'
                  ? malSettings.watchingThresholdEnabled
                    ? `EPISODI (EP. ${malSettings.watchingThresholdEpisodes}+)`
                    : 'EPISODI'
                  : malSettings.autoSyncMode === 'completed_only'
                  ? 'SOLO FINITI'
                  : 'OFF'}
              </span>
            </div>
            <div className={styles.kvRow}>
              <span className={styles.kvLabel}>AUDIO ANIMEWORLD</span>
              <span className={styles.kvValue}>{malSettings.audioPreference.toUpperCase()}</span>
            </div>
            {pendingCount > 0 && (
              <div className={styles.kvRow}>
                <span className={styles.kvLabel}>CODA OFFLINE</span>
                <span className={styles.kvValue} style={{ color: '#F59E0B' }}>
                  {pendingCount} IN ATTESA
                </span>
              </div>
            )}
          </div>
        ) : (
          <p className={styles.connectSubtitle} style={{ margin: 0 }}>
            {authStatus.isKuroSyncLinked
              ? `COLLEGAMENTO MYANIMELIST LEGATO AL PROFILO ${(authStatus.kuroSyncProfileName || 'PRINCIPALE').toUpperCase()} DI KUROSYNC.`
              : "CONSULTA LE TUE LISTE MYANIMELIST E INVIA I PROGRESSI DALL'APP (MODALITÀ LOCALE)."}
          </p>
        )}

        <button
          type="button"
          className={styles.primaryBtn}
          style={{
            backgroundColor: theme.colors.primary,
            color: primaryContrast,
            width: '100%',
            marginTop: 'auto',
          }}
          onClick={onOpenMalScreen}
          data-testid="mal-summary-open-btn"
        >
          <List size={16} />
          <span>{authStatus.isConnected ? 'APRI LISTE MAL' : 'COLLEGA MYANIMELIST'}</span>
        </button>
      </div>
    );
  }
);
