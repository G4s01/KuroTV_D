import { AppStorage, StorageKeys } from '@/services/storage/app-storage';
import {
  applyRemoteMalAuthRecordForScope as applyBridgeRemoteMalAuthRecordForScope,
  getMalAuthSyncRecordForScope as getBridgeMalAuthSyncRecordForScope,
  getMalSettingsForScope,
  saveMalSettingsForScope,
} from '@/services/sync/mal-bridge';
import {
  DEFAULT_MAL_SETTINGS,
  DEFAULT_MAL_WATCHING_THRESHOLD_EPISODES,
  MAX_MAL_WATCHING_THRESHOLD_EPISODES,
  MIN_MAL_WATCHING_THRESHOLD_EPISODES,
  type MalAuthSyncRecord,
} from '@/services/sync/types';
import type {
  MalAnimeListEntry,
  MalListCache,
  MalListStatusValue,
  MalRedirectMode,
  MalSettings,
} from './types';

export {
  DEFAULT_MAL_SETTINGS,
  DEFAULT_MAL_WATCHING_THRESHOLD_EPISODES,
  MAX_MAL_WATCHING_THRESHOLD_EPISODES,
  MIN_MAL_WATCHING_THRESHOLD_EPISODES,
};

export const MAL_OAUTH_AUTHORIZE_URL = 'https://myanimelist.net/v1/oauth2/authorize';
export const MAL_OAUTH_TOKEN_URL = 'https://myanimelist.net/v1/oauth2/token';
export const MAL_API_BASE_URL = 'https://api.myanimelist.net/v2';
export const MAL_REDIRECT_URI = 'kurotv://mal-callback';
export const MAL_LOOPBACK_DEFAULT_PORT = 43821;
export const MAL_LOOPBACK_REDIRECT_URI = `http://127.0.0.1:${MAL_LOOPBACK_DEFAULT_PORT}/mal-callback`;
export const MAL_API_CONFIG_URL = 'https://myanimelist.net/apiconfig';

type MalSettingsListener = (settings: MalSettings) => void;
type MalDataListener = () => void;

const malSettingsListeners = new Set<MalSettingsListener>();
const malDataListeners = new Set<MalDataListener>();

export function addMalSettingsListener(listener: MalSettingsListener): () => void {
  malSettingsListeners.add(listener);
  return () => {
    malSettingsListeners.delete(listener);
  };
}

export function notifyMalSettingsListeners(settings: MalSettings): void {
  for (const listener of malSettingsListeners) {
    try {
      listener(settings);
    } catch {
      // Ignore listener errors safely
    }
  }
}

export function addMalDataListener(listener: MalDataListener): () => void {
  malDataListeners.add(listener);
  return () => {
    malDataListeners.delete(listener);
  };
}

export function notifyMalDataListeners(): void {
  for (const listener of malDataListeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors safely
    }
  }
}

export function getActiveMalProfileScope(): string {
  return AppStorage.getActiveMalScopeId();
}

export function getMalScopedKey(baseKey: string, scopeId?: string): string {
  return AppStorage.getMalScopedStorageKey(baseKey, scopeId);
}

export function getActiveKuroSyncProfileInfo(): {
  isConnected: boolean;
  profileId: string;
  profileName?: string;
} {
  const scopeId = getActiveMalProfileScope();
  if (scopeId === 'local') {
    return { isConnected: false, profileId: 'local' };
  }
  const profileName = AppStorage.getString(StorageKeys.SYNC_PROFILE_NAME)?.trim() || undefined;
  return {
    isConnected: true,
    profileId: scopeId,
    profileName,
  };
}

export function clampMalWatchingThresholdEpisodes(raw?: number | null): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_MAL_WATCHING_THRESHOLD_EPISODES;
  }
  const rounded = Math.round(raw);
  return Math.max(
    MIN_MAL_WATCHING_THRESHOLD_EPISODES,
    Math.min(MAX_MAL_WATCHING_THRESHOLD_EPISODES, rounded)
  );
}

