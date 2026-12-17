import { AppStorage, StorageKeys } from '@/services/storage/app-storage';
import {
  DEFAULT_MAL_SETTINGS,
  normalizeMalSettings,
  type MalAuthSyncRecord,
  type MalSettings,
} from './types';

interface StoredMalSession {
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  tokenType?: string;
  username?: string;
  userId?: number;
  picture?: string;
  updatedAt?: number;
}

type MalBridgeHooks = {
  onScopeChanged?: () => void;
  onSettingsSynced?: (settings: MalSettings) => void;
};

let bridgeHooks: MalBridgeHooks = {};

/**
 * Registers Phase 8 MAL runtime listeners without coupling SyncManager statically.
 */
export function registerSyncMalBridge(hooks: MalBridgeHooks): void {
  bridgeHooks = { ...hooks };
}

export function getActiveMalProfileScope(): string {
  return AppStorage.getActiveMalScopeId();
}

export function notifyMalScopeChanged(): void {
  try {
    bridgeHooks.onScopeChanged?.();
  } catch {
    // Non-blocking notification
  }
}

export function notifyMalSettingsSynced(settings: MalSettings): void {
  try {
    bridgeHooks.onSettingsSynced?.(settings);
  } catch {
    // Non-blocking notification
  }
}

export function getMalSettingsForScope(scopeId?: string): MalSettings {
  const saved = AppStorage.getObject<Partial<MalSettings>>(
    AppStorage.getMalScopedStorageKey(StorageKeys.MAL_SETTINGS, scopeId)
  );
  return saved ? normalizeMalSettings(saved) : { ...DEFAULT_MAL_SETTINGS };
}

export function saveMalSettingsForScope(
  partial: Partial<MalSettings>,
  scopeId?: string,
  isRemoteSync = false
): MalSettings {
  const effectiveScope = (scopeId ?? getActiveMalProfileScope()).trim() || 'local';
  const current = getMalSettingsForScope(effectiveScope);
  const merged = normalizeMalSettings({ ...current, ...partial });
  const key = AppStorage.getMalScopedStorageKey(StorageKeys.MAL_SETTINGS, effectiveScope);
  AppStorage.setObject(key, merged);
  if (!isRemoteSync && effectiveScope !== 'local') {
    AppStorage.recordSyncMutation('sharedSettings', { malSettings: merged });
  }
  notifyMalSettingsSynced(merged);
  return merged;
}

export function getMalAuthSyncRecordForScope(
  scopeId: string
): MalAuthSyncRecord | null {
  const cleanScope = scopeId?.trim();
  if (!cleanScope || cleanScope === 'local') return null;

  const session = AppStorage.getObject<StoredMalSession>(
    AppStorage.getMalScopedStorageKey(StorageKeys.MAL_AUTH_SESSION, cleanScope)
  );

  if (!session?.accessToken || !session?.refreshToken) {
    return null;
  }

  const storedClientId =
    AppStorage.getString(
      AppStorage.getMalScopedStorageKey(StorageKeys.MAL_CLIENT_ID, cleanScope)
    )?.trim() || '';
  const envClientId =
    ((import.meta as unknown as { env?: Record<string, string | undefined> })?.env
      ?.VITE_MAL_CLIENT_ID ||
      (typeof process !== 'undefined' && process.env
        ? process.env.VITE_MAL_CLIENT_ID
        : '') ||
      '').trim();
  const clientId = storedClientId || envClientId;

  if (!clientId) return null;

  return {
    profileId: cleanScope,
    clientId,
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    expiresAt: typeof session.expiresAt === 'number' ? session.expiresAt : 0,
    tokenType: session.tokenType || 'Bearer',
    username: session.username,
    userId: session.userId,
    picture: session.picture,
    updatedAt:
      typeof session.updatedAt === 'number' && session.updatedAt > 0
        ? session.updatedAt
        : Date.now(),
  };
}

export function applyRemoteMalAuthRecordForScope(
  scopeId: string,
  record: MalAuthSyncRecord | null | undefined,
  options?: { notify?: boolean }
): boolean {
  const cleanScope = scopeId?.trim();
  if (!cleanScope || cleanScope === 'local') return false;

  const sessionKey = AppStorage.getMalScopedStorageKey(
    StorageKeys.MAL_AUTH_SESSION,
    cleanScope
  );
  const clientIdKey = AppStorage.getMalScopedStorageKey(
    StorageKeys.MAL_CLIENT_ID,
    cleanScope
  );

  if (!record || !record.accessToken || !record.refreshToken) {
    const hadSession = Boolean(AppStorage.getObject(sessionKey));
    if (hadSession) {
      clearSyncedMalProfileData(cleanScope);
      if (options?.notify !== false) notifyMalScopeChanged();
      return true;
    }
    return false;
  }

  const existing = AppStorage.getObject<StoredMalSession>(sessionKey);
  if (
    existing?.updatedAt &&
    record.updatedAt &&
    existing.updatedAt > record.updatedAt
  ) {
    return false;
  }

  if (record.clientId?.trim()) {
    AppStorage.setString(clientIdKey, record.clientId.trim());
  }

  AppStorage.setObject(sessionKey, {
    accessToken: record.accessToken,
    refreshToken: record.refreshToken,
    expiresAt: record.expiresAt,
    tokenType: record.tokenType || 'Bearer',
    username: record.username,
    userId: record.userId,
    picture: record.picture,
    updatedAt: record.updatedAt || Date.now(),
  });

  if (options?.notify !== false) notifyMalScopeChanged();
  return true;
}

export function clearSyncedMalProfileData(scopeId: string): void {
  const cleanScope = scopeId?.trim();
  if (!cleanScope || cleanScope === 'local') return;
  AppStorage.remove(
    AppStorage.getMalScopedStorageKey(StorageKeys.MAL_AUTH_SESSION, cleanScope)
  );
  AppStorage.remove(
    AppStorage.getMalScopedStorageKey(StorageKeys.MAL_OAUTH_PENDING, cleanScope)
  );
  AppStorage.remove(
    AppStorage.getMalScopedStorageKey(StorageKeys.MAL_LIST_CACHE, cleanScope)
  );
  AppStorage.remove(
    AppStorage.getMalScopedStorageKey(
      StorageKeys.MAL_PENDING_UPDATES,
      cleanScope
    )
  );
  AppStorage.remove(
    AppStorage.getMalScopedStorageKey(StorageKeys.MAL_LAST_SYNC_TIME, cleanScope)
  );
}
