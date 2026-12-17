import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ImageUp,
  Tv,
  X,
} from 'lucide-react';
import {
  SyncManager,
  decodeQrFromImageFile,
  parseKuroSyncDeepLink,
} from '@/services/sync';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './sync.module.css';

export interface AuthorizeTvModalProps {
  visible: boolean;
  activeProfileName: string;
  activeProfileId: string;
  initialCode?: string;
  onClose: () => void;
  onSuccess?: () => void;
}

export const AuthorizeTvModal: React.FC<AuthorizeTvModalProps> = React.memo(
  ({
    visible,
    activeProfileName,
    activeProfileId,
    initialCode = '',
    onClose,
    onSuccess,
  }) => {
    const { theme } = useTheme();
    const dialogRef = React.useRef<HTMLDialogElement>(null);
    const fileInputRef = React.useRef<HTMLInputElement>(null);

    const [code, setCode] = React.useState(initialCode);
    const [deviceLabel, setDeviceLabel] = React.useState('Android TV');
    const [isLoading, setIsLoading] = React.useState(false);
    const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
    const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

    const primaryContrast = getContrastTextColor(theme.colors.primary);

    React.useEffect(() => {
      if (visible) {
        setCode(initialCode.toUpperCase());
        setDeviceLabel('Android TV');
        setErrorMsg(null);
        setSuccessMsg(null);
      }
    }, [visible, initialCode]);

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

    const extractCode = (rawText: string): string => {
      const clean = rawText.trim();
      const parsed = parseKuroSyncDeepLink(clean);
      if (parsed?.code) return parsed.code.slice(0, 8);
      const match = clean.match(/CODE=([A-Z0-9]+)/i);
      if (match?.[1]) return match[1].toUpperCase().slice(0, 8);
      return clean.toUpperCase().slice(0, 8);
    };

    const handleAuthorize = async (overrideCode?: string) => {
      const target = (overrideCode ?? code).trim().toUpperCase();
      if (!target || target.length < 4) {
        setErrorMsg(
          'INSERISCI IL CODICE A 6 CARATTERI MOSTRATO SULLA ANDROID TV'
        );
        return;
      }

      setIsLoading(true);
      setErrorMsg(null);
      setSuccessMsg(null);

      try {
        const res = await SyncManager.approveTvPairing(
          target,
          activeProfileId,
          deviceLabel.trim() || 'Android TV'
        );
        if (res.ok) {
          setSuccessMsg(
            'TV AUTORIZZATA CON SUCCESSO! IL DISPOSITIVO È ORA COLLEGATO.'
          );
          onSuccess?.();
          window.setTimeout(() => {
            onClose();
          }, 1200);
        } else {
          setErrorMsg(res.message || 'AUTORIZZAZIONE TV FALLITA');
        }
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
        const extracted = extractCode(decoded);
        setCode(extracted);
        if (extracted.length >= 4) {
          await handleAuthorize(extracted);
        }
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'IMPOSSIBILE DECODIFICARE QR DELLA TV'
        );
        setIsLoading(false);
      }
    };

    return (
      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-label="AUTORIZZA ANDROID TV"
        onCancel={(e) => {
          e.preventDefault();
          if (!isLoading) onClose();
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current && !isLoading) onClose();
        }}
      >
        <div className={styles.modalHeader}>
          <div className={styles.modalTitleRow}>
            <Tv
              size={18}
              style={{ color: theme.colors.primary }}
              aria-hidden="true"
            />
            <h2 className={styles.modalTitle}>AUTORIZZA ANDROID TV</h2>
          </div>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => !isLoading && onClose()}
            disabled={isLoading}
            aria-label="CHIUDI"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.modalBody}>
          <p className={styles.descText}>
            PROFILO TARGET: <strong>{activeProfileName.toUpperCase()}</strong> •
            DIGITA IL CODICE SULLA TV OPPURE CARICA L&apos;IMMAGINE QR.
          </p>

          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel} htmlFor="tv-pair-code">
              CODICE PAIRING (ES. K7X9P2) O LINK
            </label>
            <input
              id="tv-pair-code"
              type="text"
              className={styles.input}
              style={{
                textAlign: 'center',
                fontSize: '16px',
                fontWeight: 900,
                letterSpacing: '2px',
              }}
              value={code}
              onChange={(e) => {
                setCode(extractCode(e.target.value));
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="A7B9X2"
              disabled={isLoading}
            />
          </div>

          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel} htmlFor="tv-device-label">
              NOME TELEVISORE (OPZIONALE)
            </label>
            <input
              id="tv-device-label"
              type="text"
              className={styles.input}
              value={deviceLabel}
              onChange={(e) => setDeviceLabel(e.target.value)}
              placeholder="Android TV Salotto"
              disabled={isLoading}
            />
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => void handleQrFile(e.target.files?.[0])}
          />

          <div className={styles.actionsRow}>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => fileInputRef.current?.click()}
              disabled={isLoading}
            >
              <ImageUp size={15} aria-hidden="true" />
              <span>CARICA QR TV</span>
            </button>

            <button
              type="button"
              className={styles.primaryBtn}
              style={{
                backgroundColor: theme.colors.primary,
                color: primaryContrast,
              }}
              onClick={() => void handleAuthorize()}
              disabled={isLoading}
              data-testid="approve-tv-btn"
            >
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>{isLoading ? 'INVIO...' : 'AUTORIZZA TV'}</span>
            </button>
          </div>

          {successMsg && (
            <div
              className={styles.noticeBox}
              style={{ borderColor: '#10B981', color: '#34D399' }}
            >
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>{successMsg}</span>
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

AuthorizeTvModal.displayName = 'AuthorizeTvModal';