export function normalizeMalClientId(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim();
}

export function isValidMalClientId(raw?: string | null): boolean {
  const clean = normalizeMalClientId(raw);
  return /^[a-zA-Z0-9]{16,128}$/.test(clean);
}

export function getStoredMalClientId(scopeId?: string): string {
  return normalizeMalClientId(
    AppStorage.getString(getMalScopedKey(StorageKeys.MAL_CLIENT_ID, scopeId))
  );
}

export function setStoredMalClientId(clientId: string, scopeId?: string): string {
  const clean = normalizeMalClientId(clientId);
  const key = getMalScopedKey(StorageKeys.MAL_CLIENT_ID, scopeId);
  if (!clean) {
    AppStorage.remove(key);
    notifyMalDataListeners();
    return '';
  }
  AppStorage.setString(key, clean);
  notifyMalDataListeners();
  return clean;
}

export function getEffectiveMalClientId(scopeId?: string): string {
  const stored = getStoredMalClientId(scopeId);
  if (stored) return stored;

  const viteEnvId = normalizeMalClientId(
    (import.meta as unknown as { env?: Record<string, string | undefined> })?.env
      ?.VITE_MAL_CLIENT_ID
  );
  if (viteEnvId) return viteEnvId;

  const procEnvId =
    typeof process !== 'undefined' && process.env
      ? normalizeMalClientId(process.env.VITE_MAL_CLIENT_ID)
      : '';
  return procEnvId;
}

export function getPreferredMalRedirectMode(scopeId?: string): MalRedirectMode {
  const raw = AppStorage.getString(getMalScopedKey('mal.redirectMode', scopeId));
  return raw === 'deep_link' ? 'deep_link' : 'loopback';
}

export function setPreferredMalRedirectMode(
  mode: MalRedirectMode,
  scopeId?: string
): MalRedirectMode {
  const normalized: MalRedirectMode = mode === 'deep_link' ? 'deep_link' : 'loopback';
  AppStorage.setString(getMalScopedKey('mal.redirectMode', scopeId), normalized);
  notifyMalDataListeners();
  return normalized;
}

export function getMalSettings(scopeId?: string): MalSettings {
  return getMalSettingsForScope(scopeId);
}

export function saveMalSettings(
  partial: Partial<MalSettings>,
  scopeId?: string,
  isRemoteSync = false
): MalSettings {
  const next = saveMalSettingsForScope(partial, scopeId, isRemoteSync);
  notifyMalSettingsListeners(next);
  notifyMalDataListeners();
  return next;
}

export function getMalIgnoredAnimeIds(scopeId?: string): string[] {
  const raw = AppStorage.getObject<unknown>(
    getMalScopedKey(StorageKeys.MAL_IGNORED_ANIME_IDS, scopeId)
  );
  if (!Array.isArray(raw)) return [];
  return raw.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
}

export function addMalIgnoredAnimeIds(animeIds: string[], scopeId?: string): string[] {
  const current = new Set(getMalIgnoredAnimeIds(scopeId));
  for (const id of animeIds) {
    if (typeof id === 'string' && id.trim()) {
      current.add(id.trim());
    }
  }
  const next = Array.from(current);
  AppStorage.setObject(getMalScopedKey(StorageKeys.MAL_IGNORED_ANIME_IDS, scopeId), next);
  notifyMalDataListeners();
  return next;
}

export function clearMalIgnoredAnimeIds(scopeId?: string): void {
  AppStorage.remove(getMalScopedKey(StorageKeys.MAL_IGNORED_ANIME_IDS, scopeId));
  notifyMalDataListeners();
}

export function getMalLastSyncTime(scopeId?: string): number | null {
  const val = AppStorage.getNumber(getMalScopedKey(StorageKeys.MAL_LAST_SYNC_TIME, scopeId));
  return typeof val === 'number' && val > 0 ? val : null;
}

