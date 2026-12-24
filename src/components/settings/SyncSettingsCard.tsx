import React from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  CheckCircle2,
  ChevronRight,
  Cloud,
  CloudOff,
  ExternalLink,
  Globe,
  KeyRound,
  LogOut,
  PauseCircle,
  QrCode,
  RefreshCw,
  Shield,
  ShieldCheck,
  Tv,
} from 'lucide-react';
import { ConfirmModal } from '@/components/ConfirmModal';
import {
  KUROSYNC_GITHUB_REPO_URL,
  SyncManager,
  type SyncStatus,
} from '@/services/sync';
import { openExternalUrl } from '@/services/tauri/platform';
import { getContrastTextColor, useTheme } from '@/theme';
import { AuthorizeTvModal } from './AuthorizeTvModal';
import { SyncConnectModal, type SyncConnectTab } from './SyncConnectModal';
import { SyncProfileModal } from './SyncProfileModal';
import styles from './sync.module.css';

export interface SyncSettingsCardProps {
  onOpenDevicesScreen: () => void;
}

function formatSyncTime(timestamp: number | null): string {
  if (!timestamp) return 'MAI';
  const date = new Date(timestamp);
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  const timeStr = date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  if (isToday) return `OGGI ALLE ${timeStr}`;
  const dateStr = date.toLocaleDateString([], {
    day: '2-digit',
    month: '2-digit',
  });
  return `${dateStr} ALLE ${timeStr}`;
}

