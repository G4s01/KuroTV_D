import { AppStorage, StorageKeys } from '@/services/storage/app-storage';
import { isTauriRuntime, openExternalUrl } from '@/services/tauri/platform';
import { getDeviceMetadata } from './device-info';
import { SyncManager } from './sync-manager';

export const SYNC_CONNECT_ROUTE = '/connect';
export const SYNC_DEEP_LINK_REDIRECT_URI = 'kurosync://connect';
export const SYNC_BROWSER_AUTH_TIMEOUT_MS = 180_000;
export const SYNC_OAUTH_PENDING_TTL_MS = 600_000;

const STATE_CHARSET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export interface SyncBrowserAuthPending {
  serverUrl: string;
  state: string;
  redirectUri: string;
  redirectMode: 'loopback' | 'deep_link';
  loopbackSessionId?: string;
  createdAt: number;
}

export interface SyncBrowserAuthResult {
  ok: boolean;
  cancelled?: boolean;
  alreadyHandled?: boolean;
  error?: string;
}

interface RustLoopbackStartResult {
  sessionId: string;
  port: number;
  redirectUri: string;
}

export interface SyncBrowserAuthDriver {
  startLoopback?: () => Promise<RustLoopbackStartResult>;
  waitLoopbackCallback?: (sessionId: string) => Promise<string | null>;
  cancelLoopback?: (sessionId?: string) => Promise<void>;
  openBrowser?: (authUrl: string, redirectUri: string) => Promise<boolean>;
}

export interface ParsedSyncAuthCallback {
  token?: string;
  code?: string;
  state?: string;
  profile?: string;
  error?: string;
  errorDescription?: string;
}

function generateSecureRandomString(length: number, charset: string): string {
  const charsetLen = charset.length;
  const maxValidByte = 256 - (256 % charsetLen);
  let result = '';

  const cryptoObj =
    typeof globalThis !== 'undefined' && globalThis.crypto
      ? globalThis.crypto
      : null;

  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    while (result.length < length) {
      const buf = new Uint8Array(Math.max(16, length * 2));
      cryptoObj.getRandomValues(buf);
      for (let i = 0; i < buf.length && result.length < length; i++) {
        if (buf[i] < maxValidByte) {
          result += charset[buf[i] % charsetLen];
        }
      }
    }
    return result;
  }

  for (let i = 0; i < length; i++) {
    result += charset[Math.floor(Math.random() * charsetLen)];
  }
  return result;
}

export function generateSyncOAuthState(length = 32): string {
  const clamped = Math.max(16, Math.min(64, Math.floor(length)));
  return generateSecureRandomString(clamped, STATE_CHARSET);
}

/**
 * Validates and normalizes a user-supplied KuroTV_S base URL.
 * Rejects unsafe schemes, credentials, and malformed hosts.
 */
