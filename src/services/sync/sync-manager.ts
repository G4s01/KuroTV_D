import { DownloadService } from '@/services/downloads/download-service';
import {
  AppStorage,
  StorageKeys,
  type SaveProgressPayload,
} from '@/services/storage/app-storage';
import { KuroSyncClient, KuroSyncHttpError } from './client';
import {
  parseKuroSyncDeepLink,
  type KuroSyncDeepLinkPayload,
} from './deep-link';
import { getDeviceMetadata } from './device-info';
import {
  applyRemoteMalAuthRecordForScope,
  clearSyncedMalProfileData,
  getActiveMalProfileScope,
  getMalAuthSyncRecordForScope,
  getMalSettingsForScope,
  notifyMalScopeChanged,
  notifyMalSettingsSynced,
  saveMalSettingsForScope,
} from './mal-bridge';
import { mergeLocalAndRemote } from './merge';
import {
  DEFAULT_CONFIRM_SINGLE_EPISODE_DOWNLOAD,
  DEFAULT_THEME_SETTINGS,
  normalizeConfirmSingleEpisodeDownload,
  normalizeMalSettings,
  normalizeNotificationSettings,
  normalizeThemeSettings,
  type CreateProfileRequest,
  type DeltaPushRequest,
  type DeviceItem,
  type DeviceType,
  type LocalStorageState,
  type ProfileItem,
  type RevokeWebSessionsRequest,
  type UpdateDeviceRequest,
  type UpdateProfileRequest,
  type WatchHistoryItem,
  type WatchProgressItem,
} from './types';

export const DEFAULT_SYNC_SERVER_URL = '';
export const KUROSYNC_GITHUB_REPO_URL = 'https://github.com/G4s01/KuroTV_S';
export const PLAYBACK_SYNC_DEBOUNCE_MS = 45_000;

export type SyncErrorKind = 'auth' | 'proxy_blocked' | 'network' | null;

export interface SyncStatus {
  isConnected: boolean;
  isPaused: boolean;
  isSyncing: boolean;
  serverUrl: string;
  profileName: string;
  profileId: string;
  lastSyncTime: number | null;
  lastError: string | null;
  lastErrorKind: SyncErrorKind;
  isErrorDismissed: boolean;
  isAutoSyncSuppressed: boolean;
  pendingCount: number;
}

function extractSyncErrorDetails(
  err?: unknown,
  status?: number,
  meta?: { isProxyBlock?: boolean; isHtmlResponse?: boolean }
): {
  message: string;
  status?: number;
  isProxyBlock: boolean;
  isHtmlResponse: boolean;
  isKuroSyncJson: boolean;
} {
  const errObj = err && typeof err === 'object' ? (err as Record<string, unknown>) : null;
  const message =
    typeof err === 'string'
      ? err
      : errObj && 'message' in errObj
      ? String(errObj.message || '')
      : '';
  const effectiveStatus =
    typeof status === 'number'
      ? status
      : errObj && typeof errObj.status === 'number'
      ? errObj.status
      : undefined;
  const isProxyBlock = Boolean(
    meta?.isProxyBlock ||
      (errObj && errObj.isProxyBlock) ||
      (err instanceof KuroSyncHttpError && err.isProxyBlock)
  );
  const isHtmlResponse = Boolean(
    meta?.isHtmlResponse ||
      (errObj && errObj.isHtmlResponse) ||
      (err instanceof KuroSyncHttpError && err.isHtmlResponse)
  );
  const isKuroSyncJson = Boolean(
    (errObj && errObj.isKuroSyncJson) ||
      (err instanceof KuroSyncHttpError && err.isKuroSyncJson)
  );

  return {
    message,
    status: effectiveStatus,
    isProxyBlock,
    isHtmlResponse,
    isKuroSyncJson,
  };
}

export function isSyncProxyBlockError(
  err?: unknown,
  status?: number,
  meta?: { isProxyBlock?: boolean; isHtmlResponse?: boolean }
): boolean {
  const info = extractSyncErrorDetails(err, status, meta);
  if (info.isProxyBlock || info.isHtmlResponse) return true;
  if (info.status === 403 && !info.isKuroSyncJson) return true;
  if (!info.message) return false;
  return /cloudflare|error code:\s*1020|attention required|you have been blocked|accesso bloccato|connessione al server rifiutata/i.test(
    info.message
  );
}

/**
 * Identifies genuine KuroTV_S token/authorization errors (`401` JSON, or explicit `403` JSON from KuroSync)
 * while NEVER classifying Cloudflare/reverse-proxy HTML `403` blocks or network/5xx errors as auth failures.
 */
export function isSyncAuthError(
  err?: unknown,
  status?: number,
  meta?: { isProxyBlock?: boolean; isHtmlResponse?: boolean }
): boolean {
  const info = extractSyncErrorDetails(err, status, meta);
  if (info.isProxyBlock || info.isHtmlResponse) return false;
  if (info.status === 403) {
    return info.isKuroSyncJson;
  }
  if (isSyncProxyBlockError(err, info.status, meta)) return false;
  if (info.status === 401) return true;
  if (!info.message) return false;
  const lower = info.message.toLowerCase();
  return (
    lower.includes('401') ||
    lower.includes('unauthorized') ||
    lower.includes('token non valido') ||
    lower.includes('token non autorizzato') ||
    lower.includes('invalid or revoked token') ||
    lower.includes('sessione scaduta')
  );
}

export function classifySyncError(
  err?: unknown,
  status?: number,
  meta?: { isProxyBlock?: boolean; isHtmlResponse?: boolean }
): SyncErrorKind {
  if (isSyncProxyBlockError(err, status, meta)) return 'proxy_blocked';
  if (isSyncAuthError(err, status, meta)) return 'auth';
  return 'network';
}

export { parseKuroSyncDeepLink, type KuroSyncDeepLinkPayload };

function sanitizePushPayload(
  payload: DeltaPushRequest,
  includeMalAuth = AppStorage.getSyncServerSupportsMalAuth()
): DeltaPushRequest {
  const sanitized: DeltaPushRequest = { ...payload };

  if (includeMalAuth && sanitized.malAuth) {
    const ma = sanitized.malAuth;
    if (ma.clientId && ma.accessToken && ma.refreshToken) {
      sanitized.malAuth = {
        profileId: ma.profileId,
        clientId: ma.clientId.trim(),
        accessToken: ma.accessToken,
        refreshToken: ma.refreshToken,
        expiresAt: typeof ma.expiresAt === 'number' ? ma.expiresAt : 0,
        tokenType: ma.tokenType || 'Bearer',
        username: ma.username,
        userId: ma.userId,
        picture: ma.picture,
        updatedAt:
          typeof ma.updatedAt === 'number' && ma.updatedAt > 0
            ? ma.updatedAt
            : Date.now(),
      };
    } else {
      delete sanitized.malAuth;
    }
  } else {
    delete sanitized.malAuth;
  }

  if (Array.isArray(sanitized.favorites)) {
    sanitized.favorites = sanitized.favorites.map((f) => ({
      ...f,
      title: f.title || 'Anime',
      thumbnail: f.thumbnail || '',
      link: f.link || '',
      genres: Array.isArray(f.genres) ? f.genres : [],
      updatedAt: f.updatedAt || Date.now(),
    }));
  }

  if (Array.isArray(sanitized.continueWatching)) {
    sanitized.continueWatching = sanitized.continueWatching.map((c) => ({
      ...c,
      title: c.title || 'Anime',
      thumbnail: c.thumbnail || '',
      episodeId: c.episodeId || '',
      episodeNumber: typeof c.episodeNumber === 'number' ? c.episodeNumber : 1,
      position: typeof c.position === 'number' ? c.position : 0,
      duration: typeof c.duration === 'number' ? c.duration : 0,
      percentage: typeof c.percentage === 'number' ? c.percentage : 0,
      isCaughtUp: Boolean(c.isCaughtUp),
      updatedAt: c.updatedAt || Date.now(),
    }));
  }

  if (Array.isArray(sanitized.watchHistory)) {
    sanitized.watchHistory = sanitized.watchHistory.map((h) => ({
      ...h,
      title: h.title || 'Anime',
      thumbnail: h.thumbnail || '',
      episodeId: h.episodeId || '',
      episodeNumber: typeof h.episodeNumber === 'number' ? h.episodeNumber : 1,
      position: typeof h.position === 'number' ? h.position : 0,
      duration: typeof h.duration === 'number' ? h.duration : 0,
      progressPercent:
        typeof h.progressPercent === 'number' ? h.progressPercent : 0,
      isCompleted: Boolean(h.isCompleted),
      updatedAt: h.updatedAt || Date.now(),
    }));
  }

  if (Array.isArray(sanitized.watchProgress)) {
    sanitized.watchProgress = sanitized.watchProgress.map((p) => ({
      ...p,
      animeTitle: p.animeTitle || 'Anime',
      thumbnail: p.thumbnail || '',
      episodeId: p.episodeId || '',
      episodeNumber: typeof p.episodeNumber === 'number' ? p.episodeNumber : 1,
      currentTime: typeof p.currentTime === 'number' ? p.currentTime : 0,
      duration: typeof p.duration === 'number' ? p.duration : 0,
      percentage: typeof p.percentage === 'number' ? p.percentage : 0,
      isCompleted: Boolean(p.isCompleted),
      updatedAt: p.updatedAt || Date.now(),
    }));
  }

  if (Array.isArray(sanitized.searchHistory)) {
    sanitized.searchHistory = sanitized.searchHistory
      .filter(
        (s) => s && typeof s.query === 'string' && s.query.trim().length > 0
      )
      .map((s) => ({
        query: s.query.trim(),
        timestamp:
          typeof s.timestamp === 'number' && s.timestamp > 0
            ? s.timestamp
            : Date.now(),
      }));
  }

  if (
    sanitized.sharedSettings &&
    typeof sanitized.sharedSettings === 'object' &&
    !Array.isArray(sanitized.sharedSettings)
  ) {
    const nextSharedSettings: Record<string, unknown> = {
      ...sanitized.sharedSettings,
    };
    // Strictly exclude device-local-only keys from ever being pushed
    delete nextSharedSettings['player.brightness'];
    delete nextSharedSettings.brightness;
    delete nextSharedSettings.navBarMode;
    delete nextSharedSettings.customDirectoryUri;
    delete nextSharedSettings.wifiOnly;
    delete nextSharedSettings.NOTIFICATION_STATE;
    delete nextSharedSettings.notificationState;

    if ('malSettings' in nextSharedSettings) {
      if (
        nextSharedSettings.malSettings &&
        typeof nextSharedSettings.malSettings === 'object' &&
        !Array.isArray(nextSharedSettings.malSettings)
      ) {
        nextSharedSettings.malSettings = normalizeMalSettings(
          nextSharedSettings.malSettings
        );
      } else {
        delete nextSharedSettings.malSettings;
      }
    }
    if ('themeSettings' in nextSharedSettings) {
      if (
        nextSharedSettings.themeSettings &&
        typeof nextSharedSettings.themeSettings === 'object' &&
        !Array.isArray(nextSharedSettings.themeSettings)
      ) {
        nextSharedSettings.themeSettings = normalizeThemeSettings(
          nextSharedSettings.themeSettings
        );
      } else {
        delete nextSharedSettings.themeSettings;
      }
    }
    if ('notificationSettings' in nextSharedSettings) {
      if (
        nextSharedSettings.notificationSettings &&
        typeof nextSharedSettings.notificationSettings === 'object' &&
        !Array.isArray(nextSharedSettings.notificationSettings)
      ) {
        nextSharedSettings.notificationSettings = normalizeNotificationSettings(
          nextSharedSettings.notificationSettings
        );
      } else {
        delete nextSharedSettings.notificationSettings;
      }
    }
    if (
      'confirmSingleEpisodeDownload' in nextSharedSettings &&
      nextSharedSettings.confirmSingleEpisodeDownload !== undefined
    ) {
      nextSharedSettings.confirmSingleEpisodeDownload =
        normalizeConfirmSingleEpisodeDownload(
          nextSharedSettings.confirmSingleEpisodeDownload
        );
    }
    sanitized.sharedSettings = nextSharedSettings;
  }

  if (Array.isArray(sanitized.deletions)) {
    const validTypes = new Set([
      'favorite',
      'continue_watching',
      'watch_history',
      'watch_progress',
      'shared_settings',
      'search_history',
    ]);
    if (includeMalAuth) {
      validTypes.add('mal_auth');
    }
    sanitized.deletions = sanitized.deletions
      .filter((d) => d && typeof d.key === 'string' && validTypes.has(d.type))
      .map((d) => ({
        type: d.type,
        key: d.key,
        deletedAt:
          typeof d.deletedAt === 'number' && d.deletedAt > 0
            ? d.deletedAt
            : Date.now(),
      }));
  }

  return sanitized;
}

