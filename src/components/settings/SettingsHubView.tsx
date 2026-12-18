import React from 'react';
import {
  Cloud,
  Download,
  Globe,
  HardDrive,
  History,
  Info,
  Laptop,
  Palette,
  PlayCircle,
  Sparkles,
} from 'lucide-react';
import { CURRENT_CHANGELOG } from '@/constants/changelog';
import type { SettingsSubpage } from '@/router';
import { DownloadService, type StorageUsageInfo } from '@/services/downloads';
import { MalAuthService } from '@/services/mal';
import { AppStorage, type AppSettings, type HistoryRetentionDays } from '@/services/storage/app-storage';
import { SyncManager, type SyncStatus } from '@/services/sync';
import { getRuntimePlatformInfo } from '@/services/tauri/platform';
import { usePendingUpdate } from '@/services/updater';
import { THEME_PALETTES, getContrastTextColor, useTheme } from '@/theme';
import { SettingsCategoryRow } from './SettingsChrome';
import styles from './settings.module.css';

export interface SettingsHubViewProps {
  onOpenSubpage: (subpage: SettingsSubpage) => void;
  onOpenMal: () => void;
  onOpenSyncConnect: () => void;
  onOpenProfileModal: () => void;
}

function formatRetentionLabel(days: HistoryRetentionDays | undefined): string {
  if (days === -1) return 'OFF';
  if (days === 0) return 'ON';
  return `${days ?? 90}GG`;
}

