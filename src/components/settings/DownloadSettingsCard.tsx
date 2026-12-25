import React from 'react';
import {
  ArrowRight,
  CloudDownload,
  Folder,
  FolderOpen,
  HardDrive,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { ConfirmModal } from '@/components/ConfirmModal';
import { SettingsToggleRow } from './SettingsChrome';
import {
  DownloadService,
  type DownloadSettings,
  type StorageUsageInfo,
} from '@/services/downloads';
import { useTheme } from '@/theme';
import styles from './DownloadSettingsCard.module.css';

export interface DownloadSettingsCardProps {
  onOpenDownloadsScreen: () => void;
}

export const DownloadSettingsCard: React.FC<DownloadSettingsCardProps> = ({
  onOpenDownloadsScreen,
}) => {
  const { theme } = useTheme();
  const [settings, setSettings] = React.useState<DownloadSettings>(() =>
    DownloadService.getSettings()
  );
  const [storageInfo, setStorageInfo] = React.useState<StorageUsageInfo>({
    appDownloadsBytes: 0,
    appDownloadsFormatted: '0 B',
  });
  const [confirmClearOpen, setConfirmClearOpen] = React.useState(false);
  const [dirError, setDirError] = React.useState<string | null>(null);

  const refreshStorage = React.useCallback(() => {
    DownloadService.getStorageUsage().then(setStorageInfo).catch(() => {});
  }, []);

  React.useEffect(() => {
    refreshStorage();
    const unsubSettings = DownloadService.addSettingsListener((next) => {
      setSettings(next);
      refreshStorage();
    });
    const unsubList = DownloadService.addListListener(() => {
      refreshStorage();
    });
    return () => {
      unsubSettings();
      unsubList();
    };
  }, [refreshStorage]);

  const isCustomDir = Boolean(settings.customDirectoryUri);
  const activeDirPath =
    settings.customDirectoryUri ||
    storageInfo.activeDirectory ||
    'app_data_dir/downloads';

  const handleChangeDirectory = async () => {
    setDirError(null);
    try {
      await DownloadService.chooseCustomDirectory();
    } catch (err) {
      setDirError(
        err instanceof Error
          ? err.message
          : 'IMPOSSIBILE IMPOSTARE LA CARTELLA SELEZIONATA'
      );
    }
  };

  const handleResetDirectory = async () => {
    setDirError(null);
    await DownloadService.setCustomDirectoryPath(null);
  };

  return (
    <>
      <div className={styles.card} data-testid="download-settings-card">
        <div className={styles.headerRow}>
          <div className={styles.titleGroup}>
            <CloudDownload
              size={18}
              style={{ color: theme.colors.primary }}
              aria-hidden="true"
            />
            <h2 className={styles.title}>DOWNLOAD OFFLINE &amp; CARTELLA</h2>
          </div>

          <button
            type="button"
            className={styles.openBtn}
            style={{ color: theme.colors.primary }}
            onClick={onOpenDownloadsScreen}
            data-testid="settings-open-downloads-btn"
          >
            <span>APRI SCARICATI</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.statsRow}>
          <div className={styles.statTile}>
            <span className={styles.statLabel}>SPAZIO OCCUPATO</span>
            <strong className={styles.statValue} style={{ color: theme.colors.primary }}>
              {storageInfo.appDownloadsFormatted}
            </strong>
          </div>
          {storageInfo.freeDiskFormatted && (
            <div className={styles.statTile}>
              <span className={styles.statLabel}>SPAZIO LIBERO SU DISCO</span>
              <strong className={styles.statValue}>{storageInfo.freeDiskFormatted}</strong>
            </div>
          )}
        </div>

        <span className={styles.subLabel}>CARTELLA DI DESTINAZIONE</span>
        <div
          className={styles.dirBox}
          style={isCustomDir ? { borderColor: theme.colors.primary } : undefined}
        >
          {isCustomDir ? (
            <Folder
              size={18}
              style={{ color: theme.colors.primary, flexShrink: 0 }}
              aria-hidden="true"
            />
          ) : (
            <HardDrive
              size={18}
              style={{ color: 'var(--kuro-text-secondary)', flexShrink: 0 }}
              aria-hidden="true"
            />
          )}

          <div className={styles.dirMeta}>
            <span className={styles.dirPath} title={activeDirPath}>
              {activeDirPath}
            </span>
            <span
              className={styles.dirBadge}
              style={{
                color: isCustomDir
                  ? theme.colors.primary
                  : 'var(--kuro-text-secondary)',
              }}
            >
              {isCustomDir
                ? 'CARTELLA PERSONALIZZATA'
                : 'CARTELLA PREDEFINITA APP'}
            </span>
          </div>
        </div>

        {dirError && (
          <span
            role="alert"
            style={{ color: '#f87171', fontSize: '11px', fontWeight: 700 }}
          >
            {dirError}
          </span>
        )}

        <span className={styles.subLabel}>OPZIONI DOWNLOAD</span>
        <SettingsToggleRow
          title="CONFERMA DOWNLOAD SINGOLO EPISODIO"
          description="MOSTRA UN MODALE DI CONFERMA PRIMA DI AVVIARE IL DOWNLOAD CLICCANDO SU UN EPISODIO NELLA SCHEDA DETTAGLI"
          checked={settings.confirmSingleEpisodeDownload}
          onChange={(checked) =>
            DownloadService.setConfirmSingleEpisodeDownload(checked)
          }
          testId="settings-confirm-single-download-toggle"
          className={styles.toggleRowSurface}
        />

        <div className={styles.buttonRow}>
          <button
            type="button"
            className={styles.actionBtn}
            style={{
              borderColor: theme.colors.primary,
              color: theme.colors.primary,
            }}
            onClick={() => void handleChangeDirectory()}
            data-testid="settings-change-download-dir"
          >
            <FolderOpen size={15} aria-hidden="true" />
            <span>CAMBIA CARTELLA</span>
          </button>

          {isCustomDir && (
            <button
              type="button"
              className={styles.actionBtn}
              onClick={() => void handleResetDirectory()}
              data-testid="settings-reset-download-dir"
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>RIPRISTINA PREDEFINITA</span>
            </button>
          )}

          <button
            type="button"
            className={styles.dangerBtn}
            onClick={() => setConfirmClearOpen(true)}
            data-testid="settings-clear-all-downloads"
          >
            <Trash2 size={14} aria-hidden="true" />
            <span>SVUOTA DOWNLOAD</span>
          </button>
        </div>
      </div>

      <ConfirmModal
        visible={confirmClearOpen}
        title="SVUOTA TUTTI I DOWNLOAD"
        message="QUESTA AZIONE ANNULLERÀ I DOWNLOAD IN CORSO E RIMUOVERÀ TUTTI I FILE OFFLINE DAL DISCO."
        variant="danger"
        confirmText="SVUOTA TUTTO"
        cancelText="ANNULLA"
        onConfirm={() => {
          setConfirmClearOpen(false);
          void DownloadService.clearAllDownloads();
        }}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </>
  );
};