function hasPayloadContent(payload: DeltaPushRequest): boolean {
  return Boolean(
    (payload.favorites && payload.favorites.length > 0) ||
      (payload.continueWatching && payload.continueWatching.length > 0) ||
      (payload.watchHistory && payload.watchHistory.length > 0) ||
      (payload.watchProgress && payload.watchProgress.length > 0) ||
      (payload.sharedSettings &&
        Object.keys(payload.sharedSettings).length > 0) ||
      (payload.searchHistory && payload.searchHistory.length > 0) ||
      payload.malAuth ||
      (payload.deletions && payload.deletions.length > 0)
  );
}

class SyncManagerClass {
  private client: KuroSyncClient;
  private isSyncing = false;
  private activeSyncPromise: Promise<unknown> | null = null;
  private lastError: string | null = null;
  private lastErrorKind: SyncErrorKind = null;
  private isErrorDismissed = false;
  private isAutoSyncSuppressed = false;
  private lastSwitchStatus: number | undefined = undefined;
  private lastSwitchErrorKind: SyncErrorKind = null;
  private listeners = new Set<(status: SyncStatus) => void>();
  private lastKnownServerUrl = '';

  private autoSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private periodicSyncTimer: ReturnType<typeof setInterval> | null = null;

  private lastPlaybackPushTime = 0;
  private lastPlaybackPos = 0;
  private pendingPlaybackPayload:
    | (SaveProgressPayload & {
        currentTime: number;
        duration: number;
        isCompleted?: boolean;
      })
    | null = null;

  private lastPullDeltaTime = 0;

  constructor() {
    let serverUrl = (
      AppStorage.getString(StorageKeys.SYNC_SERVER_URL) || ''
    ).trim();
    if (!serverUrl) {
      serverUrl = (
        AppStorage.getString('sync.server_url_backup') ||
        DEFAULT_SYNC_SERVER_URL
      ).trim();
      if (serverUrl) {
        AppStorage.setString(StorageKeys.SYNC_SERVER_URL, serverUrl);
      }
    }
    const deviceToken = AppStorage.getString(StorageKeys.SYNC_DEVICE_TOKEN);

    if (serverUrl) {
      this.lastKnownServerUrl = serverUrl;
      AppStorage.setString('sync.server_url_backup', serverUrl);
    }

    this.client = new KuroSyncClient({
      baseUrl: serverUrl,
      deviceToken: deviceToken || undefined,
    });

    AppStorage.addMutationListener((type) => {
      if (type === 'watchProgress' || type === 'playbackProgress') return;
      if (
        this.pendingPlaybackPayload !== null &&
        (type === 'watchHistory' || type === 'continueWatching')
      ) {
        return;
      }
      if (this.isConnected() && this.isBackgroundSyncSuppressed()) {
        this.notify();
        return;
      }
      this.scheduleAutoSync(1500);
    });
  }

  /**
   * Re-reads persisted credentials/state from storage (used after clearAll/tests).
   */
  reloadFromStorage(): void {
    this.cancelAutoSync();
    this.stopPeriodicSync();
    this.isSyncing = false;
    this.activeSyncPromise = null;
    this.pendingPlaybackPayload = null;
    this.lastPlaybackPushTime = 0;
    this.lastPlaybackPos = 0;
    this.lastPullDeltaTime = 0;
    this.lastError = null;
    this.lastErrorKind = null;
    this.isErrorDismissed = false;
    this.isAutoSyncSuppressed = false;
    const savedUrl = (
      AppStorage.getString(StorageKeys.SYNC_SERVER_URL) ||
      AppStorage.getString('sync.server_url_backup') ||
      ''
    ).trim();
    const savedToken =
      AppStorage.getString(StorageKeys.SYNC_DEVICE_TOKEN)?.trim() || undefined;
    this.lastKnownServerUrl = savedUrl;
    this.client.setBaseUrl(savedUrl);
    this.client.setDeviceToken(savedToken);
    this.notify();
  }

  scheduleAutoSync(delayMs = 1500): void {
    if (!this.isConnected() || this.isBackgroundSyncSuppressed()) return;
    if (this.autoSyncTimer) {
      clearTimeout(this.autoSyncTimer);
    }
    this.autoSyncTimer = setTimeout(() => {
      this.autoSyncTimer = null;
      if (
        this.isConnected() &&
        !this.isBackgroundSyncSuppressed() &&
        !this.isSyncing
      ) {
        this.pushPending(false).catch(() => {});
      }
    }, delayMs);
  }

