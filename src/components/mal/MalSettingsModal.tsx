import React from 'react';
import {
  Cloud,
  CloudUpload,
  Eye,
  Info,
  KeyRound,
  Loader2,
  LogOut,
  Minus,
  Monitor,
  Plus,
  Settings,
  X,
} from 'lucide-react';
import { ConfirmModal } from '@/components/ConfirmModal';
import { StepSlider, type StepItem } from '@/components/StepSlider';
import {
  MAX_MAL_WATCHING_THRESHOLD_EPISODES,
  MIN_MAL_WATCHING_THRESHOLD_EPISODES,
  MalAuthService,
  MalSyncService,
  addMalDataListener,
  addMalSettingsListener,
  clearMalIgnoredAnimeIds,
  getEffectiveMalClientId,
  getMalIgnoredAnimeIds,
  getMalSettings,
  isValidMalClientId,
  saveMalSettings,
  setStoredMalClientId,
  type MalAudioPreference,
  type MalAutoSyncMode,
  type MalSettings,
} from '@/services/mal';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './mal.module.css';

export interface MalSettingsModalProps {
  isVisible: boolean;
  onClose: () => void;
  onLoggedOut?: () => void;
  onSettingsChanged?: () => void;
}

const AUDIO_OPTIONS: Array<{ value: MalAudioPreference; label: string }> = [
  { value: 'ask', label: 'CHIEDI' },
  { value: 'sub', label: 'SUB' },
  { value: 'ita', label: 'ITA' },
];

const AUTO_SYNC_STEPS: StepItem<MalAutoSyncMode>[] = [
  {
    value: 'off',
    label: 'OFF',
    description: "DISATTIVATO — AGGIORNA MAL SOLO MANUALMENTE DALL'APP.",
  },
  {
    value: 'episodes',
    label: 'EPISODI',
    description: 'AGGIORNA AUTOMATICAMENTE OGNI EPISODIO COMPLETATO NEL PLAYER.',
  },
  {
    value: 'completed_only',
    label: 'SOLO FINITI',
    description: 'AGGIORNA MAL SOLO AL COMPLETAMENTO FINALE DELLA SERIE (NON ONGOING).',
  },
];