export const SyncSettingsCard: React.FC<SyncSettingsCardProps> = React.memo(
  ({ onOpenDevicesScreen }) => {
    const { theme } = useTheme();
    const [syncStatus, setSyncStatus] = React.useState<SyncStatus>(() =>
      SyncManager.getStatus()
    );
    const [isConnectOpen, setIsConnectOpen] = React.useState(false);
    const [connectTab, setConnectTab] = React.useState<SyncConnectTab>('manual');
    const [isProfileOpen, setIsProfileOpen] = React.useState(false);
    const [isTvOpen, setIsTvOpen] = React.useState(false);
    const [isDisconnectOpen, setIsDisconnectOpen] = React.useState(false);
    const [feedback, setFeedback] = React.useState<{
      text: string;
      tone: 'success' | 'warning' | 'error';
    } | null>(null);

    React.useEffect(() => {
      return SyncManager.addSyncListener(setSyncStatus);
    }, []);

    const primaryContrast = getContrastTextColor(theme.colors.primary);
    const isProxyBlockedVisible = Boolean(
      syncStatus.isConnected &&
        !syncStatus.isPaused &&
        syncStatus.lastErrorKind === 'proxy_blocked' &&
        !syncStatus.isErrorDismissed
    );

    const statusColor = !syncStatus.isConnected
      ? 'var(--kuro-text-secondary)'
      : syncStatus.isPaused || isProxyBlockedVisible
      ? '#F59E0B'
      : '#10B981';

    const statusLabel = !syncStatus.isConnected
      ? 'NON ATTIVO'
      : syncStatus.isPaused
      ? 'IN PAUSA'
      : isProxyBlockedVisible
      ? 'ERRORE SYNC'
      : 'CONNESSO';

    const handleSyncNow = async () => {
      setFeedback(null);
      const res = await SyncManager.performFullSync(undefined, false, {
        manual: true,
      });
      if (res.ok) {
        setFeedback({
          text: `SINCRONIZZAZIONE COMPLETATA (+${res.upserts} AGGIORNATI, -${res.deletions} RIMOSSI)`,
          tone: 'success',
        });
      } else {
        setFeedback({
          text: res.error || 'ERRORE DI SINCRONIZZAZIONE',
          tone: res.isProxyBlocked ? 'warning' : 'error',
        });
      }
    };

    return (
      <>
        <div className={styles.card} data-testid="sync-settings-card">
          <div className={styles.headerRow}>
            <div className={styles.titleGroup}>
              {!syncStatus.isConnected ? (
                <CloudOff
                  size={18}
                  style={{ color: statusColor }}
                  aria-hidden="true"
                />
              ) : isProxyBlockedVisible ? (
                <Shield
                  size={18}
                  style={{ color: statusColor }}
                  aria-hidden="true"
                />
              ) : (
                <Cloud
                  size={18}
                  style={{ color: statusColor }}
                  aria-hidden="true"
                />
              )}
              <h2 className={styles.title}>KUROSYNC</h2>
            </div>

            <div
              className={styles.statusPill}
              style={{
                borderColor: syncStatus.isConnected
                  ? statusColor
                  : 'var(--kuro-border)',
                color: statusColor,
              }}
              data-testid="sync-status-pill"
            >
              <span
                className={styles.statusDot}
                style={{ backgroundColor: statusColor }}
                aria-hidden="true"
              />
              <span>{statusLabel}</span>
            </div>
          </div>

          {syncStatus.isConnected ? (
            <>
              <div className={styles.kvRow}>
                <span className={styles.kvLabel}>SERVER</span>
                <span className={styles.kvValue}>
                  {syncStatus.serverUrl.replace(/^https?:\/\//, '')}
                </span>
              </div>

              <button
                type="button"
                className={styles.kvBtnRow}
                onClick={() => setIsProfileOpen(true)}
                data-testid="sync-open-profile-modal-btn"
              >
                <span className={styles.kvLabel}>PROFILO</span>
                <span className={styles.titleGroup}>
                  <strong style={{ color: theme.colors.primary, fontSize: '12px' }}>
                    {syncStatus.profileName.toUpperCase()}
                  </strong>
                  <span
                    className={styles.changeBadge}
                    style={{
                      backgroundColor: `${theme.colors.primary}22`,
                      color: theme.colors.primary,
                    }}
                  >
                    <ArrowLeftRight size={11} aria-hidden="true" />
                    <span>CAMBIA</span>
                  </span>
                </span>
              </button>

              <div className={styles.kvRow}>
                <span className={styles.kvLabel}>ULTIMO SYNC</span>
                <span className={styles.kvValue}>
                  {formatSyncTime(syncStatus.lastSyncTime)}
                </span>
              </div>

              {syncStatus.pendingCount > 0 && (
                <div className={styles.kvRow}>
                  <span className={styles.kvLabel}>MODIFICHE IN CODA</span>
                  <span
                    className={styles.kvValue}
                    style={{ color: '#FBBF24' }}
                  >
                    {syncStatus.pendingCount} IN ATTESA
                  </span>
                </div>
              )}

              <button
                type="button"
                role="switch"
                aria-checked={syncStatus.isPaused}
                className={styles.pauseRow}
                style={
                  syncStatus.isPaused ? { borderColor: '#F59E0B' } : undefined
                }
                onClick={() => {
                  setFeedback(null);
                  SyncManager.setPaused(!syncStatus.isPaused);
                }}
                data-testid="sync-pause-toggle"
              >
                <div className={styles.pauseLeft}>
                  <PauseCircle
                    size={18}
                    style={{
                      color: syncStatus.isPaused
                        ? '#F59E0B'
                        : 'var(--kuro-text-secondary)',
                    }}
                    aria-hidden="true"
                  />
                  <div>
                    <span className={styles.pauseTitle}>
                      PAUSA SINCRONIZZAZIONE
                    </span>
                    <span className={styles.pauseSub}>
                      {syncStatus.isPaused
                        ? 'SOSPESA • DATI SALVATI IN LOCALE'
                        : 'SOSPENDI SINCRONIZZAZIONE AUTOMATICA'}
                    </span>
                  </div>
                </div>
                <span
                  className={styles.switchPill}
                  style={
                    syncStatus.isPaused
                      ? {
                          backgroundColor: '#F59E0B',
                          borderColor: '#F59E0B',
                          color: getContrastTextColor('#F59E0B'),
                        }
                      : { color: 'var(--kuro-text-secondary)' }
                  }
                >
                  {syncStatus.isPaused ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                className={styles.kvBtnRow}
                onClick={onOpenDevicesScreen}
                data-testid="sync-open-devices-btn"
              >
                <span className={styles.titleGroup}>
                  <ShieldCheck
                    size={17}
                    style={{ color: theme.colors.primary, flexShrink: 0 }}
                    aria-hidden="true"
                  />
                  <span className={styles.kvBtnTextGroup}>
                    <strong style={{ fontSize: '12px' }}>GESTIONE ACCESSI</strong>
                    <span className={styles.kvBtnSub}>
                      DISPOSITIVI DESKTOP, MOBILE, TV &amp; WEB
                    </span>
                  </span>
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>

              {feedback && (
                <div
                  className={styles.noticeBox}
                  style={{
                    borderColor:
                      feedback.tone === 'success'
                        ? '#10B981'
                        : feedback.tone === 'warning'
                        ? '#F59E0B'
                        : '#EF4444',
                    color:
                      feedback.tone === 'success'
                        ? '#34D399'
                        : feedback.tone === 'warning'
                        ? '#FBBF24'
                        : '#F87171',
                  }}
                >
                  <CheckCircle2 size={15} aria-hidden="true" />
                  <span>{feedback.text}</span>
                </div>
              )}

              {!feedback && syncStatus.lastError && !syncStatus.isErrorDismissed && (
                <div
                  className={styles.noticeBox}
                  style={{
                    borderColor: isProxyBlockedVisible ? '#F59E0B' : '#EF4444',
                    color: isProxyBlockedVisible ? '#FBBF24' : '#F87171',
                  }}
                >
                  <AlertCircle size={15} aria-hidden="true" />
                  <span>{syncStatus.lastError}</span>
                </div>
              )}

              <div className={styles.actionsRow}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  style={{
                    backgroundColor: theme.colors.primary,
                    color: primaryContrast,
                  }}
                  onClick={() => void handleSyncNow()}
                  disabled={syncStatus.isSyncing}
                  data-testid="sync-now-btn"
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  <span>
                    {syncStatus.isSyncing ? 'SINCRONIZZAZIONE...' : 'SINCRONIZZA'}
                  </span>
                </button>

                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setIsTvOpen(true)}
                  data-testid="sync-authorize-tv-btn"
                >
                  <Tv size={15} aria-hidden="true" />
                  <span>AUTORIZZA TV</span>
                </button>

                <button
                  type="button"
                  className={styles.dangerBtn}
                  onClick={() => setIsDisconnectOpen(true)}
                  aria-label="DISCONNETTI KUROSYNC"
                  data-testid="sync-disconnect-btn"
                >
                  <LogOut size={16} aria-hidden="true" />
                </button>
              </div>
            </>
          ) : (
            <>
              <p className={styles.descText}>
                SINCRONIZZA PREFERITI, CRONOLOGIA, PROGRESSI E PROFILI TRA
                DESKTOP, SMARTPHONE E ANDROID TV.
              </p>

              <div className={styles.actionsRow}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  style={{
                    backgroundColor: theme.colors.primary,
                    color: primaryContrast,
                  }}
                  onClick={() => {
                    setConnectTab('browser');
                    setIsConnectOpen(true);
                  }}
                  data-testid="sync-connect-browser-btn"
                >
                  <Globe size={15} aria-hidden="true" />
                  <span>BROWSER</span>
                </button>

                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => {
                    setConnectTab('qr');
                    setIsConnectOpen(true);
                  }}
                  data-testid="sync-connect-qr-btn"
                >
                  <QrCode size={15} aria-hidden="true" />
                  <span>QR / LINK</span>
                </button>

                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => {
                    setConnectTab('manual');
                    setIsConnectOpen(true);
                  }}
                  data-testid="sync-connect-manual-btn"
                >
                  <KeyRound size={15} aria-hidden="true" />
                  <span>MANUALE</span>
                </button>
              </div>
            </>
          )}

          <button
            type="button"
            className={styles.githubLinkBtn}
            onClick={() => void openExternalUrl(KUROSYNC_GITHUB_REPO_URL)}
          >
            <span>REPO &amp; SELF-HOSTING (KUROTV_S)</span>
            <ExternalLink size={14} aria-hidden="true" />
          </button>
        </div>

        <ConfirmModal
          visible={isDisconnectOpen}
          title="DISCONNETTI KUROSYNC"
          message="VUOI DAVVERO DISCONNETTERE KUROSYNC DA QUESTO COMPUTER? I PREFERITI E LA CRONOLOGIA LOCALI RIMARRANNO INVARIATI."
          variant="danger"
          confirmText="DISCONNETTI"
          cancelText="ANNULLA"
          onConfirm={() => {
            setIsDisconnectOpen(false);
            void SyncManager.disconnect();
          }}
          onCancel={() => setIsDisconnectOpen(false)}
        />

        <SyncConnectModal
          visible={isConnectOpen}
          initialTab={connectTab}
          onClose={() => setIsConnectOpen(false)}
          onSuccess={() => setIsConnectOpen(false)}
        />

        <AuthorizeTvModal
          visible={isTvOpen}
          activeProfileName={syncStatus.profileName}
          activeProfileId={syncStatus.profileId}
          onClose={() => setIsTvOpen(false)}
        />

        <SyncProfileModal
          visible={isProfileOpen}
          activeProfileId={syncStatus.profileId}
          onClose={() => setIsProfileOpen(false)}
          onProfileSelected={(profile) => {
            setFeedback({
              text: `PROFILO ATTIVO: ${profile.name.toUpperCase()}`,
              tone: 'success',
            });
          }}
          onProposeLogin={() => {
            setConnectTab('manual');
            setIsConnectOpen(true);
          }}
        />
      </>
    );
  }
);

SyncSettingsCard.displayName = 'SyncSettingsCard';