  cancelAutoSync(): void {
    if (this.autoSyncTimer) {
      clearTimeout(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }
  }

  startPeriodicSync(intervalMs = 60_000): void {
    this.stopPeriodicSync();
    if (!this.isConnected() || this.isBackgroundSyncSuppressed()) return;
    this.periodicSyncTimer = setInterval(() => {
      if (
        this.isConnected() &&
        !this.isBackgroundSyncSuppressed() &&
        !this.isSyncing
      ) {
        this.pullDelta().catch(() => {});
      }
    }, intervalMs);
  }

  stopPeriodicSync(): void {
    if (this.periodicSyncTimer) {
      clearInterval(this.periodicSyncTimer);
      this.periodicSyncTimer = null;
    }
  }

  isPaused(): boolean {
    return AppStorage.isSyncPaused();
  }

  isBackgroundSyncSuppressed(): boolean {
    return this.isPaused() || this.isAutoSyncSuppressed;
  }

  setPaused(paused: boolean): void {
    const next = Boolean(paused);
    AppStorage.setSyncPaused(next);
    if (next) {
      this.cancelAutoSync();
      this.stopPeriodicSync();
      this.isErrorDismissed = true;
      this.notify();
      return;
    }

    this.isAutoSyncSuppressed = false;
    this.isErrorDismissed = false;
    this.lastError = null;
    this.lastErrorKind = null;
    this.notify();

    if (this.isConnected()) {
      this.performFullSync(undefined, false, { manual: true })
        .then((res) => {
          if (res.ok) {
            this.startPeriodicSync(60_000);
          }
        })
        .catch(() => {});
    }
  }

  dismissError(): void {
    this.isErrorDismissed = true;
    if (
      this.lastErrorKind === 'proxy_blocked' ||
      this.lastErrorKind === 'network'
    ) {
      this.isAutoSyncSuppressed = true;
      this.cancelAutoSync();
      this.stopPeriodicSync();
    }
    this.notify();
  }

  private persistServerUrl(url: string): void {
    const cleanUrl = url.trim().replace(/\/+$/, '');
    if (!cleanUrl) return;
    this.lastKnownServerUrl = cleanUrl;
    this.client.setBaseUrl(cleanUrl);
    AppStorage.setString(StorageKeys.SYNC_SERVER_URL, cleanUrl);
    AppStorage.setString('sync.server_url_backup', cleanUrl);
  }

  private ensureClientConfigured(): void {
    let serverUrl = (
      AppStorage.getString(StorageKeys.SYNC_SERVER_URL) || ''
    ).trim();
    if (!serverUrl) {
      serverUrl = (
        AppStorage.getString('sync.server_url_backup') || ''
      ).trim();
      if (serverUrl) {
        AppStorage.setString(StorageKeys.SYNC_SERVER_URL, serverUrl);
      }
    }
    if (!serverUrl && this.lastKnownServerUrl) {
      serverUrl = this.lastKnownServerUrl;
      AppStorage.setString(StorageKeys.SYNC_SERVER_URL, serverUrl);
      AppStorage.setString('sync.server_url_backup', serverUrl);
    }
    if (!serverUrl && this.client.getBaseUrl()) {
      serverUrl = this.client.getBaseUrl();
      AppStorage.setString(StorageKeys.SYNC_SERVER_URL, serverUrl);
      AppStorage.setString('sync.server_url_backup', serverUrl);
    }

    if (serverUrl) {
      this.lastKnownServerUrl = serverUrl;
      if (this.client.getBaseUrl() !== serverUrl) {
        this.client.setBaseUrl(serverUrl);
      }
    }

    const token = AppStorage.getString(StorageKeys.SYNC_DEVICE_TOKEN)?.trim();
    if (token && this.client.getDeviceToken() !== token) {
      this.client.setDeviceToken(token);
    }
  }

  private notify(): void {
    const currentStatus = this.getStatus();
    for (const listener of this.listeners) {
      try {
        listener(currentStatus);
      } catch {
        // Safe listener catch
      }
    }
  }

  addSyncListener(listener: (status: SyncStatus) => void): () => void {
    this.listeners.add(listener);
    try {
      listener(this.getStatus());
    } catch {
      // Safe fallback
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  getStatus(): SyncStatus {
    this.ensureClientConfigured();
    const deviceToken = AppStorage.getString(StorageKeys.SYNC_DEVICE_TOKEN);
    const serverUrl = (
      AppStorage.getString(StorageKeys.SYNC_SERVER_URL) ||
      this.lastKnownServerUrl ||
      this.client.getBaseUrl() ||
      DEFAULT_SYNC_SERVER_URL
    ).trim();
    const profileName =
      AppStorage.getString(StorageKeys.SYNC_PROFILE_NAME) || 'Principale';
    const profileId = AppStorage.getString(StorageKeys.SYNC_PROFILE_ID) || '';
    const lastSyncTime =
      AppStorage.getNumber(StorageKeys.SYNC_LAST_TIME) || null;

    const pendingDeletions = AppStorage.getPendingSyncDeletions();
    const pendingMutations = AppStorage.getPendingSyncMutations();
    let pendingCount = pendingDeletions.length;
    for (const key of Object.keys(pendingMutations)) {
      const val = pendingMutations[key];
      if (Array.isArray(val)) pendingCount += val.length;
      else if (val && typeof val === 'object') pendingCount += 1;
    }

    const isConnected = Boolean(
      deviceToken &&
        deviceToken.trim().length > 0 &&
        serverUrl &&
        serverUrl.length > 0
    );

    return {
      isConnected,
      isPaused: this.isPaused(),
      isSyncing: this.isSyncing,
      serverUrl,
      profileName,
      profileId,
      lastSyncTime,
      lastError: this.lastError,
      lastErrorKind: this.lastErrorKind,
      isErrorDismissed: this.isErrorDismissed,
      isAutoSyncSuppressed: this.isAutoSyncSuppressed,
      pendingCount,
    };
  }

  isConnected(): boolean {
    this.ensureClientConfigured();
    const token = AppStorage.getString(StorageKeys.SYNC_DEVICE_TOKEN);
    const serverUrl =
      AppStorage.getString(StorageKeys.SYNC_SERVER_URL) ||
      this.lastKnownServerUrl ||
      this.client.getBaseUrl();
    return Boolean(
      token &&
        token.trim().length > 0 &&
        serverUrl &&
        serverUrl.trim().length > 0
    );
  }

  getServerUrl(): string {
    this.ensureClientConfigured();
    return (
      AppStorage.getString(StorageKeys.SYNC_SERVER_URL) ||
      this.lastKnownServerUrl ||
      this.client.getBaseUrl() ||
      DEFAULT_SYNC_SERVER_URL
    ).trim();
  }

  getClient(): KuroSyncClient {
    this.ensureClientConfigured();
    return this.client;
  }

  // --------------------------------------------------------------------------
  // Profile-Scoped Sync Cursor Management (Strictly from remote serverTime)
  // --------------------------------------------------------------------------

  getLastSyncTimestamp(profileId?: string): number {
    const targetId =
      profileId || AppStorage.getString(StorageKeys.SYNC_PROFILE_ID) || '';
    return AppStorage.getProfileLastSyncTimestamp(targetId);
  }

  setLastSyncTimestamp(timestamp: number, profileId?: string): void {
    const targetId =
      profileId || AppStorage.getString(StorageKeys.SYNC_PROFILE_ID) || '';
    AppStorage.setProfileLastSyncTimestamp(targetId, timestamp);
  }

  resetLastSyncTimestamp(profileId?: string): void {
    const targetId =
      profileId || AppStorage.getString(StorageKeys.SYNC_PROFILE_ID) || '';
    AppStorage.clearProfileLastSyncTimestamp(targetId);
  }

  // --------------------------------------------------------------------------
  // Connection Flows (`deviceType: 'desktop'`, `platform: 'windows' | 'linux'`)
  // --------------------------------------------------------------------------

  async prepareQrConnection(deepLinkOrRaw: string): Promise<{
    ok: boolean;
    isExpiredQr?: boolean;
    message?: string;
    serverUrl?: string;
    deviceToken?: string;
    deviceId?: string;
    currentProfileId?: string;
    profiles?: ProfileItem[];
  }> {
    const raw = deepLinkOrRaw?.trim();
    if (!raw) {
      return { ok: false, message: 'Codice QR o link mancante' };
    }

    const parsed = parseKuroSyncDeepLink(raw);
    let serverUrl: string | undefined;
    let rawToken: string | undefined;
    let explicitProfileId: string | undefined;

    if (parsed && (parsed.token || parsed.url)) {
      serverUrl =
        parsed.url ||
        AppStorage.getString(StorageKeys.SYNC_SERVER_URL) ||
        this.lastKnownServerUrl ||
        this.client.getBaseUrl() ||
        DEFAULT_SYNC_SERVER_URL;
      rawToken = parsed.token;
      explicitProfileId = parsed.profile;
    } else {
      serverUrl =
        AppStorage.getString(StorageKeys.SYNC_SERVER_URL) ||
        this.lastKnownServerUrl ||
        this.client.getBaseUrl() ||
        DEFAULT_SYNC_SERVER_URL;
      rawToken = raw;
    }

    if (!serverUrl || !serverUrl.trim()) {
      return {
        ok: false,
        message: 'URL del server KuroSync mancante nel QR code',
      };
    }
    if (!rawToken || !rawToken.trim()) {
      return { ok: false, message: 'Token non valido nel QR code' };
    }

    const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
    this.persistServerUrl(cleanUrl);
    const isExplicitQr = rawToken.trim().startsWith('qr_');
    const deviceMeta = getDeviceMetadata();

    try {
      this.isSyncing = true;
      this.lastError = null;
      this.notify();

      let finalToken = rawToken.trim();
      let activeDeviceId: string | undefined;
      let activeProfileId = explicitProfileId;

      try {
        const exchangeRes = await this.client.exchangeToken({
          token: finalToken,
          deviceName: deviceMeta.deviceName,
          deviceType: 'desktop',
          platform: deviceMeta.platform,
        });
        if (exchangeRes.ok && exchangeRes.deviceToken) {
          finalToken = exchangeRes.deviceToken;
          activeDeviceId = exchangeRes.deviceId;
          this.client.setDeviceToken(finalToken);
          if (exchangeRes.profileId) {
            activeProfileId = exchangeRes.profileId;
          }
        }
      } catch (err: unknown) {
        const details = extractSyncErrorDetails(err);
        const msg = details.message.toLowerCase();
        const isExpiredOrConsumed =
          details.status === 410 ||
          msg.includes('410') ||
          msg.includes('scaduto') ||
          msg.includes('expired') ||
          msg.includes('già utilizzato') ||
          msg.includes('already consumed') ||
          (details.status === 404 && isExplicitQr);

        if (isExpiredOrConsumed) {
          this.isSyncing = false;
          this.lastError =
            'Il codice QR è scaduto o è già stato utilizzato. Generane uno nuovo dalla console Web.';
          this.notify();
          return {
            ok: false,
            isExpiredQr: true,
            message: this.lastError,
          };
        }

        if (isExplicitQr) {
          this.isSyncing = false;
          this.lastError = details.message || 'Scambio token QR fallito';
          this.notify();
          return { ok: false, message: this.lastError };
        }
        this.client.setDeviceToken(finalToken);
      }

      let profiles: ProfileItem[] = [];
      try {
        profiles = await this.client.listProfiles();
      } catch {
        // Fallback below
      }

      if (profiles.length === 0) {
        profiles = [
          {
            id: activeProfileId || 'default',
            name: 'Principale',
            avatarColor: '#E50914',
          },
        ];
      }

      this.isSyncing = false;
      this.notify();

      return {
        ok: true,
        serverUrl: cleanUrl,
        deviceToken: finalToken,
        deviceId: activeDeviceId,
        currentProfileId: activeProfileId,
        profiles,
      };
    } catch (err: unknown) {
      this.ensureClientConfigured();
      this.isSyncing = false;
      this.lastError =
        err instanceof Error ? err.message : 'Errore durante la scansione QR';
      this.notify();
      return { ok: false, message: this.lastError };
    }
  }

  private clearAuthOnInitialFailure(errorMessage: string): {
    ok: false;
    message: string;
  } {
    AppStorage.remove(StorageKeys.SYNC_DEVICE_TOKEN);
    AppStorage.remove(StorageKeys.SYNC_DEVICE_ID);
    AppStorage.remove(StorageKeys.SYNC_PROFILE_ID);
    AppStorage.remove(StorageKeys.SYNC_PROFILE_NAME);
    AppStorage.setBoolean(StorageKeys.SYNC_IS_ENABLED, false);
    this.client.setDeviceToken(undefined);
    notifyMalScopeChanged();
    this.isSyncing = false;
    this.lastError = errorMessage;
    this.lastErrorKind = 'auth';
    this.notify();
    return { ok: false, message: errorMessage };
  }

  async completeQrConnection(params: {
    serverUrl: string;
    deviceToken: string;
    deviceId?: string;
    profileId: string;
    profileName?: string;
  }): Promise<{ ok: boolean; message?: string }> {
    const { serverUrl, deviceToken, deviceId, profileId, profileName } = params;
    const cleanUrl = serverUrl?.trim().replace(/\/+$/, '');
    if (!cleanUrl || !deviceToken || !profileId) {
      return { ok: false, message: 'Parametri di connessione non validi' };
    }

    this.persistServerUrl(cleanUrl);
    this.client.setDeviceToken(deviceToken);

    try {
      this.isSyncing = true;
      this.lastError = null;
      this.notify();

      let activeName = profileName || 'Principale';
      try {
        const switchRes = await this.client.switchProfile(profileId);
        if (switchRes.profile?.name) {
          activeName = switchRes.profile.name;
        }
      } catch {
        // Non-blocking
      }

      AppStorage.setString(StorageKeys.SYNC_SERVER_URL, cleanUrl);
      AppStorage.setString(StorageKeys.SYNC_DEVICE_TOKEN, deviceToken);
      if (deviceId) {
        AppStorage.setString(StorageKeys.SYNC_DEVICE_ID, deviceId);
      }
      AppStorage.setString(StorageKeys.SYNC_PROFILE_ID, profileId);
      AppStorage.setString(StorageKeys.SYNC_PROFILE_NAME, activeName);
      AppStorage.setBoolean(StorageKeys.SYNC_IS_ENABLED, true);
      AppStorage.setSyncPaused(false);
      this.isAutoSyncSuppressed = false;
      this.isErrorDismissed = false;
      this.lastErrorKind = null;
      this.resetLastSyncTimestamp(profileId);
      notifyMalScopeChanged();

      const syncRes = await this.performFullSync(0, true, { manual: true });
      if (
        !syncRes.ok &&
        (syncRes.errorKind === 'auth' ||
          isSyncAuthError(syncRes.error, syncRes.status))
      ) {
        return this.clearAuthOnInitialFailure(
          syncRes.error || 'Autenticazione fallita'
        );
      }

      this.isSyncing = false;
      this.notify();
      return { ok: true };
    } catch (err: unknown) {
      this.ensureClientConfigured();
      this.isSyncing = false;
      this.lastError =
        err instanceof Error
          ? err.message
          : 'Finalizzazione connessione fallita';
      this.notify();
      return { ok: false, message: this.lastError };
    }
  }

  async connectFromDeepLink(
    deepLink: string
  ): Promise<{ ok: boolean; isExpiredQr?: boolean; message?: string }> {
    const parsed = parseKuroSyncDeepLink(deepLink);
    if (!parsed || !parsed.token) {
      return {
        ok: false,
        message: 'URL o token non validi nel deep-link di KuroSync',
      };
    }

    const serverUrl =
      parsed.url ||
      AppStorage.getString(StorageKeys.SYNC_SERVER_URL) ||
      this.lastKnownServerUrl ||
      this.client.getBaseUrl() ||
      DEFAULT_SYNC_SERVER_URL;
    if (!serverUrl || !serverUrl.trim()) {
      return {
        ok: false,
        message: 'URL del server KuroSync mancante nel link o QR',
      };
    }

    return this.connectWithToken(serverUrl, parsed.token, parsed.profile);
  }

  async connectWithToken(
    serverUrl: string,
    token: string,
    profileId?: string,
    profileName?: string
  ): Promise<{ ok: boolean; isExpiredQr?: boolean; message?: string }> {
    if (!token || !token.trim()) {
      return { ok: false, message: 'Token non valido o vuoto' };
    }

    const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl) {
      return { ok: false, message: 'URL del server KuroSync non specificato' };
    }
    const previousToken = this.client.getDeviceToken();
    this.persistServerUrl(cleanUrl);
    this.client.setDeviceToken(token.trim());
    const deviceMeta = getDeviceMetadata();

    try {
      this.isSyncing = true;
      this.lastError = null;
      this.notify();

      let finalToken = token.trim();
      let activeDeviceId: string | undefined;
      let activeProfileId = profileId;
      let activeProfileName = profileName;
      const isExplicitQr = finalToken.startsWith('qr_');

      try {
        const exchangeRes = await this.client.exchangeToken({
          token: finalToken,
          deviceName: deviceMeta.deviceName,
          deviceType: 'desktop',
          platform: deviceMeta.platform,
        });
        if (exchangeRes.ok && exchangeRes.deviceToken) {
          finalToken = exchangeRes.deviceToken;
          activeDeviceId = exchangeRes.deviceId;
          this.client.setDeviceToken(finalToken);
          if (exchangeRes.profileId) {
            activeProfileId = exchangeRes.profileId;
          }
        }
      } catch (err: unknown) {
        const details = extractSyncErrorDetails(err);
        const msg = details.message.toLowerCase();
        const isExpiredOrConsumed =
          details.status === 410 ||
          msg.includes('410') ||
          msg.includes('scaduto') ||
          msg.includes('expired') ||
          msg.includes('già utilizzato') ||
          msg.includes('already consumed') ||
          (details.status === 404 && isExplicitQr);

        if (isExpiredOrConsumed) {
          this.client.setDeviceToken(previousToken);
          this.ensureClientConfigured();
          this.isSyncing = false;
          this.lastError =
            'Il codice QR è scaduto o è già stato utilizzato. Generane uno nuovo dalla console Web.';
          this.notify();
          return {
            ok: false,
            isExpiredQr: true,
            message: this.lastError,
          };
        }

        if (isExplicitQr) {
          this.client.setDeviceToken(previousToken);
          this.ensureClientConfigured();
          this.isSyncing = false;
          this.lastError = details.message || 'Scambio token QR fallito';
          this.notify();
          return { ok: false, message: this.lastError };
        }
      }

      let profiles: ProfileItem[] = [];
      try {
        profiles = await this.client.listProfiles();
      } catch {
        // Non-blocking
      }

      if (profiles.length > 0) {
        if (activeProfileId) {
          const match = profiles.find((p) => p.id === activeProfileId);
          if (match) activeProfileName = match.name;
        } else {
          activeProfileId = profiles[0].id;
          activeProfileName = profiles[0].name;
        }
      }

      AppStorage.setString(StorageKeys.SYNC_SERVER_URL, cleanUrl);
      AppStorage.setString(StorageKeys.SYNC_DEVICE_TOKEN, finalToken);
      if (activeDeviceId) {
        AppStorage.setString(StorageKeys.SYNC_DEVICE_ID, activeDeviceId);
      }
      if (activeProfileId) {
        AppStorage.setString(StorageKeys.SYNC_PROFILE_ID, activeProfileId);
      }
      if (activeProfileName) {
        AppStorage.setString(StorageKeys.SYNC_PROFILE_NAME, activeProfileName);
      }
      AppStorage.setBoolean(StorageKeys.SYNC_IS_ENABLED, true);
      AppStorage.setSyncPaused(false);
      this.isAutoSyncSuppressed = false;
      this.isErrorDismissed = false;
      this.lastErrorKind = null;
      this.resetLastSyncTimestamp(activeProfileId);
      notifyMalScopeChanged();

      const syncRes = await this.performFullSync(0, true, { manual: true });
      if (
        !syncRes.ok &&
        (syncRes.errorKind === 'auth' ||
          isSyncAuthError(syncRes.error, syncRes.status))
      ) {
        return this.clearAuthOnInitialFailure(
          syncRes.error || 'Autenticazione fallita'
        );
      }

      this.isSyncing = false;
      this.notify();
      return { ok: true };
    } catch (err: unknown) {
      this.isSyncing = false;
      this.lastError =
        err instanceof Error ? err.message : 'Connessione al server fallita';
      this.notify();
      return { ok: false, message: this.lastError };
    }
  }

  async listProfilesWithPassword(
    serverUrl: string,
    password: string
  ): Promise<ProfileItem[]> {
    const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl) {
      throw new Error("L'URL del server KuroSync è richiesto");
    }
    if (!password || !password.trim()) {
      throw new Error('La master password è richiesta');
    }
    this.persistServerUrl(cleanUrl);
    return this.client.listProfilesWithPassword(password.trim());
  }

  async loginDeviceWithProfile(params: {
    serverUrl: string;
    password: string;
    profileId: string;
    profileName?: string;
  }): Promise<{ ok: boolean; message?: string }> {
    const { serverUrl, password, profileId, profileName } = params;
    const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl) {
      return { ok: false, message: "L'URL del server KuroSync è richiesto" };
    }
    if (!password || !password.trim()) {
      return { ok: false, message: 'La master password è richiesta' };
    }
    if (!profileId) {
      return { ok: false, message: 'Il profilo è richiesto' };
    }

    this.persistServerUrl(cleanUrl);
    this.client.setDeviceToken(undefined);
    const deviceMeta = getDeviceMetadata();

    try {
      this.isSyncing = true;
      this.lastError = null;
      this.notify();

      const loginRes = await this.client.loginDevice({
        password: password.trim(),
        profileId,
        deviceName: deviceMeta.deviceName,
        deviceType: 'desktop',
        platform: deviceMeta.platform,
      });

      const token = loginRes.deviceToken;
      if (!token) {
        throw new Error('Nessun token restituito dal server');
      }

      const activeProfileId = loginRes.profile?.id || profileId;
      const activeProfileName =
        loginRes.profile?.name || profileName || 'Principale';

      AppStorage.setString(StorageKeys.SYNC_SERVER_URL, cleanUrl);
      AppStorage.setString(StorageKeys.SYNC_DEVICE_TOKEN, token);
      if (loginRes.deviceId) {
        AppStorage.setString(StorageKeys.SYNC_DEVICE_ID, loginRes.deviceId);
      }
      AppStorage.setString(StorageKeys.SYNC_PROFILE_ID, activeProfileId);
      AppStorage.setString(StorageKeys.SYNC_PROFILE_NAME, activeProfileName);
      AppStorage.setBoolean(StorageKeys.SYNC_IS_ENABLED, true);
      AppStorage.setSyncPaused(false);
      this.isAutoSyncSuppressed = false;
      this.isErrorDismissed = false;
      this.lastErrorKind = null;
      this.resetLastSyncTimestamp(activeProfileId);
      notifyMalScopeChanged();

      this.client.setDeviceToken(token);

      const syncRes = await this.performFullSync(0, true, { manual: true });
      if (
        !syncRes.ok &&
        (syncRes.errorKind === 'auth' ||
          isSyncAuthError(syncRes.error, syncRes.status))
      ) {
        return this.clearAuthOnInitialFailure(
          syncRes.error || 'Autenticazione fallita'
        );
      }

      this.isSyncing = false;
      this.notify();
      return { ok: true };
    } catch (err: unknown) {
      this.isSyncing = false;
      this.lastError =
        err instanceof Error ? err.message : 'Autenticazione fallita';
      this.notify();
      return { ok: false, message: this.lastError };
    }
  }

