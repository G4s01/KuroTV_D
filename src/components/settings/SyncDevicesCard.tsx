import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Globe,
  LogOut,
  Monitor,
  Pencil,
  RefreshCw,
  Smartphone,
  Trash2,
  Tv,
  Users,
  X,
} from 'lucide-react';
import { ConfirmModal } from '@/components/ConfirmModal';
import {
  SyncManager,
  type DeviceItem,
  type ProfileItem,
  type SyncStatus,
} from '@/services/sync';
import { getContrastTextColor, useTheme } from '@/theme';
import {
  computeDeviceSummaryCounts,
  formatDevicePlatformDetail,
  formatDeviceTimestamp,
  getDeviceTypeLabel,
  getOtherActiveDevices,
  groupAndSortDevices,
  isCurrentSyncDevice,
  isDeviceRevoked,
} from './sync-devices-utils';
import styles from './sync.module.css';

export interface SyncDevicesCardProps {
  onDisconnected?: () => void;
}

interface PendingConfirmState {
  visible: boolean;
  title: string;
  message: string;
  confirmText: string;
  onConfirm: () => Promise<void>;
}

function renderPlatformIcon(platformKey: string) {
  switch (platformKey) {
    case 'mobile':
      return <Smartphone size={14} aria-hidden="true" />;
    case 'tv':
      return <Tv size={14} aria-hidden="true" />;
    case 'desktop':
      return <Monitor size={14} aria-hidden="true" />;
    case 'web':
      return <Globe size={14} aria-hidden="true" />;
    default:
      return <Cpu size={14} aria-hidden="true" />;
  }
}

