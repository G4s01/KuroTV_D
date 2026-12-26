import React from 'react';
import { Bell } from 'lucide-react';
import { AppStorage } from '@/services/storage/app-storage';
import {
  EPISODE_CHECK_INTERVAL_VALUES,
  UPDATE_CHECK_INTERVAL_VALUES,
  formatIntervalShort,
  type NotificationSettings,
} from '@/services/sync/types';
import { useTheme } from '@/theme';
import { SettingsToggleRow } from './SettingsChrome';
import styles from './settings.module.css';

export const NotificationSyncSettingsCard: React.FC = () => {
  const { theme } = useTheme();
  const [settings, setSettings] = React.useState<NotificationSettings>(() =>
    AppStorage.getNotificationSettings()
  );

  React.useEffect(() => {
    return AppStorage.addSettingsListener(() => {
      setSettings(AppStorage.getNotificationSettings());
    });
  }, []);

  const update = (patch: Partial<NotificationSettings>) => {
    const saved = AppStorage.saveNotificationSettings(patch);
    setSettings(saved);
  };

  return (
    <div className={styles.card} data-testid="notification-sync-settings-card">
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Bell size={16} style={{ color: theme.colors.primary }} aria-hidden="true" />
        <h2 className={styles.cardTitle}>NOTIFICHE PROFILO (SYNC)</h2>
      </div>
      <p className={styles.cardDesc}>
        PREFERENZE CONDIVISE COL PROFILO KUROSYNC. I PERMESSI OS, LO STORICO NOTIFICHE E IL
        RISPARMIO BATTERIA SONO GESTITI SOLO SUI DISPOSITIVI ANDROID.
      </p>

      <SettingsToggleRow
        title="NOTIFICHE ABILITATE"
        description="ATTIVA O DISATTIVA TUTTE LE NOTIFICHE SUL PROFILO"
        checked={settings.enabled}
        testId="notif-sync-enabled-toggle"
        onChange={(next) => update({ enabled: next })}
      />

      <SettingsToggleRow
        title="NUOVI EPISODI"
        description="CONTROLLA L'USCITA DI NUOVI EPISODI DELLE SERIE SEGUITE"
        checked={settings.episodesEnabled}
        testId="notif-sync-episodes-toggle"
        onChange={(next) => update({ episodesEnabled: next })}
      />

      <SettingsToggleRow
        title="INCLUDI PREFERITI"
        description="ESTENDI IL CONTROLLO NUOVI EPISODI ANCHE ALLA LISTA PREFERITI"
        checked={settings.includeFavorites}
        testId="notif-sync-favorites-toggle"
        onChange={(next) => update({ includeFavorites: next })}
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <span className={styles.cardDesc} style={{ fontWeight: 800 }}>
          INTERVALLO CONTROLLO EPISODI
        </span>
        <div className={styles.chipRow}>
          {EPISODE_CHECK_INTERVAL_VALUES.map((mins) => {
            const active = settings.episodeCheckIntervalMinutes === mins;
            return (
              <button
                key={mins}
                type="button"
                aria-pressed={active}
                className={styles.chip}
                style={
                  active
                    ? {
                        borderColor: theme.colors.primary,
                        backgroundColor: theme.colors.primary,
                        color: 'var(--kuro-primary-contrast, #ffffff)',
                      }
                    : undefined
                }
                onClick={() => update({ episodeCheckIntervalMinutes: mins })}
                data-testid={`notif-sync-ep-interval-${mins}`}
              >
                {formatIntervalShort(mins)}
              </button>
            );
          })}
        </div>
      </div>

      <SettingsToggleRow
        title="AGGIORNAMENTI APP"
        description="NOTIFICA LA DISPONIBILITÀ DI NUOVE VERSIONI"
        checked={settings.updatesEnabled}
        testId="notif-sync-updates-toggle"
        onChange={(next) => update({ updatesEnabled: next })}
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <span className={styles.cardDesc} style={{ fontWeight: 800 }}>
          INTERVALLO CONTROLLO AGGIORNAMENTI
        </span>
        <div className={styles.chipRow}>
          {UPDATE_CHECK_INTERVAL_VALUES.map((mins) => {
            const active = settings.updateCheckIntervalMinutes === mins;
            return (
              <button
                key={mins}
                type="button"
                aria-pressed={active}
                className={styles.chip}
                style={
                  active
                    ? {
                        borderColor: theme.colors.primary,
                        backgroundColor: theme.colors.primary,
                        color: 'var(--kuro-primary-contrast, #ffffff)',
                      }
                    : undefined
                }
                onClick={() => update({ updateCheckIntervalMinutes: mins })}
                data-testid={`notif-sync-upd-interval-${mins}`}
              >
                {formatIntervalShort(mins)}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