export const MalSettingsModal: React.FC<MalSettingsModalProps> = ({
  isVisible,
  onClose,
  onLoggedOut,
  onSettingsChanged,
}) => {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  const [authStatus, setAuthStatus] = React.useState(() => MalAuthService.getStatus());
  const [settings, setSettings] = React.useState<MalSettings>(() => getMalSettings());
  const [ignoredCount, setIgnoredCount] = React.useState(() =>
    getMalIgnoredAnimeIds().length
  );
  const [pendingCount, setPendingCount] = React.useState(() =>
    MalSyncService.getPendingUpdatesCount()
  );
  const [isFlushingQueue, setIsFlushingQueue] = React.useState(false);
  const [isLogoutConfirmVisible, setIsLogoutConfirmVisible] = React.useState(false);
  const [feedbackMsg, setFeedbackMsg] = React.useState<string | null>(null);

  const [inputKey, setInputKey] = React.useState(0);
  const clientIdInputRef = React.useRef<HTMLInputElement>(null);
  const lastClientIdRef = React.useRef(getEffectiveMalClientId());

  const refreshModalState = React.useCallback(() => {
    setAuthStatus(MalAuthService.getStatus());
    setSettings(getMalSettings());
    setIgnoredCount(getMalIgnoredAnimeIds().length);
    setPendingCount(MalSyncService.getPendingUpdatesCount());
  }, []);

  React.useEffect(() => {
    if (isVisible) {
      refreshModalState();
      setFeedbackMsg(null);
      lastClientIdRef.current = getEffectiveMalClientId();
      setInputKey((k) => k + 1);
    }
  }, [isVisible, refreshModalState]);

  React.useEffect(() => {
    const unsubData = addMalDataListener(refreshModalState);
    const unsubSettings = addMalSettingsListener(setSettings);
    return () => {
      unsubData();
      unsubSettings();
    };
  }, [refreshModalState]);

  React.useEffect(() => {
    if (!isVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLogoutConfirmVisible) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isVisible, isLogoutConfirmVisible, onClose]);

  const handleSelectAutoSyncMode = (mode: MalAutoSyncMode) => {
    const next = saveMalSettings({ autoSyncMode: mode });
    setSettings(next);
    onSettingsChanged?.();
  };

  const handleToggleWatchingThreshold = () => {
    const nextEnabled = !settings.watchingThresholdEnabled;
    const next = saveMalSettings({
      watchingThresholdEnabled: nextEnabled,
      ...(nextEnabled && settings.autoSyncMode === 'off' ? { autoSyncMode: 'episodes' } : {}),
    });
    setSettings(next);
    onSettingsChanged?.();
  };

  const handleStepWatchingThreshold = (delta: number) => {
    const nextCount = Math.max(
      MIN_MAL_WATCHING_THRESHOLD_EPISODES,
      Math.min(
        MAX_MAL_WATCHING_THRESHOLD_EPISODES,
        settings.watchingThresholdEpisodes + delta
      )
    );
    if (nextCount === settings.watchingThresholdEpisodes) return;
    const next = saveMalSettings({ watchingThresholdEpisodes: nextCount });
    setSettings(next);
    onSettingsChanged?.();
  };

  const handleSelectAudio = (pref: MalAudioPreference) => {
    const next = saveMalSettings({ audioPreference: pref });
    setSettings(next);
    onSettingsChanged?.();
  };

  const handleSaveClientId = () => {
    const candidate = (clientIdInputRef.current?.value ?? lastClientIdRef.current).trim();
    if (!isValidMalClientId(candidate)) {
      setFeedbackMsg('CLIENT ID NON VALIDO (MIN. 16 CARATTERI ALFANUMERICI).');
      return;
    }
    setStoredMalClientId(candidate);
    setFeedbackMsg('CLIENT ID SALVATO IN LOCALE.');
    onSettingsChanged?.();
  };

  const handleFlushQueue = async () => {
    if (isFlushingQueue) return;
    setIsFlushingQueue(true);
    try {
      const res = await MalSyncService.flushPendingUpdates();
      setPendingCount(res.remaining);
      setFeedbackMsg(
        res.remaining === 0
          ? `CODA OFFLINE INVIATA (${res.flushed} AGGIORNAMENTI).`
          : `INVIATI ${res.flushed}, RIMASTI ${res.remaining} IN CODA.`
      );
      onSettingsChanged?.();
    } catch {
      setFeedbackMsg("RETE NON DISPONIBILE PER L'INVIO DELLA CODA.");
    } finally {
      setIsFlushingQueue(false);
    }
  };

  const handleClearIgnored = () => {
    clearMalIgnoredAnimeIds();
    setIgnoredCount(0);
    setFeedbackMsg('SERIE IGNORATE RIPRISTINATE.');
    onSettingsChanged?.();
  };

  const handleConfirmLogout = () => {
    setIsLogoutConfirmVisible(false);
    MalAuthService.logout();
    onLoggedOut?.();
    onClose();
  };

  if (!isVisible) return null;

  return (
    <>
      <div
        className={styles.modalBackdrop}
        role="dialog"
        aria-modal="true"
        aria-label="IMPOSTAZIONI MYANIMELIST"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        data-testid="mal-settings-modal"
      >
        <div className={styles.modalDialog}>
          <div className={styles.modalHeader}>
            <div className={styles.modalHeaderLeft}>
              <Settings size={18} color={theme.colors.primary} aria-hidden="true" />
              <div style={{ minWidth: 0 }}>
                <h2 className={styles.modalTitle}>IMPOSTAZIONI MYANIMELIST</h2>
                {authStatus.username && (
                  <div className={styles.modalSubtitle} style={{ color: theme.colors.primary }}>
                    @{authStatus.username}
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              className={styles.iconCircleBtn}
              onClick={onClose}
              aria-label="CHIUDI IMPOSTAZIONI MYANIMELIST"
            >
              <X size={18} />
            </button>
          </div>

          <div className={styles.modalBody}>
            <div
              className={styles.inlineBanner}
              style={{
                borderColor: authStatus.isKuroSyncLinked ? theme.colors.primary : undefined,
                backgroundColor: 'var(--kuro-surface)',
              }}
            >
              {authStatus.isKuroSyncLinked ? (
                <Cloud size={16} color={theme.colors.primary} aria-hidden="true" />
              ) : (
                <Monitor size={16} color={theme.colors.textMuted} aria-hidden="true" />
              )}
              <span>
                {authStatus.isKuroSyncLinked
                  ? `PROFILO KUROSYNC: ${(authStatus.kuroSyncProfileName || 'PRINCIPALE').toUpperCase()} • LOGIN E TOKEN MAL ISOLATI PER PROFILO.`
                  : 'PROFILO LOCALE • COLLEGA KUROSYNC PER SEPARARE E SINCRONIZZARE I TOKEN MAL TRA PROFILI.'}
              </span>
            </div>

            <div>
              <p className={styles.sectionLabel}>MODALITÀ AUTO-SYNC NEL PLAYER</p>
              <StepSlider<MalAutoSyncMode>
                steps={AUTO_SYNC_STEPS}
                value={settings.autoSyncMode}
                onChange={handleSelectAutoSyncMode}
                isInactive={(step) => step.value === 'off'}
                accessibilityLabelPrefix="AUTO-SYNC MYANIMELIST"
                compactLabels={true}
              />
            </div>

            <div style={{ opacity: settings.autoSyncMode === 'episodes' ? 1 : 0.55 }}>
              <button
                type="button"
                className={styles.switchRow}
                style={{
                  borderColor:
                    settings.autoSyncMode === 'episodes' && settings.watchingThresholdEnabled
                      ? theme.colors.primary
                      : undefined,
                }}
                disabled={settings.autoSyncMode === 'completed_only'}
                onClick={handleToggleWatchingThreshold}
                role="switch"
                aria-checked={settings.watchingThresholdEnabled}
                aria-label="ABILITA SOGLIA EPISODI PER IN CORSO"
                data-testid="mal-threshold-toggle"
              >
                <div className={styles.diffBody}>
                  <span className={styles.diffTitle}>
                    SOGLIA &quot;IN CORSO&quot; ({settings.watchingThresholdEpisodes} EP.)
                  </span>
                  <span
                    className={styles.diffTransition}
                    style={{ color: 'var(--kuro-text-secondary)' }}
                  >
                    {settings.autoSyncMode === 'completed_only'
                      ? 'NON ATTIVA CON MODALITÀ SOLO FINITI.'
                      : `PASSA AUTOMATICAMENTE IN "IN CORSO" SU MAL SOLO DA EP. ${settings.watchingThresholdEpisodes} IN POI.`}
                  </span>
                </div>

                <span
                  className={styles.switchPill}
                  style={{
                    backgroundColor: settings.watchingThresholdEnabled
                      ? theme.colors.primary
                      : 'var(--kuro-card)',
                    borderColor: settings.watchingThresholdEnabled
                      ? theme.colors.primary
                      : 'var(--kuro-border)',
                    color: settings.watchingThresholdEnabled
                      ? primaryContrast
                      : 'var(--kuro-text-muted)',
                  }}
                >
                  {settings.watchingThresholdEnabled ? 'ON' : 'OFF'}
                </span>
              </button>

              {settings.watchingThresholdEnabled && (
                <div className={styles.episodeStepperCard} style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className={styles.stepperBtn}
                    disabled={
                      settings.watchingThresholdEpisodes <= MIN_MAL_WATCHING_THRESHOLD_EPISODES
                    }
                    onClick={() => handleStepWatchingThreshold(-1)}
                    aria-label="RIDUCI SOGLIA EPISODI IN CORSO"
                  >
                    <Minus size={17} />
                  </button>

                  <span
                    className={styles.stepperValueText}
                    style={{ color: theme.colors.primary }}
                  >
                    DA EPISODIO {settings.watchingThresholdEpisodes}
                  </span>

                  <button
                    type="button"
                    className={styles.stepperBtn}
                    disabled={
                      settings.watchingThresholdEpisodes >= MAX_MAL_WATCHING_THRESHOLD_EPISODES
                    }
                    onClick={() => handleStepWatchingThreshold(1)}
                    aria-label="AUMENTA SOGLIA EPISODI IN CORSO"
                  >
                    <Plus size={17} />
                  </button>
                </div>
              )}
            </div>

            <div>
              <p className={styles.sectionLabel}>
                PREFERENZA AUDIO ANIMEWORLD (MAL → APP)
              </p>
              <div className={styles.tabsRow}>
                {AUDIO_OPTIONS.map((opt) => {
                  const active = settings.audioPreference === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      className={styles.tabBtn}
                      style={{
                        backgroundColor: active ? theme.colors.primary : undefined,
                        borderColor: active ? theme.colors.primary : undefined,
                        color: active ? primaryContrast : undefined,
                      }}
                      aria-pressed={active}
                      onClick={() => handleSelectAudio(opt.value)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className={styles.sectionLabel} htmlFor="mal-settings-client-id">
                CLIENT ID PERSONALE
              </label>
              <div className={styles.searchAndSortRow}>
                <div className={styles.searchBox}>
                  <KeyRound size={15} color={theme.colors.textMuted} aria-hidden="true" />
                  <input
                    id="mal-settings-client-id"
                    key={inputKey}
                    ref={clientIdInputRef}
                    type="text"
                    className={styles.searchInput}
                    placeholder="CLIENT ID MAL..."
                    defaultValue={lastClientIdRef.current}
                    onChange={(e) => {
                      lastClientIdRef.current = e.target.value;
                    }}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                  />
                </div>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  style={{ borderColor: theme.colors.primary, color: theme.colors.primary }}
                  onClick={handleSaveClientId}
                >
                  <span>SALVA</span>
                </button>
              </div>
            </div>

            {pendingCount > 0 && (
              <button
                type="button"
                className={styles.secondaryBtn}
                style={{ borderColor: theme.colors.primary, color: theme.colors.primary }}
                disabled={isFlushingQueue}
                onClick={() => void handleFlushQueue()}
              >
                {isFlushingQueue ? (
                  <Loader2 size={16} className={styles.spin} />
                ) : (
                  <>
                    <CloudUpload size={16} />
                    <span>INVIA CODA OFFLINE ({pendingCount} IN ATTESA)</span>
                  </>
                )}
              </button>
            )}

            {ignoredCount > 0 && (
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={handleClearIgnored}
              >
                <Eye size={16} />
                <span>RIPRISTINA SERIE IGNORATE ({ignoredCount})</span>
              </button>
            )}

            {feedbackMsg && (
              <div
                className={styles.inlineBanner}
                style={{
                  borderColor: theme.colors.primary,
                  color: theme.colors.primary,
                }}
              >
                <Info size={16} aria-hidden="true" />
                <span>{feedbackMsg}</span>
              </div>
            )}

            {authStatus.isConnected && (
              <button
                type="button"
                className={styles.secondaryBtn}
                style={{
                  borderColor: '#EF4444',
                  color: '#EF4444',
                  backgroundColor: 'rgba(239, 68, 68, 0.08)',
                }}
                onClick={() => setIsLogoutConfirmVisible(true)}
                data-testid="mal-logout-btn"
              >
                <LogOut size={16} />
                <span>DISCONNETTI ACCOUNT</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <ConfirmModal
        visible={isLogoutConfirmVisible}
        title="DISCONNETTI MYANIMELIST"
        message="VUOI DISCONNETTERE IL TUO ACCOUNT MYANIMELIST DA QUESTO DISPOSITIVO? LA CRONOLOGIA E I PREFERITI LOCALI NON VERRANNO TOCCATI."
        variant="danger"
        confirmText="DISCONNETTI"
        cancelText="ANNULLA"
        onConfirm={handleConfirmLogout}
        onCancel={() => setIsLogoutConfirmVisible(false)}
      />
    </>
  );
};