export const SyncDevicesCard: React.FC<SyncDevicesCardProps> = React.memo(
  ({ onDisconnected }) => {
    const { theme } = useTheme();
    const renameDialogRef = React.useRef<HTMLDialogElement>(null);

    const [devices, setDevices] = React.useState<DeviceItem[]>([]);
    const [profiles, setProfiles] = React.useState<ProfileItem[]>([]);
    const [currentDeviceId, setCurrentDeviceId] = React.useState<string>(() =>
      SyncManager.getCurrentDeviceId()
    );
    const [syncStatus, setSyncStatus] = React.useState<SyncStatus>(() =>
      SyncManager.getStatus()
    );
    const [isLoading, setIsLoading] = React.useState(true);
    const [busyDeviceId, setBusyDeviceId] = React.useState<string | null>(null);
    const [isBulkBusy, setIsBulkBusy] = React.useState(false);
    const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
    const [feedbackMsg, setFeedbackMsg] = React.useState<string | null>(null);

    const [renamingDevice, setRenamingDevice] =
      React.useState<DeviceItem | null>(null);
    const [renameValue, setRenameValue] = React.useState('');
    const [isSavingRename, setIsSavingRename] = React.useState(false);
    const [renameError, setRenameError] = React.useState<string | null>(null);

    const [confirmState, setConfirmState] =
      React.useState<PendingConfirmState>({
        visible: false,
        title: '',
        message: '',
        confirmText: 'CONFERMA',
        onConfirm: async () => {},
      });

    const primaryContrast = getContrastTextColor(theme.colors.primary);

    React.useEffect(() => {
      return SyncManager.addSyncListener(setSyncStatus);
    }, []);

    const loadDevices = React.useCallback(async () => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const [devRes, profList] = await Promise.all([
          SyncManager.listDevices(),
          SyncManager.listProfiles().catch(() => [] as ProfileItem[]),
        ]);
        if (profList.length > 0) {
          setProfiles(profList);
        }
        if (devRes.ok) {
          setDevices(devRes.devices);
          setCurrentDeviceId(
            devRes.currentDeviceId || SyncManager.getCurrentDeviceId()
          );
        } else {
          setErrorMsg(devRes.error || 'IMPOSSIBILE RECUPERARE I DISPOSITIVI');
          if (devRes.wasLoggedOut) {
            onDisconnected?.();
          }
        }
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'ERRORE DI RETE NEL CARICAMENTO DISPOSITIVI'
        );
      } finally {
        setIsLoading(false);
      }
    }, [onDisconnected]);

    React.useEffect(() => {
      void loadDevices();
    }, [loadDevices]);

    React.useEffect(() => {
      const dialog = renameDialogRef.current;
      if (!dialog) return;
      if (renamingDevice) {
        if (!dialog.open && typeof dialog.showModal === 'function') {
          dialog.showModal();
        }
      } else if (dialog.open && typeof dialog.close === 'function') {
        dialog.close();
      }
    }, [renamingDevice]);

    const profileGroups = React.useMemo(
      () =>
        groupAndSortDevices(devices, {
          activeProfileId: syncStatus.profileId,
          activeProfileName: syncStatus.profileName,
          currentDeviceId,
        }),
      [devices, syncStatus.profileId, syncStatus.profileName, currentDeviceId]
    );

    const counts = React.useMemo(
      () => computeDeviceSummaryCounts(devices, profileGroups.length),
      [devices, profileGroups.length]
    );

    const otherActiveDevices = React.useMemo(
      () => getOtherActiveDevices(devices, currentDeviceId),
      [devices, currentDeviceId]
    );

    const handleSaveRename = async () => {
      if (!renamingDevice || isSavingRename) return;
      const trimmed = renameValue.trim();
      if (!trimmed) {
        setRenameError('INSERISCI UN NOME VALIDO');
        return;
      }

      setIsSavingRename(true);
      setRenameError(null);
      try {
        const res = await SyncManager.updateDevice(renamingDevice.id, {
          name: trimmed.slice(0, 50),
        });
        if (res.ok) {
          setRenamingDevice(null);
          setFeedbackMsg(`DISPOSITIVO RINOMINATO IN "${trimmed.slice(0, 50)}"`);
          await loadDevices();
        } else {
          setRenameError(res.error || 'IMPOSSIBILE RINOMINARE IL DISPOSITIVO');
          if (res.wasLoggedOut) {
            setRenamingDevice(null);
            onDisconnected?.();
          }
        }
      } finally {
        setIsSavingRename(false);
      }
    };

    const handleReassignProfile = async (
      device: DeviceItem,
      nextProfileId: string
    ) => {
      if (!nextProfileId || nextProfileId === device.profile_id) return;
      setBusyDeviceId(device.id);
      setErrorMsg(null);
      try {
        const res = await SyncManager.updateDevice(device.id, {
          profileId: nextProfileId,
        });
        if (res.ok) {
          setFeedbackMsg(`PROFILO DI "${device.name}" AGGIORNATO`);
          await loadDevices();
        } else {
          setErrorMsg(res.error || 'IMPOSSIBILE RIASSEGNARE IL PROFILO');
          if (res.wasLoggedOut) onDisconnected?.();
        }
      } finally {
        setBusyDeviceId(null);
      }
    };

    const handleConfirmRevokeDevice = (
      device: DeviceItem,
      isCurrent: boolean
    ) => {
      if (busyDeviceId || isBulkBusy) return;
      const message = isCurrent
        ? `ATTENZIONE: "${device.name}" È QUESTO COMPUTER ATTUALMENTE IN USO.\n\nREVOCANDO QUESTA SESSIONE IL TOKEN LOCALE VERRÀ INVALIDATO E SARAI DISCONNESSO DA KUROSYNC. CONTINUARE?`
        : `DISCONNETTERE "${device.name}" (${getDeviceTypeLabel(
            device.device_type
          )})? LA SESSIONE VERRÀ REVOCATA IMMEDIATAMENTE.`;

      setConfirmState({
        visible: true,
        title: isCurrent
          ? 'DISCONNETTI QUESTO DISPOSITIVO'
          : 'DISCONNETTI DISPOSITIVO',
        message,
        confirmText: 'DISCONNETTI',
        onConfirm: async () => {
          setConfirmState((s) => ({ ...s, visible: false }));
          setBusyDeviceId(device.id);
          setErrorMsg(null);
          try {
            const res = await SyncManager.revokeDevice(device.id);
            if (res.ok) {
              if (isCurrent) {
                await SyncManager.disconnect();
                onDisconnected?.();
                return;
              }
              setFeedbackMsg(`SESSIONE "${device.name}" DISCONNESSA`);
              await loadDevices();
            } else {
              setErrorMsg(
                res.error || 'IMPOSSIBILE DISCONNETTERE IL DISPOSITIVO'
              );
              if (res.wasLoggedOut) onDisconnected?.();
            }
          } finally {
            setBusyDeviceId(null);
          }
        },
      });
    };

    const handleConfirmDeletePermanent = (device: DeviceItem) => {
      setConfirmState({
        visible: true,
        title: 'ELIMINA DEFINITIVAMENTE',
        message: `ELIMINARE DEFINITIVAMENTE IL RECORD DI "${device.name}"?`,
        confirmText: 'ELIMINA',
        onConfirm: async () => {
          setConfirmState((s) => ({ ...s, visible: false }));
          setBusyDeviceId(device.id);
          try {
            const res = await SyncManager.deleteDevicePermanently(device.id);
            if (res.ok) {
              setFeedbackMsg(`"${device.name}" ELIMINATO DEFINITIVAMENTE`);
              await loadDevices();
            } else {
              setErrorMsg(res.error || 'IMPOSSIBILE ELIMINARE IL DISPOSITIVO');
              if (res.wasLoggedOut) onDisconnected?.();
            }
          } finally {
            setBusyDeviceId(null);
          }
        },
      });
    };

    const handleConfirmRevokeAllOther = () => {
      if (otherActiveDevices.length === 0) return;
      setConfirmState({
        visible: true,
        title: 'DISCONNETTI TUTTI GLI ALTRI',
        message: `DISCONNETTERE TUTTI GLI ALTRI ${otherActiveDevices.length} DISPOSITIVI ATTIVI (MOBILE, TV, DESKTOP E WEB)?`,
        confirmText: 'DISCONNETTI TUTTI',
        onConfirm: async () => {
          setConfirmState((s) => ({ ...s, visible: false }));
          setIsBulkBusy(true);
          try {
            const webTargets = otherActiveDevices.filter(
              (d) => (d.device_type || '').trim().toLowerCase() === 'web'
            );
            const nonWebTargets = otherActiveDevices.filter(
              (d) => (d.device_type || '').trim().toLowerCase() !== 'web'
            );

            let revoked = 0;
            if (webTargets.length > 0) {
              const webRes = await SyncManager.revokeWebSessions({
                includeCurrent: false,
              });
              if (webRes.ok) revoked += webRes.revokedCount;
            }
            for (const dev of nonWebTargets) {
              const r = await SyncManager.revokeDevice(dev.id);
              if (r.ok) revoked += 1;
            }
            setFeedbackMsg(`${revoked} SESSIONI DISCONNESSE`);
            await loadDevices();
          } finally {
            setIsBulkBusy(false);
          }
        },
      });
    };

    const handleConfirmPurgeRevoked = () => {
      if (counts.revokedTotal === 0) return;
      setConfirmState({
        visible: true,
        title: 'PULISCI DISCONNESSI',
        message: `ELIMINARE DEFINITIVAMENTE TUTTI I ${counts.revokedTotal} RECORD DISCONNESSI?`,
        confirmText: 'PULISCI TUTTO',
        onConfirm: async () => {
          setConfirmState((s) => ({ ...s, visible: false }));
          setIsBulkBusy(true);
          try {
            const res = await SyncManager.purgeRevokedDevices();
            if (res.ok) {
              setFeedbackMsg(`${res.purgedCount} RECORD DISCONNESSI RIMOSSI`);
              await loadDevices();
            } else {
              setErrorMsg(res.error || 'PULIZIA FALLITA');
            }
          } finally {
            setIsBulkBusy(false);
          }
        },
      });
    };

    return (
      <div
        style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
        data-testid="sync-devices-card"
      >
        <div className={styles.headerRow}>
          <div className={styles.statsRow}>
            <span
              className={styles.statPill}
              style={{ borderColor: '#10B981', color: '#34D399' }}
            >
              ATTIVI: {counts.activeTotal}
            </span>
            <span className={styles.statPill}>
              <Users size={12} aria-hidden="true" /> PROFILI:{' '}
              {counts.profileCount}
            </span>
            {counts.revokedTotal > 0 && (
              <span
                className={styles.statPill}
                style={{ borderColor: '#EF4444', color: '#F87171' }}
              >
                DISCONNESSI: {counts.revokedTotal}
              </span>
            )}
          </div>

          <div className={styles.actionsRow}>
            <button
              type="button"
              className={styles.secondaryBtn}
              style={{ flex: 'none' }}
              onClick={() => void loadDevices()}
              disabled={isLoading || isBulkBusy}
              aria-label="AGGIORNA DISPOSITIVI"
            >
              <RefreshCw size={14} aria-hidden="true" />
              <span>AGGIORNA</span>
            </button>

            {otherActiveDevices.length > 0 && (
              <button
                type="button"
                className={styles.dangerBtn}
                onClick={handleConfirmRevokeAllOther}
                disabled={isBulkBusy}
              >
                <LogOut size={14} aria-hidden="true" />
                <span>DISCONNETTI TUTTI</span>
              </button>
            )}

            {counts.revokedTotal > 0 && (
              <button
                type="button"
                className={styles.dangerBtn}
                onClick={handleConfirmPurgeRevoked}
                disabled={isBulkBusy}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>PULISCI DISCONNESSI</span>
              </button>
            )}
          </div>
        </div>

        {feedbackMsg && (
          <div
            className={styles.noticeBox}
            style={{ borderColor: '#10B981', color: '#34D399' }}
          >
            <CheckCircle2 size={15} aria-hidden="true" />
            <span>{feedbackMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div
            className={styles.noticeBox}
            style={{ borderColor: '#EF4444', color: '#F87171' }}
            role="alert"
          >
            <AlertCircle size={15} aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {isLoading && devices.length === 0 ? (
          <div className={styles.card}>
            <p className={styles.descText}>CARICAMENTO DISPOSITIVI...</p>
          </div>
        ) : profileGroups.length === 0 ? (
          <div className={styles.card}>
            <p className={styles.descText}>NESSUN DISPOSITIVO COLLEGATO</p>
          </div>
        ) : (
          profileGroups.map((profileGroup) => (
            <div
              key={profileGroup.profileId}
              className={styles.profileGroupBox}
              style={
                profileGroup.isActiveProfile
                  ? { borderColor: `${theme.colors.primary}66` }
                  : undefined
              }
            >
              <div className={styles.headerRow}>
                <div className={styles.titleGroup}>
                  <span
                    className={styles.profileAvatar}
                    style={{
                      width: '32px',
                      height: '32px',
                      fontSize: '14px',
                      backgroundColor: profileGroup.isActiveProfile
                        ? theme.colors.primary
                        : 'var(--kuro-surface)',
                      color: profileGroup.isActiveProfile
                        ? primaryContrast
                        : 'var(--kuro-text)',
                    }}
                  >
                    {profileGroup.profileName.charAt(0).toUpperCase() || 'P'}
                  </span>
                  <h3 className={styles.title}>{profileGroup.profileName}</h3>
                </div>

                {profileGroup.isActiveProfile && (
                  <span
                    className={styles.changeBadge}
                    style={{
                      backgroundColor: `${theme.colors.primary}22`,
                      color: theme.colors.primary,
                    }}
                  >
                    ATTIVO
                  </span>
                )}
              </div>

              {profileGroup.platforms.map((platformGroup) => (
                <div
                  key={`${profileGroup.profileId}:${platformGroup.key}`}
                  data-testid={`platform-group-${platformGroup.key}`}
                >
                  <div
                    className={styles.platformHeader}
                    style={{
                      color:
                        platformGroup.key === 'desktop'
                          ? theme.colors.primary
                          : platformGroup.key === 'web'
                          ? '#60A5FA'
                          : 'var(--kuro-text-secondary)',
                    }}
                  >
                    <span className={styles.titleGroup}>
                      {renderPlatformIcon(platformGroup.key)}
                      <span>{platformGroup.label}</span>
                    </span>
                    <span>{platformGroup.devices.length}</span>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    {platformGroup.devices.map((device) => {
                      const isCurrent = isCurrentSyncDevice(
                        device,
                        currentDeviceId
                      );
                      const isRevoked = isDeviceRevoked(device);
                      const isWeb =
                        (device.device_type || '').trim().toLowerCase() ===
                        'web';
                      const busy = busyDeviceId === device.id || isBulkBusy;

                      return (
                        <div
                          key={device.id}
                          className={styles.deviceCard}
                          style={{
                            borderColor: isCurrent
                              ? theme.colors.primary
                              : undefined,
                            opacity: isRevoked ? 0.68 : 1,
                          }}
                          data-testid={`device-card-${device.id}`}
                        >
                          <div className={styles.deviceCardTop}>
                            <div
                              style={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '4px',
                              }}
                            >
                              <strong style={{ fontSize: '12px' }}>
                                {device.name || 'DISPOSITIVO SENZA NOME'}
                              </strong>
                              {isCurrent && (
                                <span
                                  className={styles.changeBadge}
                                  style={{
                                    alignSelf: 'flex-start',
                                    backgroundColor: `${theme.colors.primary}22`,
                                    color: theme.colors.primary,
                                  }}
                                >
                                  QUESTO DISPOSITIVO
                                </span>
                              )}
                              <span className={styles.deviceMeta}>
                                SISTEMA:{' '}
                                {formatDevicePlatformDetail(device.platform)} •
                                ACCESSO:{' '}
                                {formatDeviceTimestamp(
                                  device.last_seen_at || device.created_at
                                )}
                              </span>
                            </div>

                            <span
                              className={styles.statusPill}
                              style={{
                                borderColor: isRevoked ? '#EF4444' : '#10B981',
                                color: isRevoked ? '#F87171' : '#34D399',
                              }}
                            >
                              {isRevoked ? 'DISCONNESSO' : 'ATTIVO'}
                            </span>
                          </div>

                          <div className={styles.actionsRow}>
                            {!isRevoked ? (
                              <>
                                {!isWeb && profiles.length > 1 && (
                                  <select
                                    className={styles.selectInput}
                                    value={device.profile_id}
                                    disabled={busy}
                                    aria-label={`PROFILO DI ${device.name}`}
                                    onChange={(e) =>
                                      void handleReassignProfile(
                                        device,
                                        e.target.value
                                      )
                                    }
                                  >
                                    {profiles.map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.name}
                                      </option>
                                    ))}
                                  </select>
                                )}

                                <button
                                  type="button"
                                  className={styles.secondaryBtn}
                                  style={{ flex: 'none' }}
                                  onClick={() => {
                                    setRenameValue(device.name || '');
                                    setRenameError(null);
                                    setRenamingDevice(device);
                                  }}
                                  disabled={busy}
                                >
                                  <Pencil size={13} aria-hidden="true" />
                                  <span>RINOMINA</span>
                                </button>

                                <button
                                  type="button"
                                  className={styles.dangerBtn}
                                  onClick={() =>
                                    handleConfirmRevokeDevice(device, isCurrent)
                                  }
                                  disabled={busy}
                                >
                                  <LogOut size={13} aria-hidden="true" />
                                  <span>DISCONNETTI</span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className={styles.dangerBtn}
                                onClick={() =>
                                  handleConfirmDeletePermanent(device)
                                }
                                disabled={busy}
                              >
                                <Trash2 size={13} aria-hidden="true" />
                                <span>ELIMINA DEFINITIVAMENTE</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ))
        )}

        {/* Rename Dialog (no window.prompt) */}
        <dialog
          ref={renameDialogRef}
          className={styles.dialog}
          aria-label="RINOMINA DISPOSITIVO"
          onCancel={(e) => {
            e.preventDefault();
            if (!isSavingRename) setRenamingDevice(null);
          }}
        >
          <div className={styles.modalHeader}>
            <h2 className={styles.modalTitle}>RINOMINA DISPOSITIVO</h2>
            <button
              type="button"
              className={styles.iconBtn}
              onClick={() => !isSavingRename && setRenamingDevice(null)}
              aria-label="CHIUDI"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <div className={styles.modalBody}>
            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel} htmlFor="rename-device-input">
                NUOVO NOME
              </label>
              <input
                id="rename-device-input"
                type="text"
                maxLength={50}
                className={styles.input}
                value={renameValue}
                onChange={(e) => {
                  setRenameValue(e.target.value);
                  if (renameError) setRenameError(null);
                }}
              />
            </div>

            {renameError && (
              <div
                className={styles.noticeBox}
                style={{ borderColor: '#EF4444', color: '#F87171' }}
                role="alert"
              >
                <AlertCircle size={15} aria-hidden="true" />
                <span>{renameError}</span>
              </div>
            )}

            <div className={styles.actionsRow}>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => setRenamingDevice(null)}
                disabled={isSavingRename}
              >
                ANNULLA
              </button>
              <button
                type="button"
                className={styles.primaryBtn}
                style={{
                  backgroundColor: theme.colors.primary,
                  color: primaryContrast,
                }}
                onClick={() => void handleSaveRename()}
                disabled={isSavingRename}
              >
                <span>{isSavingRename ? 'SALVATAGGIO...' : 'SALVA'}</span>
              </button>
            </div>
          </div>
        </dialog>

        <ConfirmModal
          visible={confirmState.visible}
          title={confirmState.title}
          message={confirmState.message}
          variant="danger"
          confirmText={confirmState.confirmText}
          cancelText="ANNULLA"
          onConfirm={() => void confirmState.onConfirm()}
          onCancel={() => setConfirmState((s) => ({ ...s, visible: false }))}
        />
      </div>
    );
  }
);

SyncDevicesCard.displayName = 'SyncDevicesCard';