export const SettingsHubView: React.FC<SettingsHubViewProps> = ({
  onOpenSubpage,
  onOpenMal,
  onOpenSyncConnect,
  onOpenProfileModal,
}) => {
  const { theme, family, mode } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);
  const pendingUpdate = usePendingUpdate();

  const [settings, setSettings] = React.useState<AppSettings>(() => AppStorage.getSettings());
  const [syncStatus, setSyncStatus] = React.useState<SyncStatus>(() => SyncManager.getStatus());
  const [malStatus, setMalStatus] = React.useState(() => MalAuthService.getStatus());
  const [storageInfo, setStorageInfo] = React.useState<StorageUsageInfo>({
    appDownloadsBytes: 0,
    appDownloadsFormatted: '0 B',
  });
  const [appVersion, setAppVersion] = React.useState<string>(CURRENT_CHANGELOG.version);

  React.useEffect(() => {
    const refreshStorage = () => {
      DownloadService.getStorageUsage().then(setStorageInfo).catch(() => {});
    };
    refreshStorage();

    getRuntimePlatformInfo()
      .then((info) => {
        if (info.appVersion) setAppVersion(info.appVersion);
      })
      .catch(() => {});

    const unsubSettings = AppStorage.addSettingsListener((next) => setSettings(next));
    const unsubSync = SyncManager.addSyncListener((next) => setSyncStatus(next));
    const unsubMal = MalAuthService.addAuthListener((next) => setMalStatus(next));
    const unsubDownloads = DownloadService.addListListener(refreshStorage);

    return () => {
      unsubSettings();
      unsubSync();
      unsubMal();
      unsubDownloads();
    };
  }, []);

  const paletteName =
    THEME_PALETTES.find((item) => item.id === family)?.name || 'OLED PURO';
  const profileName = syncStatus.profileName?.trim() || 'PROFILO LOCALE';
  const profileInitial = profileName.charAt(0).toUpperCase();
  const hasSyncWarning =
    syncStatus.isPaused ||
    syncStatus.lastErrorKind === 'network' ||
    syncStatus.lastErrorKind === 'proxy_blocked';
  const statusDotColor = syncStatus.isConnected
    ? hasSyncWarning
      ? '#F59E0B'
      : '#22C55E'
    : '#6B7280';
  const malUser = malStatus.username;
  const isMalConnected = malStatus.isConnected;
  const hasRemoteUpdate = Boolean(pendingUpdate?.isUpdateAvailable && pendingUpdate.manifest);

  return (
    <section aria-label="IMPOSTAZIONI" className={styles.pageContainer}>
      <div className={styles.hubHeader}>
        <div>
          <h1 className={styles.hubTitle}>IMPOSTAZIONI</h1>
          <p className={styles.hubSubtitle}>
            KUROTV DESKTOP V{appVersion} • HUB &amp; SPOKE
          </p>
        </div>
      </div>

      {/* KuroSync Hero Card */}
      <div className={styles.heroCard} data-testid="settings-hero-card">
        <div className={styles.heroIdentity}>
          <div
            className={styles.heroAvatar}
            style={{ borderColor: theme.colors.primary, color: theme.colors.text }}
          >
            <span>{profileInitial}</span>
            <span
              className={styles.heroStatusDot}
              style={{ backgroundColor: statusDotColor }}
              aria-hidden="true"
            />
          </div>
          <div className={styles.heroTextGroup}>
            <span className={styles.heroName}>{profileName.toUpperCase()}</span>
            <span className={styles.heroMeta}>
              {syncStatus.isConnected
                ? syncStatus.isPaused
                  ? 'KUROSYNC IN PAUSA'
                  : syncStatus.lastErrorKind === 'network' ||
                      syncStatus.lastErrorKind === 'proxy_blocked'
                    ? 'KUROSYNC CONNESSO • IN ATTESA DI RETE'
                    : `KUROSYNC CONNESSO • ${(syncStatus.serverUrl || '').toUpperCase()}`
                : 'ARCHIVIO LOCALE • COLLEGA KUROSYNC PER SINCRONIZZARE'}
            </span>
          </div>
        </div>

        <button
          type="button"
          className={styles.primaryBtn}
          style={{ backgroundColor: theme.colors.primary, color: primaryContrast }}
          onClick={syncStatus.isConnected ? onOpenProfileModal : onOpenSyncConnect}
          data-testid="settings-hero-action-btn"
        >
          {syncStatus.isConnected ? 'GESTISCI PROFILO' : 'CONNETTI ACCOUNT'}
        </button>
      </div>

      {/* Update Available Banner */}
      {hasRemoteUpdate && pendingUpdate?.manifest && (
        <button
          type="button"
          className={styles.updateBanner}
          onClick={() => onOpenSubpage('about')}
          data-testid="settings-update-banner"
        >
          <div className={styles.updateBannerLeft}>
            <Download size={18} style={{ color: theme.colors.primary, flexShrink: 0 }} aria-hidden="true" />
            <div>
              <span className={styles.updateBannerTitle}>
                AGGIORNAMENTO DISPONIBILE: V{pendingUpdate.manifest.version}
              </span>
              <span className={styles.updateBannerSub}>
                CLICCA PER LEGGERE IL CHANGELOG E INSTALLARE L&apos;AGGIORNAMENTO OTA
              </span>
            </div>
          </div>
          <span
            className={styles.categoryBadge}
            style={{ backgroundColor: theme.colors.primary, color: primaryContrast }}
          >
            APRI
          </span>
        </button>
      )}

      {/* Hub Categories */}
      <div className={styles.categoryList}>
        <SettingsCategoryRow
          icon={<Palette size={18} />}
          label="ASPETTO"
          subtitle={`${paletteName.toUpperCase()} • ${mode === 'dark' ? 'DARK OLED' : 'LIGHT ALTO CONTRASTO'}`}
          onPress={() => onOpenSubpage('appearance')}
          testId="settings-row-appearance"
        />

        <SettingsCategoryRow
          icon={<PlayCircle size={18} />}
          label="RIPRODUZIONE"
          subtitle={`ANISKIP ${settings.aniSkipSettings?.mode?.toUpperCase() || 'MANUALE'} • ${settings.preferredQuality.toUpperCase()} • PLAYER ${(settings.externalPlayer || 'auto').toUpperCase()}`}
          onPress={() => onOpenSubpage('playback')}
          testId="settings-row-playback"
        />

        <SettingsCategoryRow
          icon={<Cloud size={18} />}
          label="SINCRONIZZAZIONE"
          subtitle={
            syncStatus.isConnected
              ? `CONNESSO COME ${profileName.toUpperCase()}`
              : 'DISCONNESSO (TOCCA PER CONFIGURARE KUROSYNC)'
          }
          onPress={() => onOpenSubpage('sync')}
          testId="settings-row-sync"
        />

        <SettingsCategoryRow
          icon={<Laptop size={18} />}
          label="GESTIONE ACCESSI"
          subtitle={
            syncStatus.isConnected
              ? 'DISPOSITIVI DESKTOP, MOBILE, TV & WEB'
              : 'DISPONIBILE CON ACCOUNT KUROSYNC ATTIVO'
          }
          onPress={() => onOpenSubpage('devices')}
          testId="settings-row-devices"
        />

        <SettingsCategoryRow
          icon={<Sparkles size={18} />}
          iconColor="#2E51A2"
          label="MYANIMELIST"
          subtitle={
            isMalConnected
              ? `CONNESSO COME ${(malUser || 'UTENTE MAL').toUpperCase()}`
              : 'NON CONNESSO (OAUTH 2.0 PKCE)'
          }
          onPress={onOpenMal}
          testId="settings-row-mal"
        />

        <SettingsCategoryRow
          icon={<HardDrive size={18} />}
          label="DOWNLOAD"
          subtitle={`ARCHIVIO OFFLINE: ${storageInfo.appDownloadsFormatted.toUpperCase()}`}
          onPress={() => onOpenSubpage('downloads')}
          testId="settings-row-downloads"
        />

        <SettingsCategoryRow
          icon={<Globe size={18} />}
          label="SORGENTE"
          subtitle={
            settings.customDomain
              ? `DOMINIO ATTIVO: ${(() => {
                  try {
                    return new URL(settings.customDomain).hostname.toUpperCase();
                  } catch {
                    return settings.customDomain.toUpperCase();
                  }
                })()}`
              : `DOMINIO ATTIVO: .${(settings.tld || 'so').toUpperCase()}`
          }
          onPress={() => onOpenSubpage('source')}
          testId="settings-row-source"
        />

        <SettingsCategoryRow
          icon={<History size={18} />}
          label="CRONOLOGIA"
          subtitle={`VISIONI: ${formatRetentionLabel(settings.historyRetentionDays)} • RICERCHE: ${formatRetentionLabel(settings.searchHistoryRetentionDays)}`}
          onPress={() => onOpenSubpage('history')}
          testId="settings-row-history"
        />

        <SettingsCategoryRow
          icon={<Info size={18} />}
          label="INFORMAZIONI"
          subtitle={
            hasRemoteUpdate && pendingUpdate?.manifest
              ? `NUOVA V${pendingUpdate.manifest.version} DISPONIBILE (ATTUALE V${appVersion})`
              : `VERSIONE V${appVersion} • CHANGELOG & OTA`
          }
          badgeText={
            hasRemoteUpdate && pendingUpdate?.manifest
              ? `V${pendingUpdate.manifest.version}`
              : undefined
          }
          onPress={() => onOpenSubpage('about')}
          testId="settings-row-about"
        />
      </div>
    </section>
  );
};