export function setMalLastSyncTime(timestamp = Date.now(), scopeId?: string): void {
  AppStorage.setNumber(getMalScopedKey(StorageKeys.MAL_LAST_SYNC_TIME, scopeId), timestamp);
  notifyMalDataListeners();
}

export function getMalListCache(scopeId?: string): MalListCache | null {
  const raw = AppStorage.getObject<Partial<MalListCache>>(
    getMalScopedKey(StorageKeys.MAL_LIST_CACHE, scopeId)
  );
  if (!raw || typeof raw !== 'object') return null;
  return {
    watching: Array.isArray(raw.watching) ? raw.watching : [],
    plan_to_watch: Array.isArray(raw.plan_to_watch) ? raw.plan_to_watch : [],
    completed: Array.isArray(raw.completed) ? raw.completed : [],
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
  };
}

export function saveMalListCache(cache: MalListCache, scopeId?: string): void {
  AppStorage.setObject(getMalScopedKey(StorageKeys.MAL_LIST_CACHE, scopeId), cache);
  notifyMalDataListeners();
}

export function saveMalStatusListToCache(
  status: MalListStatusValue,
  entries: MalAnimeListEntry[],
  scopeId?: string
): MalListCache {
  const existing = getMalListCache(scopeId) || {
    watching: [],
    plan_to_watch: [],
    completed: [],
    updatedAt: 0,
  };
  const next: MalListCache = {
    ...existing,
    [status]: entries,
    updatedAt: Date.now(),
  };
  saveMalListCache(next, scopeId);
  return next;
}

export function upsertEntryInMalListCache(entry: MalAnimeListEntry, scopeId?: string): void {
  const cache = getMalListCache(scopeId) || {
    watching: [],
    plan_to_watch: [],
    completed: [],
    updatedAt: 0,
  };

  const lists: MalListStatusValue[] = ['watching', 'plan_to_watch', 'completed'];
  const next: MalListCache = {
    watching: cache.watching.filter((e) => e.malId !== entry.malId),
    plan_to_watch: cache.plan_to_watch.filter((e) => e.malId !== entry.malId),
    completed: cache.completed.filter((e) => e.malId !== entry.malId),
    updatedAt: Date.now(),
  };

  if (lists.includes(entry.status as MalListStatusValue)) {
    const targetKey = entry.status as MalListStatusValue;
    next[targetKey] = [entry, ...next[targetKey]];
  }

  saveMalListCache(next, scopeId);
}

export function removeEntryFromMalListCache(malId: number, scopeId?: string): void {
  const cache = getMalListCache(scopeId);
  if (!cache) return;
  const next: MalListCache = {
    watching: cache.watching.filter((e) => e.malId !== malId),
    plan_to_watch: cache.plan_to_watch.filter((e) => e.malId !== malId),
    completed: cache.completed.filter((e) => e.malId !== malId),
    updatedAt: Date.now(),
  };
  saveMalListCache(next, scopeId);
}

export function findEntryInMalListCache(malId: number, scopeId?: string): MalAnimeListEntry | null {
  const cache = getMalListCache(scopeId);
  if (!cache) return null;
  for (const list of [cache.watching, cache.plan_to_watch, cache.completed]) {
    const found = list.find((e) => e.malId === malId);
    if (found) return found;
  }
  return null;
}

export function clearMalListCache(scopeId?: string): void {
  AppStorage.remove(getMalScopedKey(StorageKeys.MAL_LIST_CACHE, scopeId));
  notifyMalDataListeners();
}

export function getMalAuthSyncRecordForScope(scopeId: string): MalAuthSyncRecord | null {
  return getBridgeMalAuthSyncRecordForScope(scopeId);
}

export function applyRemoteMalAuthRecordForScope(
  scopeId: string,
  record: MalAuthSyncRecord | null | undefined,
  options?: { notify?: boolean }
): boolean {
  const changed = applyBridgeRemoteMalAuthRecordForScope(scopeId, record, options);
  if (options?.notify !== false && changed) {
    notifyMalDataListeners();
  }
  return changed;
}
