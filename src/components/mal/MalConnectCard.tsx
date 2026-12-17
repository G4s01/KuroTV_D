import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  ExternalLink,
  HelpCircle,
  KeyRound,
  Loader2,
  LogIn,
  XCircle,
} from 'lucide-react';
import malSvg from '@/assets/icons/myanimelist.svg';
import {
  MAL_API_CONFIG_URL,
  MAL_LOOPBACK_REDIRECT_URI,
  MAL_REDIRECT_URI,
  MalAuthService,
  addMalDataListener,
  getEffectiveMalClientId,
  getPreferredMalRedirectMode,
  isValidMalClientId,
  setPreferredMalRedirectMode,
  setStoredMalClientId,
  type MalRedirectMode,
} from '@/services/mal';
import { openExternalUrl } from '@/services/tauri/platform';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './mal.module.css';

export interface MalConnectCardProps {
  onConnected?: () => void;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Ignore clipboard write failure
  }
  return false;
}

export const MalConnectCard: React.FC<MalConnectCardProps> = React.memo(
  function MalConnectCard({ onConnected }) {
    const { theme } = useTheme();
    const primaryContrast = getContrastTextColor(theme.colors.primary);

    const [authStatus, setAuthStatus] = React.useState(() => MalAuthService.getStatus());
    const [redirectMode, setRedirectMode] = React.useState<MalRedirectMode>(() =>
      getPreferredMalRedirectMode()
    );
    const initialClientId = React.useMemo(() => getEffectiveMalClientId(), []);
    const clientIdRef = React.useRef<HTMLInputElement>(null);
    const lastClientIdRef = React.useRef<string>(initialClientId);
    const [inputKey, setInputKey] = React.useState(0);
    const [hasText, setHasText] = React.useState(() => initialClientId.length > 0);
    const [isClientIdValid, setIsClientIdValid] = React.useState(() =>
      isValidMalClientId(initialClientId)
    );

    const callbackInputRef = React.useRef<HTMLInputElement>(null);
    const [callbackInputKey, setCallbackInputKey] = React.useState(0);
    const [isGuideExpanded, setIsGuideExpanded] = React.useState(false);
    const [copiedTarget, setCopiedTarget] = React.useState<MalRedirectMode | null>(null);
    const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const [isSubmitting, setIsSubmitting] = React.useState(false);
    const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

    React.useEffect(() => {
      const unsub = addMalDataListener(() => {
        const nextStatus = MalAuthService.getStatus();
        setAuthStatus((prev) => {
          if (prev.profileScopeId !== nextStatus.profileScopeId) {
            const scopedId = getEffectiveMalClientId();
            lastClientIdRef.current = scopedId;
            setHasText(scopedId.length > 0);
            setIsClientIdValid(isValidMalClientId(scopedId));
            setRedirectMode(getPreferredMalRedirectMode());
            setInputKey((k) => k + 1);
          }
          return nextStatus;
        });
      });
      return () => {
        unsub();
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      };
    }, []);

    const activeRedirectUri =
      redirectMode === 'loopback' ? MAL_LOOPBACK_REDIRECT_URI : MAL_REDIRECT_URI;

    const handleChangeClientId = (text: string) => {
      lastClientIdRef.current = text;
      const nextHasText = text.trim().length > 0;
      const nextValid = isValidMalClientId(text);
      setHasText((prev) => (prev !== nextHasText ? nextHasText : prev));
      setIsClientIdValid((prev) => (prev !== nextValid ? nextValid : prev));
      setErrorMsg((prev) => (prev ? null : prev));
    };

    const handleClearClientId = () => {
      lastClientIdRef.current = '';
      setHasText(false);
      setIsClientIdValid(false);
      setStoredMalClientId('');
      setErrorMsg(null);
      setInputKey((k) => k + 1);
    };

    const handleSelectRedirectMode = (mode: MalRedirectMode) => {
      setRedirectMode(mode);
      setPreferredMalRedirectMode(mode);
    };

    const handleCopyRedirectUri = async (mode: MalRedirectMode) => {
      const uri = mode === 'loopback' ? MAL_LOOPBACK_REDIRECT_URI : MAL_REDIRECT_URI;
      const ok = await copyText(uri);
      if (ok) {
        setCopiedTarget(mode);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedTarget(null), 2500);
      }
    };

    const handleConnect = async () => {
      if (isSubmitting) return;
      const candidate = (clientIdRef.current?.value ?? lastClientIdRef.current).trim();
      if (!isValidMalClientId(candidate)) {
        setErrorMsg(
          'INSERISCI UN CLIENT ID MYANIMELIST VALIDO (ALMENO 16 CARATTERI ALFANUMERICI).'
        );
        return;
      }

      setIsSubmitting(true);
      setErrorMsg(null);
      try {
        const res = await MalAuthService.startLogin(candidate, { redirectMode });
        if (res.ok) {
          onConnected?.();
        } else if (!res.cancelled) {
          setErrorMsg(res.error || 'AUTENTICAZIONE MYANIMELIST FALLITA.');
        }
      } catch (err: unknown) {
        setErrorMsg(
          (err instanceof Error ? err.message : 'ERRORE DURANTE IL LOGIN MYANIMELIST.').toUpperCase()
        );
      } finally {
        setIsSubmitting(false);
      }
    };

    const handleManualCallbackSubmit = async () => {
      const rawUrl = callbackInputRef.current?.value?.trim() || '';
      if (!rawUrl) return;
      setErrorMsg(null);
      const res = await MalAuthService.handleCallbackUrl(rawUrl);
      if (res.ok) {
        setCallbackInputKey((k) => k + 1);
        onConnected?.();
      } else if (!res.cancelled) {
        setErrorMsg(res.error || 'CALLBACK OAUTH NON VALIDO.');
      }
    };

    return (
      <div className={styles.connectCard} data-testid="mal-connect-card">
        <div className={styles.connectHeader}>
          <img src={malSvg} alt="" className={styles.connectIcon} aria-hidden="true" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 className={styles.connectTitle}>COLLEGA MYANIMELIST</h2>
            <p className={styles.connectSubtitle}>
              {authStatus.isKuroSyncLinked
                ? `PROFILO KUROSYNC: ${(authStatus.kuroSyncProfileName || 'PRINCIPALE').toUpperCase()} • ACCOUNT E TOKEN MAL LEGATI A QUESTO PROFILO`
                : 'SFOGLIA IN CORSO, DA GUARDARE E COMPLETATI • PROFILO LOCALE DISCONNESSO DA KUROSYNC'}
            </p>
          </div>
        </div>

        <button
          type="button"
          className={styles.guideToggleBtn}
          style={{
            borderColor: isGuideExpanded ? theme.colors.primary : undefined,
          }}
          onClick={() => setIsGuideExpanded((v) => !v)}
          aria-expanded={isGuideExpanded}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <HelpCircle size={17} color={theme.colors.primary} aria-hidden="true" />
            <span style={{ fontSize: 11, fontWeight: 900 }}>
              {isGuideExpanded ? 'NASCONDI GUIDA CLIENT ID' : 'COME OTTENERE IL CLIENT ID'}
            </span>
          </span>
          {isGuideExpanded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
        </button>

        {isGuideExpanded && (
          <div className={styles.guideBox}>
            <p className={styles.guideStepText}>
              1. APRI MYANIMELIST.NET/APICONFIG E CREA UNA NUOVA APP.
            </p>
            <p className={styles.guideStepText} style={{ color: 'var(--kuro-text-secondary)' }}>
              2. APP TYPE: SELEZIONA &quot;OTHER&quot; OPPURE &quot;ANDROID&quot; (NON &quot;WEB&quot;, COSÌ NON SERVE CLIENT SECRET).
            </p>
            <p className={styles.guideStepText} style={{ color: 'var(--kuro-text-secondary)' }}>
              3. APP DESCRIPTION: ALMENO 50 CARATTERI ALFANUMERICI SENZA CARATTERI SPECIALI.
            </p>
            <p className={styles.guideStepText} style={{ color: theme.colors.primary }}>
              4. APP REDIRECT URL: {activeRedirectUri}
            </p>
            <p className={styles.guideStepText} style={{ color: 'var(--kuro-text-secondary)' }}>
              5. COMMERCIAL: NON-COMMERCIAL • PURPOSE: PERSONAL / HOBBY. COPIA IL CLIENT ID GENERATO QUI SOTTO.
            </p>

            <div className={styles.guideActionsRow}>
              <button
                type="button"
                className={styles.secondaryBtn}
                style={{
                  flex: 1,
                  borderColor: copiedTarget === redirectMode ? '#10B981' : theme.colors.primary,
                  color: copiedTarget === redirectMode ? '#10B981' : theme.colors.primary,
                }}
                onClick={() => void handleCopyRedirectUri(redirectMode)}
              >
                {copiedTarget === redirectMode ? <CheckCircle2 size={15} /> : <Copy size={15} />}
                <span>
                  {copiedTarget === redirectMode ? 'COPIATO!' : `COPIA ${redirectMode === 'loopback' ? 'LOOPBACK URL' : 'DEEP-LINK'}`}
                </span>
              </button>

              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => void openExternalUrl(MAL_API_CONFIG_URL)}
              >
                <ExternalLink size={15} />
                <span>APRI MAL</span>
              </button>
            </div>
          </div>
        )}

        <div>
          <span className={styles.fieldLabel}>METODO CALLBACK OAUTH DESKTOP</span>
          <div className={styles.redirectModeRow}>
            <button
              type="button"
              className={styles.tabBtn}
              style={{
                backgroundColor:
                  redirectMode === 'loopback' ? theme.colors.primary : undefined,
                borderColor: redirectMode === 'loopback' ? theme.colors.primary : undefined,
                color: redirectMode === 'loopback' ? primaryContrast : undefined,
              }}
              onClick={() => handleSelectRedirectMode('loopback')}
              data-testid="mal-mode-loopback"
            >
              LOOPBACK LOCALE (127.0.0.1)
            </button>
            <button
              type="button"
              className={styles.tabBtn}
              style={{
                backgroundColor:
                  redirectMode === 'deep_link' ? theme.colors.primary : undefined,
                borderColor: redirectMode === 'deep_link' ? theme.colors.primary : undefined,
                color: redirectMode === 'deep_link' ? primaryContrast : undefined,
              }}
              onClick={() => handleSelectRedirectMode('deep_link')}
              data-testid="mal-mode-deeplink"
            >
              DEEP-LINK (KUROTV://)
            </button>
          </div>
        </div>

        <div>
          <label className={styles.fieldLabel} htmlFor="mal-client-id-input">
            CLIENT ID PERSONALE (SOLO LOCALE)
          </label>
          <div
            className={styles.searchBox}
            style={{
              borderColor: isClientIdValid
                ? '#10B981'
                : hasText
                ? '#F59E0B'
                : undefined,
            }}
          >
            <KeyRound
              size={16}
              color={isClientIdValid ? '#10B981' : theme.colors.textMuted}
              aria-hidden="true"
            />
            <input
              id="mal-client-id-input"
              key={inputKey}
              ref={clientIdRef}
              type="text"
              className={styles.searchInput}
              placeholder="INCOLLA IL TUO CLIENT ID MAL..."
              defaultValue={lastClientIdRef.current}
              onChange={(e) => handleChangeClientId(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleConnect();
                }
              }}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              data-testid="mal-client-id-input"
            />
            {hasText && (
              <button
                type="button"
                className={styles.clearInputBtn}
                onClick={handleClearClientId}
                aria-label="PULISCI CLIENT ID"
              >
                <XCircle size={16} />
              </button>
            )}
          </div>
        </div>

        {isSubmitting && (
          <div className={styles.guideBox} data-testid="mal-manual-callback-box">
            <span className={styles.fieldLabel} style={{ marginBottom: 2 }}>
              ATTESA CONFERMA NEL BROWSER • OPPURE INCOLLA URL DI RITORNO
            </span>
            <div className={styles.searchAndSortRow}>
              <div className={styles.searchBox}>
                <ClipboardPaste size={15} color={theme.colors.textMuted} aria-hidden="true" />
                <input
                  key={callbackInputKey}
                  ref={callbackInputRef}
                  type="text"
                  className={styles.searchInput}
                  placeholder={`INCOLLA ${activeRedirectUri}?code=...`}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </div>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => void handleManualCallbackSubmit()}
              >
                <span>APPLICA URL</span>
              </button>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => void MalAuthService.cancelLogin()}
              >
                <span>ANNULLA</span>
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div
            className={styles.inlineBanner}
            style={{
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              borderColor: '#EF4444',
              color: '#EF4444',
            }}
          >
            <AlertCircle size={16} aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <button
          type="button"
          className={styles.primaryBtn}
          style={{
            backgroundColor: isClientIdValid ? theme.colors.primary : 'var(--kuro-surface-subtle)',
            color: isClientIdValid ? primaryContrast : theme.colors.textMuted,
          }}
          disabled={isSubmitting}
          onClick={() => void handleConnect()}
          data-testid="mal-connect-submit"
        >
          {isSubmitting ? (
            <>
              <Loader2 size={17} className={styles.spin} aria-hidden="true" />
              <span>ATTESA AUTORIZZAZIONE...</span>
            </>
          ) : (
            <>
              <LogIn size={17} aria-hidden="true" />
              <span>CONNETTI MYANIMELIST</span>
            </>
          )}
        </button>
      </div>
    );
  }
);
