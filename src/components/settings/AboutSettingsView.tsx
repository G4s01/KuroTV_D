import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CloudDownload,
  FileText,
  RefreshCw,
  RotateCw,
  ShieldCheck,
} from 'lucide-react';
import { CURRENT_CHANGELOG, formatChangelog } from '@/constants/changelog';
import { getDeviceMetadata, type DeviceMetadata } from '@/services/sync/device-info';
import { getRuntimePlatformInfo, type RuntimePlatformInfo } from '@/services/tauri/platform';
import {
  UpdaterService,
  UpdateStore,
  formatBytes,
  usePendingUpdate,
  type UpdateDownloadProgress,
} from '@/services/updater';
import { getContrastTextColor, useTheme } from '@/theme';
import { SettingsHeader } from './SettingsChrome';
import styles from './settings.module.css';

type UpdateUiStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'installed'
  | 'error';

export interface AboutSettingsViewProps {
  onBack: () => void;
  autoStartInstall?: boolean;
  onAutoStartConsumed?: () => void;
}

export const AboutSettingsView: React.FC<AboutSettingsViewProps> = ({
  onBack,
  autoStartInstall = false,
  onAutoStartConsumed,
}) => {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);
  const pendingUpdate = usePendingUpdate();

  const [platformInfo, setPlatformInfo] = React.useState<RuntimePlatformInfo>({
    os: 'linux',
    arch: 'x86_64',
    deviceType: 'desktop',
    appVersion: CURRENT_CHANGELOG.version,
  });
  const [deviceMeta, setDeviceMeta] = React.useState<DeviceMetadata>(() => getDeviceMetadata());
  const [status, setStatus] = React.useState<UpdateUiStatus>(() =>
    pendingUpdate?.isUpdateAvailable && pendingUpdate.manifest ? 'available' : 'idle'
  );
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [progress, setProgress] = React.useState<UpdateDownloadProgress>({
    totalBytes: 0,
    downloadedBytes: 0,
    percentage: 0,
  });
  const [changelogTab, setChangelogTab] = React.useState<'current' | 'new'>(() =>
    pendingUpdate?.isUpdateAvailable && pendingUpdate.manifest ? 'new' : 'current'
  );
  const autoStartTriggeredRef = React.useRef(false);

  React.useEffect(() => {
    let active = true;
    getRuntimePlatformInfo()
      .then((info) => {
        if (active) setPlatformInfo(info);
      })
      .catch(() => {});
    setDeviceMeta(getDeviceMetadata());
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    if (pendingUpdate?.isUpdateAvailable && pendingUpdate.manifest && status === 'idle') {
      setStatus('available');
      setChangelogTab('new');
    }
  }, [pendingUpdate, status]);

  const handleCheckUpdates = React.useCallback(async () => {
    setErrorMessage(null);
    setStatus('checking');
    const result = await UpdaterService.checkForUpdates();
    UpdateStore.setPendingUpdate(result);
    if (result.error) {
      setStatus('error');
      setErrorMessage(result.error);
      return;
    }
    if (result.isUpdateAvailable && result.manifest) {
      setStatus('available');
      setChangelogTab('new');
      return;
    }
    setStatus('up-to-date');
  }, []);

  const handleDownloadAndInstall = React.useCallback(async () => {
    setErrorMessage(null);
    setStatus('downloading');
    setProgress({ totalBytes: 0, downloadedBytes: 0, percentage: 0 });
    try {
      await UpdaterService.downloadAndInstall((nextProgress) => {
        setProgress(nextProgress);
      });
      setStatus('installed');
      UpdateStore.clearPendingUpdate();
    } catch (err) {
      setStatus('error');
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'ERRORE DURANTE IL DOWNLOAD O LA VERIFICA MINISIGN'
      );
    }
  }, []);

  React.useEffect(() => {
    if (
      autoStartInstall &&
      !autoStartTriggeredRef.current &&
      pendingUpdate?.isUpdateAvailable &&
      pendingUpdate.manifest
    ) {
      autoStartTriggeredRef.current = true;
      onAutoStartConsumed?.();
      void handleDownloadAndInstall();
    }
  }, [autoStartInstall, handleDownloadAndInstall, onAutoStartConsumed, pendingUpdate]);

  const hasRemoteUpdate = Boolean(pendingUpdate?.isUpdateAvailable && pendingUpdate.manifest);

  const otaMeta = (() => {
    switch (status) {
      case 'checking':
        return {
          badge: 'VERIFICA',
          accent: theme.colors.primary,
          subtitle: 'INTERROGAZIONE DEL CANALE DESKTOP R2 (/DESKTOP/LATEST.JSON) IN CORSO.',
          statusLabel: 'CONTROLLO IN CORSO',
          icon: <RefreshCw size={20} className={styles.spinIcon} aria-hidden="true" />,
        };
      case 'up-to-date':
        return {
          badge: 'AGGIORNATO',
          accent: '#10B981',
          subtitle: `NESSUN AGGIORNAMENTO PIÙ RECENTE DI V${platformInfo.appVersion} RILEVATO.`,
          statusLabel: `ALLINEATO A V${platformInfo.appVersion}`,
          icon: <CheckCircle2 size={20} aria-hidden="true" />,
        };
      case 'available':
        return {
          badge: `NUOVA V${pendingUpdate?.manifest?.version ?? ''}`,
          accent: theme.colors.primary,
          subtitle: `È DISPONIBILE KUROTV DESKTOP V${pendingUpdate?.manifest?.version ?? ''} CON FIRMA MINISIGN.`,
          statusLabel: `DISPONIBILE V${pendingUpdate?.manifest?.version ?? ''}`,
          icon: <CloudDownload size={20} aria-hidden="true" />,
        };
      case 'downloading':
        return {
          badge: `${progress.percentage}%`,
          accent: theme.colors.primary,
          subtitle: 'SCARICAMENTO DEL PACCHETTO E VERIFICA CRITTOGRAFICA MINISIGN IN CORSO.',
          statusLabel: `DOWNLOAD (${progress.percentage}%)`,
          icon: <CloudDownload size={20} aria-hidden="true" />,
        };
      case 'installed':
        return {
          badge: 'PRONTO',
          accent: '#10B981',
          subtitle: 'INSTALLAZIONE E VERIFICA MINISIGN COMPLETATE. RIAVVIA PER ATTIVARE LA NUOVA VERSIONE.',
          statusLabel: 'RIAVVIO RICHIESTO',
          icon: <RotateCw size={20} aria-hidden="true" />,
        };
      case 'error':
        return {
          badge: 'ERRORE',
          accent: '#EF4444',
          subtitle: 'IMPOSSIBILE COMPLETARE L’OPERAZIONE SUL CANALE OTA DESKTOP.',
          statusLabel: 'VERIFICA FALLITA',
          icon: <AlertCircle size={20} aria-hidden="true" />,
        };
      case 'idle':
      default:
        return {
          badge: 'PRONTO',
          accent: theme.colors.primary,
          subtitle: 'VERIFICA MANUALMENTE NUOVE RELEASE FIRMATE CON MINISIGN SU CLOUDFLARE R2.',
          statusLabel: 'IN ATTESA DI VERIFICA',
          icon: <ShieldCheck size={20} aria-hidden="true" />,
        };
    }
  })();

  const formattedReleaseDate = React.useMemo(() => {
    const raw = pendingUpdate?.manifest?.pubDate;
    if (!raw) return CURRENT_CHANGELOG.releaseDate;
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return CURRENT_CHANGELOG.releaseDate;
    return parsed.toISOString().slice(0, 10);
  }, [pendingUpdate?.manifest?.pubDate]);

  return (
    <section aria-label="INFORMAZIONI E AGGIORNAMENTI" className={styles.pageContainer}>
      <SettingsHeader
        title="INFORMAZIONI & AGGIORNAMENTI"
        subtitle="HARDWARE DESKTOP, CHANGELOG E UPDATER OTA MINISIGN"
        onBack={onBack}
      />

      <div className={styles.cardsGrid}>
        <div className={styles.card}>
          <h2 className={styles.cardTitle}>IDENTITÀ SISTEMA DESKTOP</h2>
          <div className={`${styles.metaGrid} ${styles.metaGridFill}`}>
            <div className={styles.metaItem}>
              <span className={styles.metaLabel}>VERSIONE APPLICAZIONE</span>
              <span className={styles.metaValue} data-testid="about-app-version">
                V{platformInfo.appVersion}
              </span>
            </div>
            <div className={styles.metaItem}>
              <span className={styles.metaLabel}>SISTEMA OPERATIVO &amp; ARCH</span>
              <span className={styles.metaValue} data-testid="about-os-arch">
                {platformInfo.os.toUpperCase()} ({platformInfo.arch.toUpperCase()})
              </span>
            </div>
            <div className={styles.metaItem}>
              <span className={styles.metaLabel}>DEVICE TYPE &amp; NOME</span>
              <span className={styles.metaValue} data-testid="about-device-meta">
                {deviceMeta.deviceType.toUpperCase()} • {deviceMeta.deviceName.toUpperCase()}
              </span>
            </div>
            <div className={styles.metaItem}>
              <span className={styles.metaLabel}>CANALE OTA DESKTOP</span>
              <span className={styles.metaValue}>R2 /DESKTOP/LATEST.JSON (MINISIGN)</span>
            </div>
          </div>
        </div>

        <div className={styles.card}>
          <div className={styles.changelogHeader}>
            <h2 className={styles.cardTitle}>
              <FileText
                size={15}
                style={{ color: theme.colors.primary, verticalAlign: 'middle', marginRight: 6 }}
                aria-hidden="true"
              />
              {hasRemoteUpdate && changelogTab === 'new'
                ? `CHANGELOG V${pendingUpdate?.manifest?.version} (NUOVO)`
                : `CHANGELOG V${platformInfo.appVersion} (CORRENTE)`}
            </h2>

            {hasRemoteUpdate && (
              <div className={styles.changelogTabs}>
                <button
                  type="button"
                  className={styles.changelogTabBtn}
                  data-testid="changelog-tab-new"
                  style={
                    changelogTab === 'new'
                      ? {
                          backgroundColor: theme.colors.primary,
                          borderColor: theme.colors.primary,
                          color: primaryContrast,
                        }
                      : undefined
                  }
                  onClick={() => setChangelogTab('new')}
                >
                  NUOVA V{pendingUpdate?.manifest?.version}
                </button>
                <button
                  type="button"
                  className={styles.changelogTabBtn}
                  data-testid="changelog-tab-current"
                  style={
                    changelogTab === 'current'
                      ? {
                          backgroundColor: theme.colors.primary,
                          borderColor: theme.colors.primary,
                          color: primaryContrast,
                        }
                      : undefined
                  }
                  onClick={() => setChangelogTab('current')}
                >
                  CORRENTE
                </button>
              </div>
            )}
          </div>

          <pre className={`${styles.changelogPre} ${styles.changelogPreFill}`} data-testid="about-changelog-text">
            {hasRemoteUpdate && changelogTab === 'new'
              ? (pendingUpdate?.manifest?.releaseNotes || 'NESSUNA NOTA DI RILASCIO DISPONIBILE.').toUpperCase()
              : formatChangelog(CURRENT_CHANGELOG)}
          </pre>
        </div>
      </div>

      <div className={`${styles.card} ${styles.otaCard}`}>
        <div className={styles.otaMainRow}>
          <div className={styles.otaIdentity}>
            <div
              className={styles.otaIconBox}
              style={{
                color: otaMeta.accent,
                borderColor: `color-mix(in srgb, ${otaMeta.accent} 45%, var(--kuro-border, #2a2a2a))`,
                backgroundColor: `color-mix(in srgb, ${otaMeta.accent} 12%, var(--kuro-card, #0d0d0d))`,
              }}
            >
              {otaMeta.icon}
            </div>
            <div className={styles.otaTextGroup}>
              <div className={styles.otaTitleRow}>
                <h2 className={styles.cardTitle}>AGGIORNAMENTI OTA IN-APP</h2>
                <span
                  className={styles.otaStatusPill}
                  style={{
                    color: otaMeta.accent,
                    borderColor: `color-mix(in srgb, ${otaMeta.accent} 50%, var(--kuro-border, #2a2a2a))`,
                    backgroundColor: `color-mix(in srgb, ${otaMeta.accent} 12%, var(--kuro-card, #0d0d0d))`,
                  }}
                >
                  {otaMeta.badge}
                </span>
              </div>
              <p className={styles.otaSubtitle}>{otaMeta.subtitle}</p>
            </div>
          </div>

          <div className={styles.otaActions}>
            {status === 'available' && pendingUpdate?.manifest ? (
              <button
                type="button"
                className={styles.primaryBtn}
                style={{ backgroundColor: theme.colors.primary, color: primaryContrast }}
                onClick={() => void handleDownloadAndInstall()}
                data-testid="ota-install-btn"
              >
                <CloudDownload size={15} aria-hidden="true" />
                <span>AGGIORNA A V{pendingUpdate.manifest.version}</span>
              </button>
            ) : null}

            {status === 'installed' ? (
              <button
                type="button"
                className={styles.primaryBtn}
                style={{ backgroundColor: theme.colors.primary, color: primaryContrast }}
                onClick={() => void UpdaterService.relaunchApp()}
                data-testid="ota-relaunch-btn"
              >
                <RotateCw size={15} aria-hidden="true" />
                <span>RIAVVIA KUROTV DESKTOP</span>
              </button>
            ) : null}

            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={status === 'checking' || status === 'downloading'}
              onClick={() => void handleCheckUpdates()}
              data-testid="ota-check-btn"
            >
              <RefreshCw
                size={14}
                className={status === 'checking' ? styles.spinIcon : undefined}
                aria-hidden="true"
              />
              <span>
                {status === 'checking'
                  ? 'VERIFICA IN CORSO...'
                  : 'VERIFICA AGGIORNAMENTI'}
              </span>
            </button>
          </div>
        </div>

        <div className={styles.otaMetaStrip}>
          <div className={styles.metaItem}>
            <span className={styles.metaLabel}>VERSIONE INSTALLATA</span>
            <span className={styles.metaValue}>V{platformInfo.appVersion}</span>
          </div>
          <div className={styles.metaItem}>
            <span className={styles.metaLabel}>
              {hasRemoteUpdate ? 'ULTIMA RELEASE RILEVATA' : 'DATA RELEASE CORRENTE'}
            </span>
            <span className={styles.metaValue}>
              {hasRemoteUpdate && pendingUpdate?.manifest
                ? `V${pendingUpdate.manifest.version} • ${formattedReleaseDate}`
                : CURRENT_CHANGELOG.releaseDate}
            </span>
          </div>
          <div className={styles.metaItem}>
            <span className={styles.metaLabel}>SICUREZZA &amp; STATO</span>
            <span className={styles.metaValue}>MINISIGN • {otaMeta.statusLabel}</span>
          </div>
        </div>

        {status === 'downloading' && (
          <div className={styles.otaProgressWrap} data-testid="ota-progress-box">
            <div className={styles.otaStatusRow}>
              <span>SCARICAMENTO &amp; VERIFICA MINISIGN IN CORSO...</span>
              <span>
                {progress.percentage}%{' '}
                {progress.totalBytes > 0
                  ? `(${formatBytes(progress.downloadedBytes)} / ${formatBytes(progress.totalBytes)})`
                  : ''}
              </span>
            </div>
            <div className={styles.otaProgressTrack}>
              <div
                className={styles.otaProgressFill}
                style={{
                  width: `${progress.percentage}%`,
                  backgroundColor: theme.colors.primary,
                }}
              />
            </div>
          </div>
        )}

        {status === 'up-to-date' && (
          <div className={`${styles.noticeBox} ${styles.noticeBoxSuccess}`} role="status" data-testid="ota-up-to-date">
            <CheckCircle2 size={15} aria-hidden="true" />
            <span>APP AGGIORNATA ALL&apos;ULTIMA VERSIONE (V{platformInfo.appVersion}).</span>
          </div>
        )}

        {status === 'installed' && (
          <div className={`${styles.noticeBox} ${styles.noticeBoxSuccess}`} role="status" data-testid="ota-installed">
            <CheckCircle2 size={15} aria-hidden="true" />
            <span>AGGIORNAMENTO INSTALLATO E VERIFICATO CON MINISIGN. RIAVVIA L&apos;APP PER COMPLETARE.</span>
          </div>
        )}

        {status === 'error' && errorMessage && (
          <div className={styles.errorBox} role="alert" data-testid="ota-error-box">
            <AlertCircle size={15} aria-hidden="true" />
            <span>{errorMessage.toUpperCase()}</span>
          </div>
        )}
      </div>
    </section>
  );
};
