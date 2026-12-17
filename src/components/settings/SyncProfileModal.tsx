import React from 'react';
import {
  AlertCircle,
  Check,
  CloudOff,
  PlusCircle,
  RefreshCw,
  Users,
  X,
} from 'lucide-react';
import { SyncManager, type ProfileItem } from '@/services/sync';
import { getContrastTextColor, useTheme } from '@/theme';
import { PROFILE_AVATAR_COLORS, ProfileColorPicker } from './ProfileColorPicker';
import styles from './sync.module.css';

export interface SyncProfileModalProps {
  visible: boolean;
  activeProfileId: string;
  onClose: () => void;
  onProfileSelected: (profile: ProfileItem) => void;
  onProposeLogin?: () => void;
}

export const SyncProfileModal: React.FC<SyncProfileModalProps> = React.memo(
  ({
    visible,
    activeProfileId,
    onClose,
    onProfileSelected,
    onProposeLogin,
  }) => {
    const { theme } = useTheme();
    const dialogRef = React.useRef<HTMLDialogElement>(null);

    const [profiles, setProfiles] = React.useState<ProfileItem[]>([]);
    const [isLoading, setIsLoading] = React.useState(false);
    const [switchingId, setSwitchingId] = React.useState<string | null>(null);
    const [isCreating, setIsCreating] = React.useState(false);
    const [viewMode, setViewMode] = React.useState<'list' | 'create'>('list');
    const [newName, setNewName] = React.useState('');
    const [selectedColor, setSelectedColor] = React.useState<string>(
      PROFILE_AVATAR_COLORS[0]
    );
    const [retryFeedback, setRetryFeedback] = React.useState<string | null>(
      null
    );
    const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
    const [isPausedPrompt, setIsPausedPrompt] = React.useState(false);

    const primaryContrast = getContrastTextColor(theme.colors.primary);
    const isBusy = Boolean(switchingId) || isCreating;

    const loadProfiles = React.useCallback(async () => {
      setIsLoading(true);
      setErrorMsg(null);
      setIsPausedPrompt(false);
      setRetryFeedback(null);
      try {
        const res = await SyncManager.listProfilesWithRetries(
          2,
          (attempt, max) => {
            setRetryFeedback(
              `CONNESSIONE A KUROSYNC... (${attempt}/${max})`
            );
          }
        );
        if (res.ok) {
          setProfiles(res.profiles);
        } else {
          setErrorMsg(res.error || 'IMPOSSIBILE RECUPERARE I PROFILI');
          if (res.wasLoggedOut) {
            onClose();
            onProposeLogin?.();
          }
        }
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error ? err.message : 'IMPOSSIBILE RECUPERARE I PROFILI'
        );
      } finally {
        setIsLoading(false);
        setRetryFeedback(null);
      }
    }, [onClose, onProposeLogin]);

    React.useEffect(() => {
      if (visible) {
        setViewMode('list');
        setNewName('');
        setSelectedColor(PROFILE_AVATAR_COLORS[0]);
        setErrorMsg(null);
        setRetryFeedback(null);
        if (SyncManager.isPaused()) {
          setProfiles([]);
          setIsPausedPrompt(true);
        } else {
          setIsPausedPrompt(false);
          void loadProfiles();
        }
      }
    }, [visible, loadProfiles]);

    React.useEffect(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;

      if (visible) {
        if (!dialog.open) {
          if (typeof dialog.showModal === 'function') dialog.showModal();
          else dialog.setAttribute('open', 'true');
        }
      } else if (dialog.open) {
        if (typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
      }
    }, [visible]);

    if (!visible) return null;

    const handleSelectProfile = async (profile: ProfileItem) => {
      if (isBusy) return;
      if (profile.id === activeProfileId) {
        onClose();
        return;
      }

      setSwitchingId(profile.id);
      setErrorMsg(null);
      try {
        const res = await SyncManager.switchProfileWithRetries(
          profile.id,
          profile.name,
          2,
          (attempt, max) => {
            setRetryFeedback(`PASSAGGIO AL PROFILO... (${attempt}/${max})`);
          }
        );
        if (res.ok) {
          onProfileSelected(profile);
          onClose();
        } else {
          setErrorMsg(res.error || 'CAMBIO PROFILO FALLITO');
          if (res.wasLoggedOut) {
            onClose();
            onProposeLogin?.();
          }
        }
      } finally {
        setSwitchingId(null);
        setRetryFeedback(null);
      }
    };

    const handleCreateAndActivate = async () => {
      if (isBusy) return;
      const trimmed = newName.trim();
      if (!trimmed) {
        setErrorMsg('INSERISCI UN NOME PER IL PROFILO');
        return;
      }

      setIsCreating(true);
      setErrorMsg(null);
      setRetryFeedback('CREAZIONE PROFILO...');
      try {
        const createRes = await SyncManager.createProfile({
          name: trimmed,
          avatarColor: selectedColor,
        });
        if (!createRes.ok || !createRes.profile) {
          setErrorMsg(createRes.error || 'IMPOSSIBILE CREARE IL PROFILO');
          return;
        }
        const switchRes = await SyncManager.switchProfileWithRetries(
          createRes.profile.id,
          createRes.profile.name,
          2
        );
        if (switchRes.ok) {
          onProfileSelected(createRes.profile);
          onClose();
        } else {
          setViewMode('list');
          setProfiles((prev) => [...prev, createRes.profile!]);
          setErrorMsg(switchRes.error || 'PROFILO CREATO MA CAMBIO FALLITO');
        }
      } finally {
        setIsCreating(false);
        setRetryFeedback(null);
      }
    };

    return (
      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-label="PROFILI KUROSYNC"
        onCancel={(e) => {
          e.preventDefault();
          if (!isBusy) onClose();
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current && !isBusy) onClose();
        }}
      >
        <div className={styles.modalHeader}>
          <div className={styles.modalTitleRow}>
            <Users
              size={18}
              style={{ color: theme.colors.primary }}
              aria-hidden="true"
            />
            <h2 className={styles.modalTitle}>
              {viewMode === 'create' ? 'NUOVO PROFILO' : 'SELEZIONA PROFILO'}
            </h2>
          </div>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => !isBusy && onClose()}
            disabled={isBusy}
            aria-label="CHIUDI"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.modalBody}>
          {isPausedPrompt ? (
            <div className={styles.noticeBox} style={{ borderColor: '#F59E0B', color: '#FBBF24' }}>
              <CloudOff size={16} aria-hidden="true" />
              <span>
                LA SINCRONIZZAZIONE È IN PAUSA. RIPRENDI LA SINCRONIZZAZIONE
                DALLE IMPOSTAZIONI PER CAMBIARE PROFILO.
              </span>
            </div>
          ) : viewMode === 'create' ? (
            <>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="new-profile-name">
                  NOME PROFILO
                </label>
                <input
                  id="new-profile-name"
                  type="text"
                  maxLength={40}
                  className={styles.input}
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="Es. Marco, Salotto"
                  disabled={isBusy}
                />
              </div>

              <div className={styles.fieldGroup}>
                <span className={styles.fieldLabel}>COLORE AVATAR</span>
                <ProfileColorPicker
                  selectedColor={selectedColor}
                  onSelectColor={setSelectedColor}
                  disabled={isBusy}
                />
              </div>

              <div className={styles.actionsRow}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setViewMode('list')}
                  disabled={isBusy}
                >
                  INDIETRO
                </button>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  style={{
                    backgroundColor: theme.colors.primary,
                    color: primaryContrast,
                  }}
                  onClick={() => void handleCreateAndActivate()}
                  disabled={isBusy}
                >
                  <Check size={15} aria-hidden="true" />
                  <span>CREA E ATTIVA</span>
                </button>
              </div>
            </>
          ) : (
            <>
              {isLoading && profiles.length === 0 ? (
                <p className={styles.descText}>CARICAMENTO PROFILI...</p>
              ) : (
                <div className={styles.profileGrid}>
                  {profiles.map((profile) => {
                    const isActive = profile.id === activeProfileId;
                    const color =
                      profile.avatarColor || profile.avatar_color || '#E50914';
                    return (
                      <button
                        key={profile.id}
                        type="button"
                        className={styles.profileCardBtn}
                        style={
                          isActive
                            ? { borderColor: theme.colors.primary }
                            : undefined
                        }
                        onClick={() => void handleSelectProfile(profile)}
                        disabled={isBusy}
                        data-testid={`switch-profile-${profile.id}`}
                      >
                        <span
                          className={styles.profileAvatar}
                          style={{
                            backgroundColor: color,
                            color: getContrastTextColor(color),
                          }}
                        >
                          {profile.name.charAt(0).toUpperCase() || 'P'}
                        </span>
                        <span className={styles.profileCardName}>
                          {profile.name}
                        </span>
                        {isActive && (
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
                      </button>
                    );
                  })}
                </div>
              )}

              <div className={styles.actionsRow}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => {
                    setSelectedColor(
                      PROFILE_AVATAR_COLORS[
                        profiles.length % PROFILE_AVATAR_COLORS.length
                      ]
                    );
                    setViewMode('create');
                  }}
                  disabled={isLoading || isBusy}
                >
                  <PlusCircle size={15} aria-hidden="true" />
                  <span>NUOVO PROFILO</span>
                </button>

                <button
                  type="button"
                  className={styles.secondaryBtn}
                  style={{ flex: 'none' }}
                  onClick={() => void loadProfiles()}
                  disabled={isLoading || isBusy}
                  aria-label="AGGIORNA PROFILI"
                >
                  <RefreshCw size={15} aria-hidden="true" />
                </button>
              </div>
            </>
          )}

          {retryFeedback && (
            <div
              className={styles.noticeBox}
              style={{ borderColor: '#38BDF8', color: '#38BDF8' }}
            >
              <span>{retryFeedback}</span>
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
        </div>
      </dialog>
    );
  }
);

SyncProfileModal.displayName = 'SyncProfileModal';
