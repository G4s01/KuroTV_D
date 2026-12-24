import React from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardPaste,
  CloudUpload,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  ImageUp,
  KeyRound,
  Loader2,
  PlusCircle,
  QrCode,
  X,
} from 'lucide-react';
import { AppStorage, StorageKeys } from '@/services/storage/app-storage';
import {
  SyncBrowserAuthService,
  SyncManager,
  decodeQrFromImageFile,
  type ProfileItem,
} from '@/services/sync';
import { getContrastTextColor, useTheme } from '@/theme';
import { PROFILE_AVATAR_COLORS, ProfileColorPicker } from './ProfileColorPicker';
import styles from './sync.module.css';

export type SyncConnectTab = 'browser' | 'qr' | 'manual';

export interface SyncConnectModalProps {
  visible: boolean;
  initialTab?: SyncConnectTab;
  onClose: () => void;
  onSuccess?: () => void;
}

export const SyncConnectModal: React.FC<SyncConnectModalProps> = React.memo(
  ({ visible, initialTab = 'manual', onClose, onSuccess }) => {
    const { theme } = useTheme();
    const dialogRef = React.useRef<HTMLDialogElement>(null);
    const fileInputRef = React.useRef<HTMLInputElement>(null);

    const [activeTab, setActiveTab] = React.useState<SyncConnectTab>(initialTab);
    const [step, setStep] = React.useState<'credentials' | 'select_profile'>(
      'credentials'
    );
    const [connectionSource, setConnectionSource] = React.useState<
      'qr' | 'manual'
    >(initialTab === 'qr' ? 'qr' : 'manual');

    const [serverUrl, setServerUrl] = React.useState(
      () =>
        AppStorage.getString(StorageKeys.SYNC_SERVER_URL) ||
        SyncManager.getStatus().serverUrl ||
        ''
    );
    const [password, setPassword] = React.useState('');
    const [showPassword, setShowPassword] = React.useState(false);
    const [qrLinkOrToken, setQrLinkOrToken] = React.useState('');
    const [manualCallbackUrl, setManualCallbackUrl] = React.useState('');
    const [isDraggingQr, setIsDraggingQr] = React.useState(false);
    const [isWaitingBrowser, setIsWaitingBrowser] = React.useState(false);

    const [qrSessionData, setQrSessionData] = React.useState<{
      serverUrl: string;
      deviceToken: string;
      deviceId?: string;
      currentProfileId?: string;
    } | null>(null);

    const [availableProfiles, setAvailableProfiles] = React.useState<
      ProfileItem[]
    >([]);
    const [isCreatingProfile, setIsCreatingProfile] = React.useState(false);
    const [newProfileName, setNewProfileName] = React.useState('');
    const [newProfileColor, setNewProfileColor] = React.useState<string>(
      PROFILE_AVATAR_COLORS[0]
    );

    const [isLoading, setIsLoading] = React.useState(false);
    const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

    const primaryContrast = getContrastTextColor(theme.colors.primary);

    React.useEffect(() => {
      if (visible) {
        setActiveTab(initialTab);
        setConnectionSource(initialTab === 'qr' ? 'qr' : 'manual');
        setStep('credentials');
        setAvailableProfiles([]);
        setIsCreatingProfile(false);
        setNewProfileName('');
        setNewProfileColor(PROFILE_AVATAR_COLORS[0]);
        setPassword('');
        setQrLinkOrToken('');
        setManualCallbackUrl('');
        setIsWaitingBrowser(false);
        setShowPassword(false);
        setErrorMsg(null);
        setQrSessionData(null);
        const saved =
          AppStorage.getString(StorageKeys.SYNC_SERVER_URL) ||
          SyncManager.getStatus().serverUrl ||
          '';
        if (saved) setServerUrl(saved);
      }
    }, [visible, initialTab]);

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

    const handleClose = () => {
      if (isLoading) return;
      if (isWaitingBrowser) {
        setIsWaitingBrowser(false);
        void SyncBrowserAuthService.cancelLogin();
      }
      setErrorMsg(null);
      onClose();
    };

    const handleStartBrowserLogin = async () => {
      if (isWaitingBrowser || isLoading) return;
      const url = serverUrl.trim();
      if (!url) {
        setErrorMsg("INSERISCI L'URL DELLA TUA ISTANZA KUROTV_S");
        return;
      }

      setIsWaitingBrowser(true);
      setManualCallbackUrl('');
      setErrorMsg(null);
      try {
        const res = await SyncBrowserAuthService.startLogin(url);
        if (res.ok) {
          onSuccess?.();
          onClose();
        } else if (!res.cancelled) {
          setErrorMsg(res.error || 'AUTENTICAZIONE BROWSER FALLITA');
        }
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error
            ? err.message.toUpperCase()
            : 'ERRORE DURANTE IL LOGIN BROWSER'
        );
      } finally {
        setIsWaitingBrowser(false);
      }
    };

    const handleCancelBrowserLogin = async () => {
      await SyncBrowserAuthService.cancelLogin();
      setIsWaitingBrowser(false);
    };

    const handleManualCallbackSubmit = async () => {
      const rawUrl = manualCallbackUrl.trim();
      if (!rawUrl) {
        setErrorMsg("INCOLLA L'URL DI RITORNO DEL BROWSER");
        return;
      }
      setErrorMsg(null);
      const res = await SyncBrowserAuthService.handleCallbackUrl(rawUrl);
      if (res.ok) {
        setManualCallbackUrl('');
        setIsWaitingBrowser(false);
        onSuccess?.();
        onClose();
      } else if (!res.cancelled) {
        setErrorMsg(res.error || 'URL DI RITORNO NON VALIDO');
      }
    };

    const handleProcessQrText = async (rawData: string) => {
      const clean = rawData.trim();
      if (!clean) {
        setErrorMsg('INCOLLA UN LINK KUROSYNC O CARICA UN’IMMAGINE QR');
        return;
      }

      setIsLoading(true);
      setErrorMsg(null);

      try {
        const res = await SyncManager.prepareQrConnection(clean);
        if (res.ok && res.deviceToken && res.serverUrl) {
          setQrSessionData({
            serverUrl: res.serverUrl,
            deviceToken: res.deviceToken,
            deviceId: res.deviceId,
            currentProfileId: res.currentProfileId,
          });
          setConnectionSource('qr');
          setAvailableProfiles(res.profiles || []);
          setStep('select_profile');
        } else {
          setErrorMsg(res.message || 'SCANSIONE QR FALLITA');
        }
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error ? err.message : 'ERRORE DI CONNESSIONE QR'
        );
      } finally {
        setIsLoading(false);
      }
    };

    const handleQrFile = async (file: File | null | undefined) => {
      if (!file) return;
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const decoded = await decodeQrFromImageFile(file);
        setQrLinkOrToken(decoded);
        await handleProcessQrText(decoded);
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'IMPOSSIBILE DECODIFICARE IL CODICE QR DALL’IMMAGINE'
        );
        setIsLoading(false);
      }
    };

    const handleFetchManualProfiles = async () => {
      const url = serverUrl.trim();
      const pass = password.trim();
      if (!url) {
        setErrorMsg("INSERISCI L'URL DELLA TUA ISTANZA KUROTV_S");
        return;
      }
      if (!pass) {
        setErrorMsg('LA MASTER PASSWORD È RICHIESTA');
        return;
      }

      setIsLoading(true);
      setErrorMsg(null);
      try {
        const profiles = await SyncManager.listProfilesWithPassword(url, pass);
        if (!profiles || profiles.length === 0) {
          setErrorMsg("NESSUN PROFILO TROVATO SULL'ISTANZA KUROTV_S");
          return;
        }
        setConnectionSource('manual');
        setAvailableProfiles(profiles);
        setStep('select_profile');
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error ? err.message : 'AUTENTICAZIONE FALLITA'
        );
      } finally {
        setIsLoading(false);
      }
    };

    const handleSelectProfile = async (profile: ProfileItem) => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        let res: { ok: boolean; message?: string };
        if (connectionSource === 'qr' && qrSessionData) {
          res = await SyncManager.completeQrConnection({
            serverUrl: qrSessionData.serverUrl,
            deviceToken: qrSessionData.deviceToken,
            deviceId: qrSessionData.deviceId,
            profileId: profile.id,
            profileName: profile.name,
          });
        } else {
          res = await SyncManager.loginDeviceWithProfile({
            serverUrl: serverUrl.trim(),
            password: password.trim(),
            profileId: profile.id,
            profileName: profile.name,
          });
        }

        if (res.ok) {
          onSuccess?.();
          onClose();
        } else {
          setErrorMsg(res.message || 'LOGIN FALLITO');
        }
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'ERRORE DI RETE');
      } finally {
        setIsLoading(false);
      }
    };

    const handleCreateAndSelectQrProfile = async () => {
      if (isLoading || !qrSessionData) return;
      const trimmed = newProfileName.trim();
      if (!trimmed) {
        setErrorMsg('INSERISCI UN NOME PER IL PROFILO');
        return;
      }

      setIsLoading(true);
      setErrorMsg(null);
      try {
        const createRes = await SyncManager.createProfile(
          { name: trimmed, avatarColor: newProfileColor },
          {
            serverUrl: qrSessionData.serverUrl,
            deviceToken: qrSessionData.deviceToken,
          }
        );
        if (!createRes.ok || !createRes.profile) {
          setErrorMsg(createRes.error || 'IMPOSSIBILE CREARE IL PROFILO');
          setIsLoading(false);
          return;
        }
        setAvailableProfiles((prev) => [...prev, createRes.profile!]);
        setIsCreatingProfile(false);
        await handleSelectProfile(createRes.profile);
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'ERRORE DURANTE LA CREAZIONE DEL PROFILO'
        );
        setIsLoading(false);
      }
    };

    return (
      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-label={
          step === 'select_profile' ? 'CHI STA GUARDANDO?' : 'COLLEGA KUROSYNC'
        }
        onCancel={(e) => {
          e.preventDefault();
          handleClose();
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current) handleClose();
        }}
      >
        <div className={styles.modalHeader}>
          <div className={styles.modalTitleRow}>
            {step === 'select_profile' ? (
              <button
                type="button"
                className={styles.iconBtn}
                onClick={() => {
                  if (isCreatingProfile) setIsCreatingProfile(false);
                  else setStep('credentials');
                  setErrorMsg(null);
                }}
                aria-label="TORNA INDIETRO"
              >
                <ArrowLeft size={16} aria-hidden="true" />
              </button>
            ) : (
              <CloudUpload
                size={18}
                style={{ color: theme.colors.primary }}
                aria-hidden="true"
              />
            )}
            <h2 className={styles.modalTitle}>
              {step === 'select_profile'
                ? 'CHI STA GUARDANDO?'
                : 'COLLEGA KUROSYNC'}
            </h2>
          </div>

          <button
            type="button"
            className={styles.iconBtn}
            onClick={handleClose}
            disabled={isLoading}
            aria-label="CHIUDI"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.modalBody}>
          {step === 'credentials' && (
            <>
              <div className={styles.tabRow} role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'browser'}
                  className={styles.tabBtn}
                  style={
                    activeTab === 'browser'
                      ? {
                          borderColor: theme.colors.primary,
                          color: theme.colors.primary,
                          backgroundColor: `${theme.colors.primary}18`,
                        }
                      : undefined
                  }
                  onClick={() => {
                    if (isWaitingBrowser) void handleCancelBrowserLogin();
                    setActiveTab('browser');
                    setErrorMsg(null);
                  }}
                  data-testid="sync-tab-browser"
                >
                  <Globe size={14} aria-hidden="true" />
                  <span>BROWSER</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'manual'}
                  className={styles.tabBtn}
                  style={
                    activeTab === 'manual'
                      ? {
                          borderColor: theme.colors.primary,
                          color: theme.colors.primary,
                          backgroundColor: `${theme.colors.primary}18`,
                        }
                      : undefined
                  }
                  onClick={() => {
                    if (isWaitingBrowser) void handleCancelBrowserLogin();
                    setActiveTab('manual');
                    setErrorMsg(null);
                  }}
                  data-testid="sync-tab-manual"
                >
                  <KeyRound size={14} aria-hidden="true" />
                  <span>PASSWORD</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'qr'}
                  className={styles.tabBtn}
                  style={
                    activeTab === 'qr'
                      ? {
                          borderColor: theme.colors.primary,
                          color: theme.colors.primary,
                          backgroundColor: `${theme.colors.primary}18`,
                        }
                      : undefined
                  }
                  onClick={() => {
                    if (isWaitingBrowser) void handleCancelBrowserLogin();
                    setActiveTab('qr');
                    setErrorMsg(null);
                  }}
                  data-testid="sync-tab-qr"
                >
                  <QrCode size={14} aria-hidden="true" />
                  <span>QR / LINK</span>
                </button>
              </div>

              {activeTab === 'browser' ? (
                <>
                  <p className={styles.descText}>
                    APRE UNA SCHEDA DEL BROWSER SULLA TUA ISTANZA KUROTV_S PER
                    ACCEDERE, SCEGLIERE IL PROFILO E AUTORIZZARE QUESTO
                    COMPUTER.
                  </p>

                  <div className={styles.fieldGroup}>
                    <label
                      className={styles.fieldLabel}
                      htmlFor="sync-connect-browser-url"
                    >
                      URL ISTANZA KUROTV_S
                    </label>
                    <input
                      id="sync-connect-browser-url"
                      type="url"
                      className={styles.input}
                      value={serverUrl}
                      onChange={(e) => {
                        setServerUrl(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleStartBrowserLogin();
                      }}
                      placeholder="https://tuo-kurotv-s.workers.dev"
                      disabled={isWaitingBrowser || isLoading}
                      data-testid="sync-browser-url-input"
                    />
                  </div>

                  {isWaitingBrowser && (
                    <div
                      className={styles.waitingBox}
                      data-testid="sync-browser-waiting-box"
                    >
                      <span className={styles.fieldLabel}>
                        ATTESA CONFERMA NEL BROWSER • OPPURE INCOLLA URL DI
                        RITORNO
                      </span>
                      <div className={styles.manualCallbackRow}>
                        <div className={styles.callbackInputWrap}>
                          <ClipboardPaste
                            size={15}
                            className={styles.callbackInputIcon}
                            aria-hidden="true"
                          />
                          <input
                            type="text"
                            className={styles.input}
                            style={{ paddingLeft: '36px' }}
                            value={manualCallbackUrl}
                            onChange={(e) => {
                              setManualCallbackUrl(e.target.value);
                              if (errorMsg) setErrorMsg(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                void handleManualCallbackSubmit();
                              }
                            }}
                            placeholder="http://127.0.0.1:43824/kurosync-callback?token=..."
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            data-testid="sync-browser-callback-input"
                          />
                        </div>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          style={{ flex: 'none' }}
                          onClick={() => void handleManualCallbackSubmit()}
                          data-testid="sync-browser-apply-callback-btn"
                        >
                          <span>APPLICA</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        style={{ flex: 'none', width: '100%' }}
                        onClick={() => void handleCancelBrowserLogin()}
                        data-testid="sync-browser-cancel-btn"
                      >
                        <span>ANNULLA ATTESA</span>
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    className={styles.primaryBtn}
                    style={{
                      backgroundColor: theme.colors.primary,
                      color: primaryContrast,
                    }}
                    onClick={() => void handleStartBrowserLogin()}
                    disabled={isWaitingBrowser || isLoading}
                    data-testid="sync-browser-connect-btn"
                  >
                    {isWaitingBrowser ? (
                      <>
                        <Loader2
                          size={15}
                          className={styles.spin}
                          aria-hidden="true"
                        />
                        <span>ATTESA AUTORIZZAZIONE...</span>
                      </>
                    ) : (
                      <>
                        <ExternalLink size={15} aria-hidden="true" />
                        <span>APRI BROWSER E AUTORIZZA</span>
                      </>
                    )}
                  </button>

                  <span className={styles.subtleHint}>
                    RICHIEDE KUROTV_S CON ROUTE /CONNECT • ZERO POLLING D1
                  </span>
                </>
              ) : activeTab === 'manual' ? (
                <>
                  <div className={styles.fieldGroup}>
                    <label
                      className={styles.fieldLabel}
                      htmlFor="sync-connect-url"
                    >
                      URL ISTANZA KUROTV_S
                    </label>
                    <input
                      id="sync-connect-url"
                      type="url"
                      className={styles.input}
                      value={serverUrl}
                      onChange={(e) => {
                        setServerUrl(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      placeholder="https://tuo-kurotv-s.workers.dev"
                      disabled={isLoading}
                    />
                  </div>

                  <div className={styles.fieldGroup}>
                    <label
                      className={styles.fieldLabel}
                      htmlFor="sync-connect-password"
                    >
                      MASTER PASSWORD
                    </label>
                    <div className={styles.passwordWrap}>
                      <input
                        id="sync-connect-password"
                        type={showPassword ? 'text' : 'password'}
                        className={styles.input}
                        style={{ paddingRight: '42px' }}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (errorMsg) setErrorMsg(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleFetchManualProfiles();
                        }}
                        placeholder="Master Password"
                        disabled={isLoading}
                      />
                      <button
                        type="button"
                        className={styles.passwordToggleBtn}
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={
                          showPassword ? 'NASCONDI PASSWORD' : 'MOSTRA PASSWORD'
                        }
                      >
                        {showPassword ? (
                          <EyeOff size={16} aria-hidden="true" />
                        ) : (
                          <Eye size={16} aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    className={styles.primaryBtn}
                    style={{
                      backgroundColor: theme.colors.primary,
                      color: primaryContrast,
                    }}
                    onClick={() => void handleFetchManualProfiles()}
                    disabled={isLoading}
                    data-testid="sync-manual-next-btn"
                  >
                    <span>
                      {isLoading
                        ? 'VERIFICA CREDENZIALI...'
                        : 'AVANTI (SELEZIONA PROFILO)'}
                    </span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </button>
                </>
              ) : (
                <>
                  <div
                    className={`${styles.qrDropZone} ${
                      isDraggingQr ? styles.qrDropZoneActive : ''
                    }`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingQr(true);
                    }}
                    onDragLeave={() => setIsDraggingQr(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingQr(false);
                      void handleQrFile(e.dataTransfer?.files?.[0]);
                    }}
                    data-testid="sync-qr-dropzone"
                  >
                    <ImageUp
                      size={30}
                      style={{ color: theme.colors.primary }}
                      aria-hidden="true"
                    />
                    <p className={styles.descText}>
                      TRASCINA QUI L&apos;IMMAGINE DEL QR DALLA CONSOLE WEB
                      OPPURE CARICALA DAL DISCO.
                    </p>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={(e) =>
                        void handleQrFile(e.target.files?.[0])
                      }
                      aria-label="SELEZIONA FILE IMMAGINE QR"
                    />
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      style={{ flex: 'none' }}
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isLoading}
                    >
                      <ImageUp size={15} aria-hidden="true" />
                      <span>CARICA IMMAGINE QR</span>
                    </button>
                  </div>

                  <div className={styles.fieldGroup}>
                    <label
                      className={styles.fieldLabel}
                      htmlFor="sync-qr-link-input"
                    >
                      OPPURE INCOLLA LINK KUROSYNC:// / PAYLOAD QR
                    </label>
                    <input
                      id="sync-qr-link-input"
                      type="text"
                      className={styles.input}
                      value={qrLinkOrToken}
                      onChange={(e) => {
                        setQrLinkOrToken(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      placeholder="kurosync://connect?url=...&token=qr_..."
                      disabled={isLoading}
                    />
                  </div>

                  <button
                    type="button"
                    className={styles.primaryBtn}
                    style={{
                      backgroundColor: theme.colors.primary,
                      color: primaryContrast,
                    }}
                    onClick={() => void handleProcessQrText(qrLinkOrToken)}
                    disabled={isLoading}
                    data-testid="sync-qr-connect-btn"
                  >
                    <QrCode size={15} aria-hidden="true" />
                    <span>
                      {isLoading ? 'SCAMBIO TOKEN QR...' : 'COLLEGA CON QR / LINK'}
                    </span>
                  </button>
                </>
              )}
            </>
          )}

          {step === 'select_profile' &&
            (isCreatingProfile && connectionSource === 'qr' && qrSessionData ? (
              <>
                <div className={styles.fieldGroup}>
                  <label
                    className={styles.fieldLabel}
                    htmlFor="sync-qr-new-profile"
                  >
                    NOME NUOVO PROFILO
                  </label>
                  <input
                    id="sync-qr-new-profile"
                    type="text"
                    className={styles.input}
                    maxLength={40}
                    value={newProfileName}
                    onChange={(e) => {
                      setNewProfileName(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder="Es. Marco, Salotto"
                    disabled={isLoading}
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>COLORE AVATAR</span>
                  <ProfileColorPicker
                    selectedColor={newProfileColor}
                    onSelectColor={setNewProfileColor}
                    disabled={isLoading}
                  />
                </div>

                <div className={styles.actionsRow}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => setIsCreatingProfile(false)}
                    disabled={isLoading}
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
                    onClick={() => void handleCreateAndSelectQrProfile()}
                    disabled={isLoading}
                  >
                    <CheckCircle2 size={15} aria-hidden="true" />
                    <span>CREA E COLLEGA</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className={styles.profileGrid}>
                  {availableProfiles.map((profile) => {
                    const color =
                      profile.avatarColor || profile.avatar_color || '#E50914';
                    return (
                      <button
                        key={profile.id}
                        type="button"
                        className={styles.profileCardBtn}
                        onClick={() => void handleSelectProfile(profile)}
                        disabled={isLoading}
                        data-testid={`connect-profile-${profile.id}`}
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
                      </button>
                    );
                  })}
                </div>

                {connectionSource === 'qr' && qrSessionData && (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => setIsCreatingProfile(true)}
                    disabled={isLoading}
                  >
                    <PlusCircle size={15} aria-hidden="true" />
                    <span>NUOVO PROFILO</span>
                  </button>
                )}
              </>
            ))}

          {errorMsg && (
            <div
              className={styles.noticeBox}
              style={{
                borderColor: '#EF4444',
                backgroundColor: 'rgba(239, 68, 68, 0.14)',
                color: '#F87171',
              }}
              role="alert"
            >
              <AlertCircle size={16} aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      </dialog>
    );
  }
);

SyncConnectModal.displayName = 'SyncConnectModal';