  async connectWithPassword(
    serverUrl: string,
    password: string,
    profileId?: string
  ): Promise<{ ok: boolean; profile?: ProfileItem; message?: string }> {
    if (!password || !password.trim()) {
      return { ok: false, message: 'La master password è richiesta' };
    }

    const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl) {
      return { ok: false, message: "L'URL del server KuroSync è richiesto" };
    }

    let targetProfileId = profileId;
    let targetProfileName = 'Principale';
    if (!targetProfileId) {
      try {
        const profiles = await this.listProfilesWithPassword(
          cleanUrl,
          password.trim()
        );
        if (profiles.length > 0) {
          targetProfileId = profiles[0].id;
          targetProfileName = profiles[0].name;
        }
      } catch {
        // Fallback below
      }
    }

    if (targetProfileId) {
      const res = await this.loginDeviceWithProfile({
        serverUrl: cleanUrl,
        password,
        profileId: targetProfileId,
        profileName: targetProfileName,
      });
      return res.ok
        ? {
            ok: true,
            profile: {
              id: targetProfileId,
              name: targetProfileName,
              avatarColor: '#E50914',
            },
          }
        : res;
    }

    this.persistServerUrl(cleanUrl);
    this.client.setDeviceToken(undefined);

    try {
      this.isSyncing = true;
      this.lastError = null;
      this.notify();

      const loginRes = await this.client.loginWithPassword(password.trim());
      AppStorage.setString(StorageKeys.SYNC_SERVER_URL, cleanUrl);
      AppStorage.setString(StorageKeys.SYNC_DEVICE_TOKEN, loginRes.token);
      if (loginRes.deviceId) {
        AppStorage.setString(StorageKeys.SYNC_DEVICE_ID, loginRes.deviceId);
      }
      AppStorage.setString(StorageKeys.SYNC_PROFILE_ID, loginRes.profileId);
      AppStorage.setString(
        StorageKeys.SYNC_PROFILE_NAME,
        loginRes.profile.name
      );
      AppStorage.setBoolean(StorageKeys.SYNC_IS_ENABLED, true);
      AppStorage.setSyncPaused(false);
      this.resetLastSyncTimestamp(loginRes.profileId);
      notifyMalScopeChanged();

      const syncRes = await this.performFullSync(0, true, { manual: true });
      if (
        !syncRes.ok &&
        (syncRes.errorKind === 'auth' ||
          isSyncAuthError(syncRes.error, syncRes.status))
      ) {
        return this.clearAuthOnInitialFailure(
          syncRes.error || 'Autenticazione fallita'
        );
      }

      this.isSyncing = false;
      this.notify();
      return {
        ok: true,
        profile: {
          id: loginRes.profileId,
          name: loginRes.profile.name,
          avatarColor: '#E50914',
        },
      };
    } catch (err: unknown) {
      this.isSyncing = false;
      this.lastError =
        err instanceof Error ? err.message : 'Autenticazione fallita';
      this.notify();
      return { ok: false, message: this.lastError };
    }
  }

  async disconnect(): Promise<void> {
    try {
      this.ensureClientConfigured();
      if (this.client.getDeviceToken()) {
        await this.client.logout();
      }
    } catch {
      // Clear local session cleanly even if offline or token already revoked
    } finally {
      const disconnectingProfileId = AppStorage.getString(
        StorageKeys.SYNC_PROFILE_ID
      )?.trim();
      if (disconnectingProfileId) {
        clearSyncedMalProfileData(disconnectingProfileId);
      }
      this.cancelAutoSync();
      this.stopPeriodicSync();
      this.pendingPlaybackPayload = null;
      this.activeSyncPromise = null;
      AppStorage.remove(StorageKeys.SYNC_DEVICE_TOKEN);
      AppStorage.remove(StorageKeys.SYNC_DEVICE_ID);
      AppStorage.remove(StorageKeys.SYNC_PROFILE_ID);
      AppStorage.remove(StorageKeys.SYNC_PROFILE_NAME);
      this.resetLastSyncTimestamp(disconnectingProfileId || undefined);
      AppStorage.clearKnownTombstones();
      AppStorage.remove(StorageKeys.SYNC_LAST_TIME);
      AppStorage.remove(StorageKeys.SYNC_IS_ENABLED);
      AppStorage.remove(StorageKeys.SYNC_IS_PAUSED);
      AppStorage.remove('sync.master_password');
      AppStorage.clearPendingSyncMutations();
      AppStorage.clearPendingSyncDeletions();

      this.client.setDeviceToken(undefined);
      this.lastError = null;
      this.lastErrorKind = null;
      this.isErrorDismissed = false;
      this.isAutoSyncSuppressed = false;
      this.isSyncing = false;
      notifyMalScopeChanged();
      this.notify();
    }
  }

  // --------------------------------------------------------------------------
  // Profile Management
  // --------------------------------------------------------------------------

  async listProfiles(): Promise<ProfileItem[]> {
    if (!this.isConnected()) return [];
    this.ensureClientConfigured();
    return this.client.listProfiles();
  }

  async listProfilesWithRetries(
    maxRetries = 2,
    onRetry?: (attempt: number, maxRetries: number, error: string) => void
  ): Promise<{
    ok: boolean;
    profiles: ProfileItem[];
    error?: string;
    wasLoggedOut?: boolean;
    isProxyBlocked?: boolean;
    errorKind?: SyncErrorKind;
  }> {
    if (!this.isConnected()) {
      return { ok: false, profiles: [], error: 'KuroSync non collegato' };
    }

    this.ensureClientConfigured();
    let lastError = '';
    let lastStatus: number | undefined;
    let lastErrorKind: SyncErrorKind = 'network';

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (attempt > 0) {
        onRetry?.(attempt, maxRetries, lastError);
        this.lastError = `Tentativo ${attempt}/${maxRetries}: ${lastError}`;
        this.lastErrorKind = lastErrorKind;
        this.isErrorDismissed = false;
        this.notify();
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }

      try {
        const profiles = await this.client.listProfiles();
        const hadErrorState =
          this.lastError !== null ||
          this.lastErrorKind !== null ||
          this.isErrorDismissed ||
          this.isAutoSyncSuppressed;
        this.lastError = null;
        this.lastErrorKind = null;
        this.isErrorDismissed = false;
        this.isAutoSyncSuppressed = false;
        if (hadErrorState) {
          this.notify();
        }
        return { ok: true, profiles };
      } catch (err: unknown) {
        const details = extractSyncErrorDetails(err);
        lastError = details.message || 'Impossibile recuperare i profili';
        lastStatus = details.status;
        lastErrorKind = classifySyncError(err, lastStatus);
        if (lastErrorKind === 'auth' || lastErrorKind === 'proxy_blocked') {
          break;
        }
      }
    }

    if (lastErrorKind === 'proxy_blocked') {
      this.isAutoSyncSuppressed = true;
      this.cancelAutoSync();
      this.stopPeriodicSync();
      this.lastError = lastError;
      this.lastErrorKind = 'proxy_blocked';
      this.isErrorDismissed = false;
      this.notify();
      return {
        ok: false,
        profiles: [],
        error: lastError,
        wasLoggedOut: false,
        isProxyBlocked: true,
        errorKind: 'proxy_blocked',
      };
    }

    if (lastErrorKind === 'auth') {
      await this.disconnect();
      return {
        ok: false,
        profiles: [],
        error: lastError || 'Sessione o token KuroSync non autorizzati',
        wasLoggedOut: true,
        isProxyBlocked: false,
        errorKind: 'auth',
      };
    }

    this.lastError =
      lastError || 'Connessione a KuroSync fallita dopo diversi tentativi';
    this.lastErrorKind = 'network';
    this.isErrorDismissed = false;
    this.notify();

    return {
      ok: false,
      profiles: [],
      error: this.lastError,
      wasLoggedOut: false,
      isProxyBlocked: false,
      errorKind: 'network',
    };
  }

  /**
   * Atomically switches profile without logging out:
   * pulls delta (`since = 0`) BEFORE mutating local storage so network failures never corrupt data.
   */
  async switchProfile(
    profileId: string,
    profileName?: string
  ): Promise<boolean> {
    if (!this.isConnected() || !profileId) return false;
    this.ensureClientConfigured();

    if (this.activeSyncPromise) {
      await Promise.race([
        this.activeSyncPromise.catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 600)),
      ]);
    }

    try {
      this.isSyncing = true;
      this.lastError = null;
      this.lastErrorKind = null;
      this.isErrorDismissed = false;
      this.lastSwitchStatus = undefined;
      this.lastSwitchErrorKind = null;
      this.notify();

      this.cancelAutoSync();

      if (this.pendingPlaybackPayload) {
        this.commitPlaybackPayload();
      }

      const prevPendingDeletions = AppStorage.getPendingSyncDeletions();
      const prevPendingMutations = AppStorage.getPendingSyncMutations();
      if (
        prevPendingDeletions.length > 0 ||
        Object.keys(prevPendingMutations).length > 0
      ) {
        try {
          const prevSupportsMalAuth = AppStorage.getSyncServerSupportsMalAuth();
          const preSwitchPayload = sanitizePushPayload(
            {
              ...prevPendingMutations,
              deletions: prevPendingDeletions,
            },
            prevSupportsMalAuth
          );
          if (
            Array.isArray(prevPendingMutations.searchHistory) ||
            prevPendingDeletions.some((d) => d.type === 'search_history')
          ) {
            preSwitchPayload.searchHistory = AppStorage.getSearchHistory();
          }
          if (hasPayloadContent(preSwitchPayload)) {
            await this.client.pushDelta(preSwitchPayload);
            AppStorage.removePendingSyncDeletions(
              preSwitchPayload.deletions || []
            );
            AppStorage.removePendingSyncMutations(preSwitchPayload);
          }
        } catch {
          // Best-effort pre-switch flush
        }
      }

      const switchRes = await this.client.switchProfile(profileId);
      const activeName = profileName || switchRes.profile?.name || 'Profilo';

      // Safe pull BEFORE modifying local state
      const pullRes = await this.client.pullDelta(0);
      const serverSupportsMalAuth = Boolean(
        pullRes?.deltas && 'malAuth' in pullRes.deltas
      );
      AppStorage.setSyncServerSupportsMalAuth(serverSupportsMalAuth);

      const existingTargetMalAuth = serverSupportsMalAuth
        ? getMalAuthSyncRecordForScope(profileId)
        : undefined;

      AppStorage.clearPendingSyncMutations();
      AppStorage.clearPendingSyncDeletions();
      AppStorage.clearKnownTombstones();
      if (Array.isArray(pullRes.tombstones) && pullRes.tombstones.length > 0) {
        AppStorage.recordKnownTombstones(pullRes.tombstones);
      }

      AppStorage.setString(StorageKeys.SYNC_PROFILE_ID, profileId);
      AppStorage.setString(StorageKeys.SYNC_PROFILE_NAME, activeName);

      const emptyLocalState: LocalStorageState = {
        favorites: [],
        continueWatching: [],
        watchHistory: [],
        watchProgress: [],
        sharedSettings: {},
        searchHistory: [],
        ...(serverSupportsMalAuth ? { malAuth: existingTargetMalAuth } : {}),
      };
      const { state: mergedState } = mergeLocalAndRemote(
        emptyLocalState,
        pullRes
      );

      AppStorage.setObject(StorageKeys.FAVORITES, mergedState.favorites);
      AppStorage.setObject(
        StorageKeys.CONTINUE_WATCHING,
        mergedState.continueWatching
      );
      AppStorage.setObject(
        StorageKeys.WATCH_HISTORY,
        mergedState.watchHistory.slice(0, 100)
      );

      const oldProgress = AppStorage.getAllWatchProgress();
      for (const op of oldProgress) {
        AppStorage.remove(
          `${StorageKeys.WATCH_PROGRESS_PREFIX}${op.animeId}.${op.episodeNumber}`
        );
      }
      for (const p of mergedState.watchProgress) {
        AppStorage.setObject(
          `${StorageKeys.WATCH_PROGRESS_PREFIX}${p.animeId}.${p.episodeNumber}`,
          p
        );
      }

      AppStorage.setObject(
        StorageKeys.SEARCH_HISTORY,
        mergedState.searchHistory.slice(0, 50)
      );

      let appliedRemoteMalSettings = false;
      let appliedRemoteThemeSettings = false;
      let appliedRemoteNotificationSettings = false;
      let appliedRemoteConfirmDownload = false;
      let hadLegacyThemeKeys = false;
      if (
        mergedState.sharedSettings &&
        Object.keys(mergedState.sharedSettings).length > 0
      ) {
        const {
          malSettings: mergedMalSettings,
          themeSettings: mergedThemeSettings,
          notificationSettings: mergedNotificationSettings,
          confirmSingleEpisodeDownload: mergedConfirmDownload,
          'player.brightness': _omitBrightness,
          navBarMode: _omitNavBarMode,
          customDirectoryUri: _omitCustomDir,
          wifiOnly: _omitWifiOnly,
          NOTIFICATION_STATE: _omitNotifState,
          ...appSharedSettings
        } = mergedState.sharedSettings;
        hadLegacyThemeKeys = Boolean(
          'themeFamily' in appSharedSettings ||
            'themeMode' in appSharedSettings ||
            'themePresetId' in appSharedSettings
        );
        if (Object.keys(appSharedSettings).length > 0) {
          AppStorage.saveSettings(appSharedSettings, true);
        }
        if (
          mergedThemeSettings &&
          typeof mergedThemeSettings === 'object' &&
          !Array.isArray(mergedThemeSettings)
        ) {
          AppStorage.applyThemeSettings(mergedThemeSettings, true);
          appliedRemoteThemeSettings = true;
        }
        if (
          mergedNotificationSettings &&
          typeof mergedNotificationSettings === 'object' &&
          !Array.isArray(mergedNotificationSettings)
        ) {
          AppStorage.saveNotificationSettings(
            mergedNotificationSettings as Record<string, unknown>,
            true
          );
          appliedRemoteNotificationSettings = true;
        }
        if (mergedConfirmDownload !== undefined) {
          DownloadService.applyRemoteSettings({
            confirmSingleEpisodeDownload: mergedConfirmDownload,
          });
          appliedRemoteConfirmDownload = true;
        }
        if (
          mergedMalSettings &&
          typeof mergedMalSettings === 'object' &&
          !Array.isArray(mergedMalSettings)
        ) {
          saveMalSettingsForScope(
            mergedMalSettings as Record<string, unknown>,
            profileId,
            true
          );
          appliedRemoteMalSettings = true;
        }
      }
      if (!appliedRemoteThemeSettings) {
        if (hadLegacyThemeKeys) {
          AppStorage.saveCustomThemes([], true);
          AppStorage.resetCustomThemePalette('dark', true);
          AppStorage.resetCustomThemePalette('light', true);
        } else {
          AppStorage.applyThemeSettings(DEFAULT_THEME_SETTINGS, true);
        }
      }
      if (!appliedRemoteNotificationSettings) {
        AppStorage.clearNotificationSettings();
      }
      if (!appliedRemoteConfirmDownload) {
        DownloadService.applyRemoteSettings({
          confirmSingleEpisodeDownload: DEFAULT_CONFIRM_SINGLE_EPISODE_DOWNLOAD,
        });
      }
      if (!appliedRemoteMalSettings) {
        notifyMalSettingsSynced(getMalSettingsForScope(profileId));
      }
      if (serverSupportsMalAuth) {
        applyRemoteMalAuthRecordForScope(
          profileId,
          mergedState.malAuth ?? null,
          { notify: false }
        );
      }

      this.setLastSyncTimestamp(pullRes.serverTime, profileId);
      AppStorage.setNumber(StorageKeys.SYNC_LAST_TIME, Date.now());
      AppStorage.notifyStorageChanged();
      notifyMalScopeChanged();

      this.isSyncing = false;
      this.lastError = null;
      this.lastErrorKind = null;
      this.isErrorDismissed = false;
      this.isAutoSyncSuppressed = false;
      this.notify();
      return true;
    } catch (err: unknown) {
      const details = extractSyncErrorDetails(err);
      this.isSyncing = false;
      this.lastSwitchStatus = details.status;
      this.lastSwitchErrorKind = classifySyncError(err, this.lastSwitchStatus);
      this.lastError = details.message || 'Cambio profilo fallito';
      this.lastErrorKind = this.lastSwitchErrorKind;
      this.isErrorDismissed = false;
      if (this.lastSwitchErrorKind === 'proxy_blocked') {
        this.isAutoSyncSuppressed = true;
        this.cancelAutoSync();
        this.stopPeriodicSync();
      }
      this.notify();
      return false;
    }
  }

  async switchProfileWithRetries(
    profileId: string,
    profileName?: string,
    maxRetries = 2,
    onRetry?: (attempt: number, maxRetries: number, error: string) => void
  ): Promise<{
    ok: boolean;
    error?: string;
    wasLoggedOut?: boolean;
    isProxyBlocked?: boolean;
    errorKind?: SyncErrorKind;
  }> {
    if (!this.isConnected() || !profileId) {
      return { ok: false, error: 'KuroSync non collegato o profilo non valido' };
    }

    let lastError = '';
    let lastStatus: number | undefined;
    let lastErrorKind: SyncErrorKind = 'network';

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (attempt > 0) {
        onRetry?.(attempt, maxRetries, lastError);
        this.lastError = `Tentativo ${attempt}/${maxRetries}: ${lastError}`;
        this.lastErrorKind = lastErrorKind;
        this.isErrorDismissed = false;
        this.notify();
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      const success = await this.switchProfile(profileId, profileName);
      if (success) {
        return { ok: true };
      }
      lastError = this.getStatus().lastError || 'Passaggio al profilo fallito';
      lastStatus = this.lastSwitchStatus;
      lastErrorKind =
        this.lastSwitchErrorKind || classifySyncError(lastError, lastStatus);
      if (lastErrorKind === 'auth' || lastErrorKind === 'proxy_blocked') {
        break;
      }
    }

    if (lastErrorKind === 'proxy_blocked') {
      return {
        ok: false,
        error: lastError,
        wasLoggedOut: false,
        isProxyBlocked: true,
        errorKind: 'proxy_blocked',
      };
    }

    if (lastErrorKind === 'auth') {
      await this.disconnect();
      return {
        ok: false,
        error: lastError || 'Sessione o token KuroSync non autorizzati',
        wasLoggedOut: true,
        isProxyBlocked: false,
        errorKind: 'auth',
      };
    }

    return {
      ok: false,
      error: lastError || 'Passaggio al profilo fallito dopo diversi tentativi',
      wasLoggedOut: false,
      isProxyBlocked: false,
      errorKind: 'network',
    };
  }

  private async handleAuthenticatedMutationError(
    err: unknown,
    fallbackMessage: string,
    allowLogout = true
  ): Promise<{
    error: string;
    status?: number;
    errorKind: SyncErrorKind;
    isProxyBlocked: boolean;
    wasLoggedOut: boolean;
  }> {
    const details = extractSyncErrorDetails(err);
    const error = details.message || fallbackMessage;
    const errorKind = classifySyncError(err, details.status);
    if (errorKind === 'proxy_blocked') {
      this.isAutoSyncSuppressed = true;
      this.cancelAutoSync();
      this.stopPeriodicSync();
      this.lastError = error;
      this.lastErrorKind = 'proxy_blocked';
      this.isErrorDismissed = false;
      this.notify();
      return {
        error,
        status: details.status,
        errorKind,
        isProxyBlocked: true,
        wasLoggedOut: false,
      };
    }
    if (allowLogout && errorKind === 'auth') {
      await this.disconnect();
      return {
        error,
        status: details.status,
        errorKind,
        isProxyBlocked: false,
        wasLoggedOut: true,
      };
    }
    return {
      error,
      status: details.status,
      errorKind,
      isProxyBlocked: false,
      wasLoggedOut: false,
    };
  }

  async createProfile(
    req: CreateProfileRequest,
    options?: { serverUrl?: string; deviceToken?: string }
  ): Promise<{
    ok: boolean;
    profile?: ProfileItem;
    error?: string;
    status?: number;
    wasLoggedOut?: boolean;
    isProxyBlocked?: boolean;
    errorKind?: SyncErrorKind;
  }> {
    const trimmedName = (req.name || '').trim();
    if (!trimmedName) {
      return { ok: false, error: 'Inserisci un nome per il profilo' };
    }

    const explicitToken = options?.deviceToken?.trim();
    if (explicitToken) {
      if (options?.serverUrl?.trim()) {
        this.client.setBaseUrl(options.serverUrl.trim().replace(/\/+$/, ''));
      }
      this.client.setDeviceToken(explicitToken);
    } else {
      if (!this.isConnected()) {
        return { ok: false, error: 'KuroSync non collegato' };
      }
      this.ensureClientConfigured();
    }

    try {
      const res = await this.client.createProfile({
        name: trimmedName,
        ...(req.avatarColor ? { avatarColor: req.avatarColor } : {}),
      });
      this.lastError = null;
      this.lastErrorKind = null;
      this.isErrorDismissed = false;
      this.notify();
      return { ok: true, profile: res.profile };
    } catch (err: unknown) {
      const handled = await this.handleAuthenticatedMutationError(
        err,
        'Impossibile creare il profilo',
        !explicitToken
      );
      this.lastError = handled.error;
      this.lastErrorKind = handled.errorKind;
      this.isErrorDismissed = false;
      this.notify();
      return { ok: false, ...handled };
    }
  }

  async updateProfile(
    id: string,
    req: UpdateProfileRequest
  ): Promise<{
    ok: boolean;
    profile?: ProfileItem;
    error?: string;
    status?: number;
    wasLoggedOut?: boolean;
  }> {
    if (!this.isConnected() || !id) {
      return { ok: false, error: 'KuroSync non collegato o profilo non valido' };
    }
    this.ensureClientConfigured();

    try {
      const res = await this.client.updateProfile(id, req);
      if (
        res.profile &&
        AppStorage.getString(StorageKeys.SYNC_PROFILE_ID) === res.profile.id
      ) {
        AppStorage.setString(StorageKeys.SYNC_PROFILE_NAME, res.profile.name);
        this.notify();
      }
      return { ok: true, profile: res.profile };
    } catch (err: unknown) {
      const handled = await this.handleAuthenticatedMutationError(
        err,
        'Impossibile aggiornare il profilo'
      );
      return { ok: false, ...handled };
    }
  }

  async deleteProfile(id: string): Promise<{
    ok: boolean;
    deletedId?: string;
    error?: string;
    status?: number;
    wasLoggedOut?: boolean;
  }> {
    if (!this.isConnected() || !id) {
      return { ok: false, error: 'KuroSync non collegato o profilo non valido' };
    }
    this.ensureClientConfigured();

    try {
      const res = await this.client.deleteProfile(id);
      return { ok: true, deletedId: res.deletedId };
    } catch (err: unknown) {
      const handled = await this.handleAuthenticatedMutationError(
        err,
        'Impossibile eliminare il profilo'
      );
      return { ok: false, ...handled };
    }
  }

  // --------------------------------------------------------------------------
  // Connected Devices & Web Sessions Management
  // --------------------------------------------------------------------------

  getCurrentDeviceId(): string {
    return (AppStorage.getString(StorageKeys.SYNC_DEVICE_ID) || '').trim();
  }

  async listDevices(options?: {
    profileId?: string;
    deviceType?: DeviceType;
  }): Promise<{
    ok: boolean;
    devices: DeviceItem[];
    currentDeviceId?: string;
    error?: string;
    status?: number;
    wasLoggedOut?: boolean;
  }> {
    if (!this.isConnected()) {
      return { ok: false, devices: [], error: 'KuroSync non collegato' };
    }
    this.ensureClientConfigured();

    try {
      const res = await this.client.listDevices(options);
      const devices = Array.isArray(res.devices) ? res.devices : [];
      const resolvedCurrentId =
        res.currentDeviceId ||
        devices.find((d) => d.is_current)?.id ||
        this.getCurrentDeviceId();
      if (resolvedCurrentId) {
        AppStorage.setString(StorageKeys.SYNC_DEVICE_ID, resolvedCurrentId);
      }
      return {
        ok: true,
        devices,
        currentDeviceId: resolvedCurrentId || undefined,
      };
    } catch (err: unknown) {
      const handled = await this.handleAuthenticatedMutationError(
        err,
        'Impossibile recuperare i dispositivi'
      );
      return { ok: false, devices: [], ...handled };
    }
  }

  async updateDevice(
    id: string,
    req: UpdateDeviceRequest
  ): Promise<{
    ok: boolean;
    device?: DeviceItem;
    error?: string;
    status?: number;
    wasLoggedOut?: boolean;
  }> {
    if (!this.isConnected() || !id) {
      return {
        ok: false,
        error: 'KuroSync non collegato o dispositivo non valido',
      };
    }
    this.ensureClientConfigured();

    try {
      const res = await this.client.updateDevice(id, req);
      return { ok: true, device: res.device };
    } catch (err: unknown) {
      const handled = await this.handleAuthenticatedMutationError(
        err,
        'Impossibile aggiornare il dispositivo'
      );
      return { ok: false, ...handled };
    }
  }

  async revokeDevice(id: string): Promise<{
    ok: boolean;
    revokedId?: string;
    revokedAt?: number;
    deletedId?: string;
    purged?: boolean;
    error?: string;
    status?: number;
    wasLoggedOut?: boolean;
  }> {
    if (!this.isConnected() || !id) {
      return {
        ok: false,
        error: 'KuroSync non collegato o dispositivo non valido',
      };
    }
    this.ensureClientConfigured();

    try {
      const res = await this.client.revokeDevice(id);
      return {
        ok: true,
        revokedId: res.revokedId,
        revokedAt: res.revokedAt,
        deletedId: res.deletedId,
        purged: res.purged,
      };
    } catch (err: unknown) {
      const handled = await this.handleAuthenticatedMutationError(
        err,
        'Impossibile disconnettere il dispositivo'
      );
      return { ok: false, ...handled };
    }
  }

  async deleteDevicePermanently(id: string): Promise<{
    ok: boolean;
    deletedId?: string;
    purged?: boolean;
    error?: string;
    status?: number;
    wasLoggedOut?: boolean;
  }> {
    if (!this.isConnected() || !id) {
      return {
        ok: false,
        error: 'KuroSync non collegato o dispositivo non valido',
      };
    }
    this.ensureClientConfigured();

    try {
      const res = await this.client.deleteDevicePermanently(id);
      return { ok: true, deletedId: res.deletedId, purged: res.purged };
    } catch (err: unknown) {
      const handled = await this.handleAuthenticatedMutationError(
        err,
        'Impossibile eliminare definitivamente il dispositivo'
      );
      return { ok: false, ...handled };
    }
  }

  async purgeRevokedDevices(options?: {
    profileId?: string;
    deviceType?: DeviceType;
  }): Promise<{
    ok: boolean;
    purgedCount: number;
    error?: string;
    status?: number;
    wasLoggedOut?: boolean;
  }> {
    if (!this.isConnected()) {
      return { ok: false, purgedCount: 0, error: 'KuroSync non collegato' };
    }
    this.ensureClientConfigured();

    try {
      const res = await this.client.purgeRevokedDevices(options);
      return {
        ok: true,
        purgedCount: typeof res.purgedCount === 'number' ? res.purgedCount : 0,
      };
    } catch (err: unknown) {
      const handled = await this.handleAuthenticatedMutationError(
        err,
        'Impossibile rimuovere i dispositivi disconnessi'
      );
      return { ok: false, purgedCount: 0, ...handled };
    }
  }

  async revokeWebSessions(req?: RevokeWebSessionsRequest): Promise<{
    ok: boolean;
    revokedCount: number;
    revokedAt?: number;
    error?: string;
    status?: number;
    wasLoggedOut?: boolean;
  }> {
    if (!this.isConnected()) {
      return { ok: false, revokedCount: 0, error: 'KuroSync non collegato' };
    }
    this.ensureClientConfigured();

    try {
      const res = await this.client.revokeWebSessions(req);
      return {
        ok: true,
        revokedCount: typeof res.revokedCount === 'number' ? res.revokedCount : 0,
        revokedAt: res.revokedAt,
      };
    } catch (err: unknown) {
      const handled = await this.handleAuthenticatedMutationError(
        err,
        'Impossibile disconnettere le sessioni web'
      );
      return { ok: false, revokedCount: 0, ...handled };
    }
  }

  // --------------------------------------------------------------------------
  // TV Simple-Login Pairing Approval
  // --------------------------------------------------------------------------

  async approveTvPairing(
    code: string,
    profileId?: string,
    deviceLabel?: string
  ): Promise<{ ok: boolean; deviceId?: string; message?: string }> {
    if (!this.isConnected()) {
      return {
        ok: false,
        message: 'Collega prima KuroSync su questo dispositivo',
      };
    }

    this.ensureClientConfigured();

    let cleanCode = (code || '').trim().toUpperCase();
    if (
      code &&
      (code.startsWith('http://') || code.startsWith('https://'))
    ) {
      try {
        const parsed = new URL(code);
        if (parsed.origin && !this.client.getBaseUrl()) {
          this.persistServerUrl(parsed.origin);
        }
      } catch {
        // Ignore URL parsing issues
      }
    }
    if (cleanCode.includes('CODE=')) {
      const match = cleanCode.match(/CODE=([A-Z0-9]+)/i);
      if (match?.[1]) cleanCode = match[1].toUpperCase();
    }

    if (!cleanCode || cleanCode.length < 4) {
      return { ok: false, message: 'Codice di accoppiamento TV non valido' };
    }

    const currentProfileId =
      profileId ||
      AppStorage.getString(StorageKeys.SYNC_PROFILE_ID) ||
      'prof-1';

    try {
      this.isSyncing = true;
      this.notify();

      const res = await this.client.approveTvPairing({
        code: cleanCode,
        profileId: currentProfileId,
        deviceLabel: deviceLabel || 'Android TV',
      });

      this.isSyncing = false;
      this.notify();
      return { ok: true, deviceId: res.deviceId };
    } catch (err: unknown) {
      this.isSyncing = false;
      const message =
        err instanceof Error ? err.message : 'Autorizzazione TV fallita';
      this.lastError = message;
      this.notify();
      return { ok: false, message };
    }
  }

  // --------------------------------------------------------------------------
  // Synchronization Core (Pull -> Record/Prune Tombstones -> Merge -> Push)
  // --------------------------------------------------------------------------

  async performFullSync(
    forcedSince?: number,
    allowNestedSync = false,
    options?: { manual?: boolean }
  ): Promise<{
    ok: boolean;
    upserts: number;
    deletions: number;
    error?: string;
    status?: number;
    errorKind?: SyncErrorKind;
    isProxyBlocked?: boolean;
    isAuthError?: boolean;
    skipped?: boolean;
  }> {
    if (!this.isConnected()) {
      return {
        ok: false,
        upserts: 0,
        deletions: 0,
        error: 'KuroSync non collegato',
      };
    }

    if (!options?.manual && this.isPaused()) {
      return { ok: false, upserts: 0, deletions: 0, skipped: true };
    }

    if (!options?.manual && !allowNestedSync && this.isAutoSyncSuppressed) {
      return { ok: false, upserts: 0, deletions: 0, skipped: true };
    }

    if (options?.manual) {
      this.isAutoSyncSuppressed = false;
      this.isErrorDismissed = false;
    }

    this.ensureClientConfigured();

    if (this.isSyncing && !allowNestedSync) {
      if (this.activeSyncPromise) {
        await this.activeSyncPromise.catch(() => {});
      }
      return { ok: true, upserts: 0, deletions: 0 };
    }

    const runSync = async () => {
      try {
        this.isSyncing = true;
        this.lastError = null;
        this.lastErrorKind = null;
        this.isErrorDismissed = false;
        this.notify();

        if (this.pendingPlaybackPayload) {
          this.commitPlaybackPayload();
        }

        const since =
          forcedSince !== undefined
            ? forcedSince
            : this.getLastSyncTimestamp();

        const remotePull = await this.client.pullDelta(since);
        const serverSupportsMalAuth = Boolean(
          remotePull?.deltas && 'malAuth' in remotePull.deltas
        );
        AppStorage.setSyncServerSupportsMalAuth(serverSupportsMalAuth);

        if (
          Array.isArray(remotePull.tombstones) &&
          remotePull.tombstones.length > 0
        ) {
          AppStorage.recordKnownTombstones(remotePull.tombstones);
          AppStorage.prunePendingMutationsAgainstTombstones(
            remotePull.tombstones
          );
        }

        const settings = AppStorage.getSettings();
        const aniSkip = AppStorage.getAniSkipSettings();
        const activeScopeId = getActiveMalProfileScope();
        const sharedSettings: Record<string, unknown> = {
          aniSkipSettings: aniSkip,
          endingThresholdSeconds: settings.endingThresholdSeconds,
          preferredQuality: settings.preferredQuality,
          autoplayNext: settings.autoplayNext,
          defaultServer: settings.defaultServer,
          tld: settings.tld,
          customDomain: settings.customDomain,
          historyRetentionDays: settings.historyRetentionDays,
          searchHistoryRetentionDays: settings.searchHistoryRetentionDays,
          playerTapDelayMs: settings.playerTapDelayMs,
          themeSettings: AppStorage.getThemeSettingsSnapshot(),
          confirmSingleEpisodeDownload:
            DownloadService.getSettings().confirmSingleEpisodeDownload,
          ...(AppStorage.hasNotificationSettings()
            ? { notificationSettings: AppStorage.getNotificationSettings() }
            : {}),
        };
        if (activeScopeId !== 'local') {
          sharedSettings.malSettings = getMalSettingsForScope(activeScopeId);
        }

        const localMalAuth = serverSupportsMalAuth
          ? getMalAuthSyncRecordForScope(activeScopeId)
          : undefined;

        const localState: LocalStorageState = {
          favorites: AppStorage.getFavorites(),
          continueWatching: AppStorage.getContinueWatching(),
          watchHistory: AppStorage.getWatchHistory(),
          watchProgress: AppStorage.getAllWatchProgress(),
          sharedSettings,
          searchHistory: AppStorage.getSearchHistory(),
          ...(serverSupportsMalAuth ? { malAuth: localMalAuth } : {}),
        };

        const pendingDeletionsBeforeMerge =
          AppStorage.getPendingSyncDeletions();
        const pendingMutationsBeforeMerge =
          AppStorage.getPendingSyncMutations();
        const knownTombstones = AppStorage.getKnownTombstones();

        const {
          state: mergedState,
          appliedDeletions,
          appliedUpserts,
        } = mergeLocalAndRemote(
          localState,
          remotePull,
          pendingDeletionsBeforeMerge,
          pendingMutationsBeforeMerge,
          knownTombstones
        );

        AppStorage.setObject(StorageKeys.FAVORITES, mergedState.favorites);
        AppStorage.setObject(
          StorageKeys.CONTINUE_WATCHING,
          mergedState.continueWatching
        );
        AppStorage.setObject(
          StorageKeys.WATCH_HISTORY,
          mergedState.watchHistory.slice(0, 100)
        );

        for (const t of remotePull.tombstones || []) {
          if (t.type === 'watch_progress') {
            const parts = t.key.split(':');
            if (parts.length === 2) {
              AppStorage.remove(
                `${StorageKeys.WATCH_PROGRESS_PREFIX}${parts[0]}.${parts[1]}`
              );
            }
          }
        }
        for (const p of mergedState.watchProgress) {
          AppStorage.setObject(
            `${StorageKeys.WATCH_PROGRESS_PREFIX}${p.animeId}.${p.episodeNumber}`,
            p
          );
        }

        AppStorage.setObject(
          StorageKeys.SEARCH_HISTORY,
          mergedState.searchHistory.slice(0, 50)
        );

        if (mergedState.sharedSettings) {
          const {
            malSettings: mergedMalSettings,
            themeSettings: mergedThemeSettings,
            notificationSettings: mergedNotificationSettings,
            confirmSingleEpisodeDownload: mergedConfirmDownload,
            'player.brightness': _omitBrightness,
            navBarMode: _omitNavBarMode,
            customDirectoryUri: _omitCustomDir,
            wifiOnly: _omitWifiOnly,
            NOTIFICATION_STATE: _omitNotifState,
            ...appSharedSettings
          } = mergedState.sharedSettings;
          if (Object.keys(appSharedSettings).length > 0) {
            AppStorage.saveSettings(appSharedSettings, true);
          }
          if (
            mergedThemeSettings &&
            typeof mergedThemeSettings === 'object' &&
            !Array.isArray(mergedThemeSettings)
          ) {
            AppStorage.applyThemeSettings(mergedThemeSettings, true);
          }
          if (
            mergedNotificationSettings &&
            typeof mergedNotificationSettings === 'object' &&
            !Array.isArray(mergedNotificationSettings)
          ) {
            AppStorage.saveNotificationSettings(
              mergedNotificationSettings as Record<string, unknown>,
              true
            );
          }
          if (mergedConfirmDownload !== undefined) {
            DownloadService.applyRemoteSettings({
              confirmSingleEpisodeDownload: mergedConfirmDownload,
            });
          }
          if (
            activeScopeId !== 'local' &&
            mergedMalSettings &&
            typeof mergedMalSettings === 'object' &&
            !Array.isArray(mergedMalSettings)
          ) {
            saveMalSettingsForScope(
              mergedMalSettings as Record<string, unknown>,
              activeScopeId,
              true
            );
          }
        }
        if (serverSupportsMalAuth && activeScopeId !== 'local') {
          const malAuthChanged = applyRemoteMalAuthRecordForScope(
            activeScopeId,
            mergedState.malAuth ?? null,
            { notify: false }
          );
          if (malAuthChanged) {
            notifyMalScopeChanged();
          }
        }
        AppStorage.notifyStorageChanged();

        const pendingDeletions = AppStorage.getPendingSyncDeletions();
        const pendingMutations = AppStorage.getPendingSyncMutations();
        const hasPending =
          pendingDeletions.length > 0 ||
          Object.keys(pendingMutations).length > 0;

        let pushPayload: DeltaPushRequest;
        if (since === 0) {
          const shouldBootstrapPushMalAuth = Boolean(
            serverSupportsMalAuth &&
              mergedState.malAuth &&
              (!remotePull.deltas?.malAuth ||
                (mergedState.malAuth.updatedAt || 0) >
                  (remotePull.deltas.malAuth.updatedAt || 0) ||
                Boolean(pendingMutations.malAuth))
          );
          pushPayload = sanitizePushPayload(
            {
              favorites: mergedState.favorites,
              continueWatching: mergedState.continueWatching,
              watchHistory: mergedState.watchHistory,
              watchProgress: mergedState.watchProgress,
              sharedSettings: mergedState.sharedSettings,
              searchHistory: mergedState.searchHistory,
              ...(shouldBootstrapPushMalAuth
                ? { malAuth: mergedState.malAuth }
                : {}),
              deletions: pendingDeletions,
            },
            serverSupportsMalAuth
          );
        } else if (hasPending) {
          const hasSearchChanges =
            Array.isArray(pendingMutations.searchHistory) ||
            pendingDeletions.some((d) => d.type === 'search_history');

          pushPayload = sanitizePushPayload(
            {
              ...pendingMutations,
              deletions: pendingDeletions,
            },
            serverSupportsMalAuth
          );
          if (hasSearchChanges) {
            pushPayload.searchHistory = mergedState.searchHistory;
          }
        } else {
          pushPayload = {};
        }

        let newServerTime = remotePull.serverTime;
        if (since === 0 || hasPayloadContent(pushPayload)) {
          const pushRes = await this.client.pushDelta(pushPayload);
          if (pushRes.serverTime) {
            newServerTime = pushRes.serverTime;
          }
          AppStorage.removePendingSyncDeletions(pushPayload.deletions || []);
          AppStorage.removePendingSyncMutations(pushPayload);
        }

        // Strict serverTime cursor per profile (never local Date.now())
        this.setLastSyncTimestamp(newServerTime);
        AppStorage.setNumber(StorageKeys.SYNC_LAST_TIME, Date.now());

        this.isSyncing = false;
        this.lastError = null;
        this.lastErrorKind = null;
        this.isErrorDismissed = false;
        this.isAutoSyncSuppressed = false;
        this.notify();

        return {
          ok: true,
          upserts: appliedUpserts,
          deletions: appliedDeletions,
        };
      } catch (err: unknown) {
        const details = extractSyncErrorDetails(err);
        const errorKind = classifySyncError(err, details.status);
        this.isSyncing = false;
        this.lastError = details.message || 'Sincronizzazione fallita';
        this.lastErrorKind = errorKind;
        this.isErrorDismissed = false;
        if (errorKind === 'proxy_blocked') {
          this.isAutoSyncSuppressed = true;
          this.cancelAutoSync();
          this.stopPeriodicSync();
        }
        this.notify();
        return {
          ok: false,
          upserts: 0,
          deletions: 0,
          error: this.lastError,
          status: details.status,
          errorKind,
          isProxyBlocked: errorKind === 'proxy_blocked',
          isAuthError: errorKind === 'auth',
        };
      }
    };

    const syncPromise = runSync();
    if (!allowNestedSync) {
      this.activeSyncPromise = syncPromise;
      syncPromise.finally(() => {
        if (this.activeSyncPromise === syncPromise) {
          this.activeSyncPromise = null;
        }
      });
    }
    return syncPromise;
  }

  async performFullSyncWithRetries(
    maxRetries = 2,
    onRetry?: (attempt: number, maxRetries: number, error: string) => void,
    options?: { manual?: boolean }
  ): Promise<{
    ok: boolean;
    upserts: number;
    deletions: number;
    error?: string;
    wasLoggedOut?: boolean;
    isProxyBlocked?: boolean;
    errorKind?: SyncErrorKind;
    skipped?: boolean;
  }> {
    if (!this.isConnected()) {
      return {
        ok: false,
        upserts: 0,
        deletions: 0,
        error: 'KuroSync non collegato',
      };
    }

    if (!options?.manual && this.isBackgroundSyncSuppressed()) {
      return {
        ok: false,
        upserts: 0,
        deletions: 0,
        skipped: true,
        wasLoggedOut: false,
      };
    }

    let syncRes = await this.performFullSync(undefined, false, options);
    if (syncRes.ok) {
      return syncRes;
    }

    let lastError = syncRes.error || 'Errore di sincronizzazione';
    let lastStatus = syncRes.status;
    let errorKind =
      syncRes.errorKind || classifySyncError(lastError, lastStatus);

    if (errorKind === 'proxy_blocked') {
      return {
        ok: false,
        upserts: 0,
        deletions: 0,
        error: lastError,
        wasLoggedOut: false,
        isProxyBlocked: true,
        errorKind: 'proxy_blocked',
      };
    }

    if (errorKind === 'auth') {
      await this.disconnect();
      return {
        ok: false,
        upserts: 0,
        deletions: 0,
        error: lastError,
        wasLoggedOut: true,
        isProxyBlocked: false,
        errorKind: 'auth',
      };
    }

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      onRetry?.(attempt, maxRetries, lastError);
      this.lastError = `Tentativo ${attempt}/${maxRetries}: ${lastError}`;
      this.lastErrorKind = errorKind;
      this.isErrorDismissed = false;
      this.notify();

      await new Promise((resolve) => setTimeout(resolve, 1200));

      syncRes = await this.performFullSync(undefined, false, { manual: true });
      if (syncRes.ok) {
        return syncRes;
      }
      lastError = syncRes.error || lastError;
      lastStatus = syncRes.status;
      errorKind =
        syncRes.errorKind || classifySyncError(lastError, lastStatus);

      if (errorKind === 'proxy_blocked') {
        return {
          ok: false,
          upserts: 0,
          deletions: 0,
          error: lastError,
          wasLoggedOut: false,
          isProxyBlocked: true,
          errorKind: 'proxy_blocked',
        };
      }

      if (errorKind === 'auth') {
        await this.disconnect();
        return {
          ok: false,
          upserts: 0,
          deletions: 0,
          error: lastError,
          wasLoggedOut: true,
          isProxyBlocked: false,
          errorKind: 'auth',
        };
      }
    }

    // Preserve local credentials/token on network/offline/5xx errors
    return {
      ok: false,
      upserts: 0,
      deletions: 0,
      error:
        lastError ||
        'Impossibile connettersi a KuroSync dopo diversi tentativi',
      wasLoggedOut: false,
      isProxyBlocked: false,
      errorKind: 'network',
    };
  }

  async pullDelta(options?: { manual?: boolean }): Promise<{
    ok: boolean;
    upserts: number;
    deletions: number;
    error?: string;
    skipped?: boolean;
  }> {
    if (!options?.manual && this.isBackgroundSyncSuppressed()) {
      return { ok: false, upserts: 0, deletions: 0, skipped: true };
    }
    this.lastPullDeltaTime = Date.now();
    return this.performFullSync(undefined, false, options);
  }

  async pullDeltaIfNeeded(minIntervalMs = 15_000): Promise<{
    ok: boolean;
    upserts: number;
    deletions: number;
    error?: string;
    skipped?: boolean;
  }> {
    if (!this.isConnected()) {
      return { ok: false, upserts: 0, deletions: 0, error: 'Non collegato' };
    }
    if (this.isBackgroundSyncSuppressed()) {
      return { ok: true, upserts: 0, deletions: 0, skipped: true };
    }
    const now = Date.now();
    if (now - this.lastPullDeltaTime < minIntervalMs) {
      return { ok: true, upserts: 0, deletions: 0 };
    }
    return this.pullDelta();
  }

  private commitPlaybackPayload(): void {
    if (!this.pendingPlaybackPayload) return;

    const p = this.pendingPlaybackPayload;
    this.pendingPlaybackPayload = null;
    this.lastPlaybackPushTime = Date.now();
    this.lastPlaybackPos = p.currentTime;

    const now = Date.now();
    const endingThreshold = AppStorage.getEndingThreshold() || 90;
    const isCompleted = Boolean(
      p.isCompleted ||
        (p.duration > 0 && p.currentTime / p.duration >= 0.9) ||
        (p.duration > 0 &&
          p.duration - p.currentTime <= endingThreshold &&
          p.currentTime > 30)
    );
    const percentage =
      p.duration > 0
        ? Math.min(100, Math.round((p.currentTime / p.duration) * 100))
        : 0;

    const watchProgressItem: WatchProgressItem = {
      animeId: p.animeId,
      animeTitle: p.animeTitle || p.title || 'Anime',
      thumbnail: p.thumbnail || '',
      episodeId: p.episodeId || '',
      episodeNumber: p.episodeNumber,
      totalEpisodes: p.totalEpisodes,
      currentTime: p.currentTime,
      duration: p.duration,
      percentage,
      isCompleted,
      updatedAt: now,
      dataId: p.dataId,
      serverId: p.serverId,
    };
    AppStorage.recordSyncMutation('watchProgress', watchProgressItem, {
      suppressAutoSync: true,
    });

    if (AppStorage.isHistoryEnabled()) {
      const historyItem: WatchHistoryItem = {
        animeId: p.animeId,
        title: p.animeTitle || p.title || 'Anime',
        thumbnail: p.thumbnail || '',
        episodeId: p.episodeId || '',
        episodeNumber: p.episodeNumber,
        position: p.currentTime,
        duration: p.duration,
        progressPercent: percentage,
        isCompleted,
        updatedAt: now,
        dataId: p.dataId,
        serverId: p.serverId,
      };
      AppStorage.recordSyncMutation('watchHistory', historyItem, {
        suppressAutoSync: true,
      });
    }

    const isConcluded = Boolean(
      isCompleted && !p.nextEpisode && !p.isOngoing
    );
    if (isConcluded) {
      AppStorage.recordSyncDeletion('continue_watching', p.animeId, now, {
        suppressAutoSync: true,
      });
    } else {
      const currentCw = AppStorage.getContinueWatching().find(
        (c) => c.animeId === p.animeId
      );
      if (currentCw) {
        AppStorage.recordSyncMutation('continueWatching', currentCw, {
          suppressAutoSync: true,
        });
      }
    }
  }

  async pushPending(
    force = false,
    options?: { manual?: boolean; keepalive?: boolean }
  ): Promise<{
    ok: boolean;
    error?: string;
    skipped?: boolean;
    errorKind?: SyncErrorKind;
    isProxyBlocked?: boolean;
  }> {
    this.cancelAutoSync();
    this.ensureClientConfigured();
    if (!this.isConnected()) return { ok: false, error: 'Non collegato' };

    if (this.pendingPlaybackPayload) {
      this.commitPlaybackPayload();
    }

    if (!options?.manual && this.isBackgroundSyncSuppressed()) {
      this.notify();
      return { ok: true, skipped: true };
    }

    if (this.isSyncing && this.activeSyncPromise) {
      await Promise.race([
        this.activeSyncPromise.catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 600)),
      ]);
    }
    if (this.isSyncing) return { ok: true };

    const pendingDeletions = AppStorage.getPendingSyncDeletions();
    const pendingMutations = AppStorage.getPendingSyncMutations();

    if (
      !force &&
      pendingDeletions.length === 0 &&
      Object.keys(pendingMutations).length === 0
    ) {
      return { ok: true };
    }

    try {
      this.isSyncing = true;
      this.notify();

      const hasSearchChanges =
        Array.isArray(pendingMutations.searchHistory) ||
        pendingDeletions.some((d) => d.type === 'search_history');

      const serverSupportsMalAuth = AppStorage.getSyncServerSupportsMalAuth();
      const pushPayload = sanitizePushPayload(
        {
          ...pendingMutations,
          deletions: pendingDeletions,
        },
        serverSupportsMalAuth
      );

      if (hasSearchChanges) {
        pushPayload.searchHistory = AppStorage.getSearchHistory();
      }

      if (!hasPayloadContent(pushPayload)) {
        return { ok: true };
      }

      await this.client.pushDelta(pushPayload, {
        keepalive: options?.keepalive,
      });

      AppStorage.removePendingSyncDeletions(pushPayload.deletions || []);
      AppStorage.removePendingSyncMutations(pushPayload);
      AppStorage.setNumber(StorageKeys.SYNC_LAST_TIME, Date.now());
      this.lastError = null;
      this.lastErrorKind = null;
      this.isErrorDismissed = false;
      this.isAutoSyncSuppressed = false;
      return { ok: true };
    } catch (err: unknown) {
      const details = extractSyncErrorDetails(err);
      const errorKind = classifySyncError(err, details.status);
      if (errorKind === 'auth') {
        await this.disconnect();
        return {
          ok: false,
          error: details.message || 'Sessione revocata',
          errorKind: 'auth',
          isProxyBlocked: false,
        };
      }
      this.lastError = details.message || 'Invio modifiche fallito';
      this.lastErrorKind = errorKind;
      this.isErrorDismissed = false;
      if (errorKind === 'proxy_blocked') {
        this.isAutoSyncSuppressed = true;
        this.cancelAutoSync();
        this.stopPeriodicSync();
      }
      return {
        ok: false,
        error: details.message,
        errorKind,
        isProxyBlocked: errorKind === 'proxy_blocked',
      };
    } finally {
      this.isSyncing = false;
      this.notify();
    }
  }

  // --------------------------------------------------------------------------
  // Playback Debouncing (45-60s) & Immediate Flush (Pause / End / Close)
  // --------------------------------------------------------------------------

  async recordPlaybackProgress(
    payload: SaveProgressPayload & {
      currentTime: number;
      duration: number;
      isCompleted?: boolean;
    },
    immediate = false
  ): Promise<void> {
    if (!this.isConnected()) return;

    this.pendingPlaybackPayload = payload;
    const now = Date.now();
    const pos = payload.currentTime;

    if (this.lastPlaybackPushTime === 0) {
      this.lastPlaybackPushTime = now;
      this.lastPlaybackPos = pos;
    }

    const posChanged = Math.abs(pos - this.lastPlaybackPos) >= 2;
    const timeSinceLastPush = now - this.lastPlaybackPushTime;

    if (
      immediate ||
      payload.isCompleted ||
      (posChanged && timeSinceLastPush >= PLAYBACK_SYNC_DEBOUNCE_MS)
    ) {
      await this.flushPlaybackProgress();
    }
  }

  async flushPlaybackProgress(): Promise<void> {
    if (!this.isConnected()) return;
    if (this.pendingPlaybackPayload) {
      this.commitPlaybackPayload();
    }
    const pendingDeletions = AppStorage.getPendingSyncDeletions();
    const pendingMutations = AppStorage.getPendingSyncMutations();
    if (
      pendingDeletions.length === 0 &&
      Object.keys(pendingMutations).length === 0
    ) {
      return;
    }
    await this.pushPending(false);
  }

  async flushBeforeClose(): Promise<void> {
    this.cancelAutoSync();
    if (!this.isConnected()) return;
    if (this.pendingPlaybackPayload) {
      this.commitPlaybackPayload();
    }
    if (this.isBackgroundSyncSuppressed()) return;
    await this.pushPending(false, { keepalive: true });
  }

  flushOnPageUnload(): void {
    this.cancelAutoSync();
    if (!this.isConnected()) return;
    if (this.pendingPlaybackPayload) {
      this.commitPlaybackPayload();
    }
    if (this.isBackgroundSyncSuppressed()) return;
    void this.pushPending(false, { keepalive: true });
  }
}

export const SyncManager = new SyncManagerClass();