export function normalizeSyncServerUrl(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\0\r\n]/.test(trimmed)) return null;

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    const lowerHost = candidate.split(/[/?#]/)[0]?.toLowerCase() || '';
    const isLocalHost =
      lowerHost.startsWith('localhost') ||
      lowerHost.startsWith('127.0.0.1') ||
      lowerHost.startsWith('[::1]');
    candidate = `${isLocalHost ? 'http' : 'https'}://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== 'http:' && protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function buildSyncAuthorizeUrl(params: {
  serverUrl: string;
  redirectUri: string;
  state: string;
  deviceName?: string;
  deviceType?: 'desktop';
  platform?: string;
}): string {
  const normalizedBase = normalizeSyncServerUrl(params.serverUrl);
  if (!normalizedBase) {
    throw new Error('URL istanza KuroTV_S non valido');
  }

  const meta = getDeviceMetadata();
  const url = new URL(`${normalizedBase}${SYNC_CONNECT_ROUTE}`);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('state', params.state);
  url.searchParams.set('device_name', params.deviceName || meta.deviceName);
  url.searchParams.set('device_type', params.deviceType || 'desktop');
  url.searchParams.set('platform', params.platform || meta.platform);
  return url.toString();
}

export function parseSyncAuthCallbackUrl(
  rawUrl: string
): ParsedSyncAuthCallback | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const normalized = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : trimmed.replace(
          /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/\/*/,
          'https://dummy.local/'
        );
    const parsed = new URL(normalized);
    const token =
      parsed.searchParams.get('token')?.trim() ||
      parsed.searchParams.get('qrToken')?.trim() ||
      parsed.searchParams.get('exchangeToken')?.trim() ||
      undefined;
    const code = parsed.searchParams.get('code')?.trim() || undefined;
    const state = parsed.searchParams.get('state')?.trim() || undefined;
    const profile =
      parsed.searchParams.get('profile')?.trim() ||
      parsed.searchParams.get('profileId')?.trim() ||
      undefined;
    const error = parsed.searchParams.get('error')?.trim() || undefined;
    const errorDescription =
      parsed.searchParams.get('error_description')?.trim() || undefined;

    if (!token && !code && !state && !error) return null;
    return { token, code, state, profile, error, errorDescription };
  } catch {
    return null;
  }
}

class SyncBrowserAuthServiceClass {
  private driver: SyncBrowserAuthDriver | null = null;
  private loginInFlight = false;
  private activeSessionId: string | null = null;
  private activeCancelResolve: ((result: SyncBrowserAuthResult) => void) | null =
    null;
  private inFlightCallbackKey: string | null = null;
  private inFlightCallbackPromise: Promise<SyncBrowserAuthResult> | null = null;
  private handledCallbackResults = new Map<
    string,
    { result: SyncBrowserAuthResult; ts: number }
  >();
  private lastCallbackOutcome: {
    state: string;
    result: SyncBrowserAuthResult;
  } | null = null;
  private listeners = new Set<(waiting: boolean) => void>();

  setDriverForTest(driver?: SyncBrowserAuthDriver | null): void {
    this.driver = driver || null;
  }

  resetForTest(): void {
    this.driver = null;
    this.loginInFlight = false;
    this.activeSessionId = null;
    this.activeCancelResolve = null;
    this.inFlightCallbackKey = null;
    this.inFlightCallbackPromise = null;
    this.handledCallbackResults.clear();
    this.lastCallbackOutcome = null;
    AppStorage.remove(StorageKeys.SYNC_OAUTH_PENDING);
    this.notify();
  }

  addListener(listener: (waiting: boolean) => void): () => void {
    this.listeners.add(listener);
    try {
      listener(this.loginInFlight);
    } catch {
      // Safe listener catch
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener(this.loginInFlight);
      } catch {
        // Safe listener catch
      }
    }
  }

  isLoginInFlight(): boolean {
    return this.loginInFlight;
  }

  getActivePending(): SyncBrowserAuthPending | null {
    const pending = AppStorage.getObject<SyncBrowserAuthPending>(
      StorageKeys.SYNC_OAUTH_PENDING
    );
    if (!pending || !pending.state || !pending.serverUrl) return null;
    if (
      !pending.createdAt ||
      Date.now() - pending.createdAt > SYNC_OAUTH_PENDING_TTL_MS
    ) {
      AppStorage.remove(StorageKeys.SYNC_OAUTH_PENDING);
      return null;
    }
    return pending;
  }

  matchesActivePendingState(rawUrl: string): boolean {
    const pending = this.getActivePending();
    if (!pending) return false;
    const parsed = parseSyncAuthCallbackUrl(rawUrl);
    if (!parsed?.state) return false;
    return parsed.state === pending.state;
  }

  private async cancelLoopbackServer(sessionId?: string | null): Promise<void> {
    if (!sessionId) return;
    if (this.driver?.cancelLoopback) {
      await this.driver.cancelLoopback(sessionId).catch(() => {});
      return;
    }
    if (isTauriRuntime()) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('sync_oauth_cancel_loopback', { sessionId });
      } catch {
        // Ignore cancellation failures
      }
    }
  }

  async cancelLogin(): Promise<void> {
    const pending = AppStorage.getObject<SyncBrowserAuthPending>(
      StorageKeys.SYNC_OAUTH_PENDING
    );
    AppStorage.remove(StorageKeys.SYNC_OAUTH_PENDING);
    const sid = this.activeSessionId || pending?.loopbackSessionId || null;
    this.activeSessionId = null;
    await this.cancelLoopbackServer(sid);
    this.loginInFlight = false;
    if (this.activeCancelResolve) {
      const resolve = this.activeCancelResolve;
      this.activeCancelResolve = null;
      resolve({ ok: false, cancelled: true });
    }
    this.notify();
  }

  async startLogin(rawServerUrl: string): Promise<SyncBrowserAuthResult> {
    const serverUrl = normalizeSyncServerUrl(rawServerUrl);
    if (!serverUrl) {
      return {
        ok: false,
        error: "INSERISCI UN URL VALIDO PER LA TUA ISTANZA KUROTV_S.",
      };
    }

    const state = generateSyncOAuthState(32);
    let redirectUri = SYNC_DEEP_LINK_REDIRECT_URI;
    let loopbackSessionId: string | undefined;

    if (this.driver?.startLoopback) {
      try {
        const started = await this.driver.startLoopback();
        redirectUri = started.redirectUri;
        loopbackSessionId = started.sessionId;
      } catch {
        redirectUri = SYNC_DEEP_LINK_REDIRECT_URI;
        loopbackSessionId = undefined;
      }
    } else if (isTauriRuntime()) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const started = await invoke<RustLoopbackStartResult>(
          'sync_oauth_start_loopback'
        );
        redirectUri = started.redirectUri;
        loopbackSessionId = started.sessionId;
      } catch {
        redirectUri = SYNC_DEEP_LINK_REDIRECT_URI;
        loopbackSessionId = undefined;
      }
    }

    const pending: SyncBrowserAuthPending = {
      serverUrl,
      state,
      redirectUri,
      redirectMode: loopbackSessionId ? 'loopback' : 'deep_link',
      loopbackSessionId,
      createdAt: Date.now(),
    };
    AppStorage.setObject(StorageKeys.SYNC_OAUTH_PENDING, pending);

    const authUrl = buildSyncAuthorizeUrl({
      serverUrl,
      redirectUri,
      state,
    });

    this.lastCallbackOutcome = null;
    this.loginInFlight = true;
    this.activeSessionId = loopbackSessionId ?? null;
    this.notify();

    try {
      const opened = this.driver?.openBrowser
        ? await this.driver.openBrowser(authUrl, redirectUri)
        : await openExternalUrl(authUrl);

      if (!opened) {
        AppStorage.remove(StorageKeys.SYNC_OAUTH_PENDING);
        await this.cancelLoopbackServer(loopbackSessionId);
        return {
          ok: false,
          error:
            'IMPOSSIBILE APRIRE IL BROWSER DI SISTEMA PER IL LOGIN KUROSYNC.',
        };
      }

      const cancelPromise = new Promise<SyncBrowserAuthResult>((resolve) => {
        this.activeCancelResolve = resolve;
      });

      if (loopbackSessionId) {
        const waitLoopbackPromise = (async (): Promise<SyncBrowserAuthResult> => {
          let callbackUrl: string | null = null;
          if (this.driver?.waitLoopbackCallback) {
            callbackUrl =
              await this.driver.waitLoopbackCallback(loopbackSessionId);
          } else if (isTauriRuntime()) {
            const { invoke } = await import('@tauri-apps/api/core');
            callbackUrl = await invoke<string | null>(
              'sync_oauth_wait_callback',
              {
                sessionId: loopbackSessionId,
                timeoutMs: SYNC_BROWSER_AUTH_TIMEOUT_MS,
              }
            );
          }

          if (callbackUrl) {
            return await this.handleCallbackUrl(callbackUrl);
          }

          if (this.inFlightCallbackPromise) {
            return await this.inFlightCallbackPromise;
          }

          if (
            this.lastCallbackOutcome &&
            this.lastCallbackOutcome.state === state
          ) {
            return this.lastCallbackOutcome.result;
          }

          const stillPending = this.getActivePending();
          if (!stillPending && SyncManager.isConnected()) {
            return { ok: true, alreadyHandled: true };
          }

          AppStorage.remove(StorageKeys.SYNC_OAUTH_PENDING);
          return { ok: false, cancelled: true };
        })();

        return await Promise.race([waitLoopbackPromise, cancelPromise]);
      }

      const waitFallbackPromise = new Promise<SyncBrowserAuthResult>(
        (resolve) => {
          const startedAt = Date.now();
          const timer = setInterval(() => {
            if (this.inFlightCallbackPromise) {
              clearInterval(timer);
              void this.inFlightCallbackPromise.then(resolve);
              return;
            }
            if (
              this.lastCallbackOutcome &&
              this.lastCallbackOutcome.state === state
            ) {
              clearInterval(timer);
              resolve(this.lastCallbackOutcome.result);
              return;
            }
            if (!this.getActivePending()) {
              clearInterval(timer);
              if (SyncManager.isConnected()) {
                resolve({ ok: true, alreadyHandled: true });
              } else {
                resolve({ ok: false, cancelled: true });
              }
              return;
            }
            if (Date.now() - startedAt > SYNC_BROWSER_AUTH_TIMEOUT_MS) {
              clearInterval(timer);
              AppStorage.remove(StorageKeys.SYNC_OAUTH_PENDING);
              resolve({ ok: false, cancelled: true });
            }
          }, 120);
        }
      );

      return await Promise.race([waitFallbackPromise, cancelPromise]);
    } catch (err: unknown) {
      if (this.inFlightCallbackPromise) {
        return await this.inFlightCallbackPromise;
      }
      const callbackOutcome = this.lastCallbackOutcome as {
        state: string;
        result: SyncBrowserAuthResult;
      } | null;
      if (callbackOutcome && callbackOutcome.state === state) {
        return callbackOutcome.result;
      }
      AppStorage.remove(StorageKeys.SYNC_OAUTH_PENDING);
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message.toUpperCase()
            : 'IMPOSSIBILE COMPLETARE IL LOGIN BROWSER KUROSYNC.',
      };
    } finally {
      const sid = this.activeSessionId;
      this.activeSessionId = null;
      this.activeCancelResolve = null;
      this.loginInFlight = false;
      if (sid) {
        void this.cancelLoopbackServer(sid);
      }
      this.notify();
    }
  }

  async handleCallbackUrl(callbackUrl: string): Promise<SyncBrowserAuthResult> {
    const parsed = parseSyncAuthCallbackUrl(callbackUrl);
    if (!parsed) {
      return {
        ok: false,
        error: 'URL DI RITORNO KUROSYNC NON VALIDO.',
      };
    }

    const tokenOrErr = parsed.token || parsed.code || parsed.error || '';
    const callbackKey = `${tokenOrErr}:${parsed.state || ''}`;
    if (
      this.inFlightCallbackKey === callbackKey &&
      this.inFlightCallbackPromise
    ) {
      return await this.inFlightCallbackPromise;
    }

    const now = Date.now();
    for (const [k, entry] of this.handledCallbackResults.entries()) {
      if (now - entry.ts > 60_000) {
        this.handledCallbackResults.delete(k);
      }
    }

    if (!callbackKey.endsWith(':')) {
      const cached = this.handledCallbackResults.get(callbackKey);
      if (cached) {
        return { ...cached.result, alreadyHandled: true };
      }
    }

    const pending = this.getActivePending();
    if (!pending) {
      return {
        ok: false,
        error: 'SESSIONE DI ACCESSO SCADUTA O GIÀ COMPLETATA. RIPROVA.',
      };
    }

    if (parsed.error) {
      AppStorage.remove(StorageKeys.SYNC_OAUTH_PENDING);
      const errRes: SyncBrowserAuthResult = {
        ok: false,
        cancelled: parsed.error === 'access_denied',
        error: parsed.errorDescription
          ? parsed.errorDescription.toUpperCase()
          : `AUTORIZZAZIONE RIFIUTATA (${parsed.error.toUpperCase()}).`,
      };
      if (!callbackKey.endsWith(':')) {
        this.handledCallbackResults.set(callbackKey, {
          result: errRes,
          ts: Date.now(),
        });
      }
      this.lastCallbackOutcome = { state: pending.state, result: errRes };
      if (this.activeSessionId === pending.loopbackSessionId) {
        this.activeSessionId = null;
      }
      void this.cancelLoopbackServer(pending.loopbackSessionId);
      return errRes;
    }

    if (!parsed.state || parsed.state !== pending.state) {
      AppStorage.remove(StorageKeys.SYNC_OAUTH_PENDING);
      const csrfRes: SyncBrowserAuthResult = {
        ok: false,
        error: 'VERIFICA DI SICUREZZA (STATE CSRF) FALLITA. LOGIN ANNULLATO.',
      };
      if (!callbackKey.endsWith(':')) {
        this.handledCallbackResults.set(callbackKey, {
          result: csrfRes,
          ts: Date.now(),
        });
      }
      this.lastCallbackOutcome = { state: pending.state, result: csrfRes };
      if (this.activeSessionId === pending.loopbackSessionId) {
        this.activeSessionId = null;
      }
      void this.cancelLoopbackServer(pending.loopbackSessionId);
      return csrfRes;
    }

    const exchangeToken = parsed.token || parsed.code;
    if (!exchangeToken) {
      AppStorage.remove(StorageKeys.SYNC_OAUTH_PENDING);
      const missingRes: SyncBrowserAuthResult = {
        ok: false,
        error: 'TOKEN DI AUTORIZZAZIONE MANCANTE NEL CALLBACK.',
      };
      this.lastCallbackOutcome = { state: pending.state, result: missingRes };
      if (this.activeSessionId === pending.loopbackSessionId) {
        this.activeSessionId = null;
      }
      void this.cancelLoopbackServer(pending.loopbackSessionId);
      return missingRes;
    }

    // Consume pending session and register in-flight deduplication SYNCHRONOUSLY
    // (before any await) so simultaneous delivery from kuro://sync-oauth-callback
    // event and sync_oauth_wait_callback IPC shares the same exchange promise.
    AppStorage.remove(StorageKeys.SYNC_OAUTH_PENDING);
    const pendingServerUrl = pending.serverUrl;
    const pendingState = pending.state;
    const pendingLoopbackSessionId = pending.loopbackSessionId;

    // Always use pending.serverUrl (never trust a server URL from the callback query string)
    const exchangePromise = SyncManager.connectWithToken(
      pendingServerUrl,
      exchangeToken,
      parsed.profile
    )
      .then((res): SyncBrowserAuthResult => {
        if (res.ok) return { ok: true };
        return {
          ok: false,
          error: (res.message || 'COLLEGAMENTO KUROSYNC FALLITO.').toUpperCase(),
        };
      })
      .catch((err: unknown): SyncBrowserAuthResult => ({
        ok: false,
        error:
          err instanceof Error
            ? err.message.toUpperCase()
            : 'COLLEGAMENTO KUROSYNC FALLITO.',
      }))
      .then((result) => {
        if (!callbackKey.endsWith(':')) {
          this.handledCallbackResults.set(callbackKey, {
            result,
            ts: Date.now(),
          });
        }
        this.lastCallbackOutcome = { state: pendingState, result };
        return result;
      })
      .finally(() => {
        if (this.inFlightCallbackKey === callbackKey) {
          this.inFlightCallbackKey = null;
          this.inFlightCallbackPromise = null;
        }
      });

    this.inFlightCallbackKey = callbackKey;
    this.inFlightCallbackPromise = exchangePromise;
    if (this.activeSessionId === pendingLoopbackSessionId) {
      this.activeSessionId = null;
    }
    void this.cancelLoopbackServer(pendingLoopbackSessionId);

    return await exchangePromise;
  }
}

export const SyncBrowserAuthService = new SyncBrowserAuthServiceClass();
