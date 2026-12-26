import type {
  AnimeItem,
  AniSkipSettings,
} from '@/types';
import type {
  ContinueWatchingItem,
  SearchHistoryItem,
  WatchHistoryItem,
  WatchProgressItem,
} from '@/services/storage/app-storage';
import {
  APP_THEME_FAMILIES,
  CUSTOM_THEME_PRESETS,
  CUSTOM_THEME_PRESET_IDS,
  DEFAULT_LIGHT_COLORS,
  DEFAULT_OLED_COLORS,
  DEFAULT_THEME_SETTINGS,
  MAX_CUSTOM_THEMES,
  THEME_PALETTES,
  THEME_TOKEN_GROUPS,
  THEME_TOKEN_KEYS,
  THEME_TOKEN_META,
  createCustomThemeEntry,
  createCustomThemeId,
  createDefaultThemeModes,
  createDefaultThemeSettings,
  getCustomThemePresetById,
  getUserCustomThemeById,
  normalizeThemeSettings,
  parseThemePaletteJson,
  resolveThemeColors,
  sanitizeCustomThemeColors,
  sanitizeCustomThemeName,
  sanitizeCustomThemes,
  serializeThemePaletteJson,
  type AppThemeFamily,
  type AppThemeMode,
  type CustomThemeEntry,
  type CustomThemePreset,
  type ThemeColors,
  type ThemePaletteJsonParseResult,
  type ThemePaletteMeta,
  type ThemeSettings,
  type ThemeTokenGroupId,
  type ThemeTokenGroupMeta,
  type ThemeTokenKey,
  type ThemeTokenMeta,
} from '@/theme/customPresets';

export {
  APP_THEME_FAMILIES,
  CUSTOM_THEME_PRESETS,
  CUSTOM_THEME_PRESET_IDS,
  DEFAULT_LIGHT_COLORS,
  DEFAULT_OLED_COLORS,
  DEFAULT_THEME_SETTINGS,
  MAX_CUSTOM_THEMES,
  THEME_PALETTES,
  THEME_TOKEN_GROUPS,
  THEME_TOKEN_KEYS,
  THEME_TOKEN_META,
  createCustomThemeEntry,
  createCustomThemeId,
  createDefaultThemeModes,
  createDefaultThemeSettings,
  getCustomThemePresetById,
  getUserCustomThemeById,
  normalizeThemeSettings,
  parseThemePaletteJson,
  resolveThemeColors,
  sanitizeCustomThemeColors,
  sanitizeCustomThemeName,
  sanitizeCustomThemes,
  serializeThemePaletteJson,
  type AppThemeFamily,
  type AppThemeMode,
  type CustomThemeEntry,
  type CustomThemePreset,
  type ThemeColors,
  type ThemePaletteJsonParseResult,
  type ThemePaletteMeta,
  type ThemeSettings,
  type ThemeTokenGroupId,
  type ThemeTokenGroupMeta,
  type ThemeTokenKey,
  type ThemeTokenMeta,
};

export type MalAutoSyncMode = 'off' | 'episodes' | 'completed_only';
export type MalAudioPreference = 'ask' | 'sub' | 'ita';

export const DEFAULT_MAL_WATCHING_THRESHOLD_EPISODES = 3;
export const MIN_MAL_WATCHING_THRESHOLD_EPISODES = 1;
export const MAX_MAL_WATCHING_THRESHOLD_EPISODES = 24;

export interface MalSettings {
  autoSyncMode: MalAutoSyncMode;
  autoSyncOnComplete: boolean;
  watchingThresholdEnabled: boolean;
  watchingThresholdEpisodes: number;
  audioPreference: MalAudioPreference;
}

export const DEFAULT_MAL_SETTINGS: MalSettings = {
  autoSyncMode: 'off',
  autoSyncOnComplete: false,
  watchingThresholdEnabled: false,
  watchingThresholdEpisodes: DEFAULT_MAL_WATCHING_THRESHOLD_EPISODES,
  audioPreference: 'ask',
};

export function normalizeMalSettings(value: unknown): MalSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...DEFAULT_MAL_SETTINGS };
  }

  const raw = value as Record<string, unknown>;

  let autoSyncMode: MalAutoSyncMode = DEFAULT_MAL_SETTINGS.autoSyncMode;
  if (
    raw.autoSyncMode === 'off' ||
    raw.autoSyncMode === 'episodes' ||
    raw.autoSyncMode === 'completed_only'
  ) {
    autoSyncMode = raw.autoSyncMode;
  } else if (typeof raw.autoSyncOnComplete === 'boolean') {
    autoSyncMode = raw.autoSyncOnComplete ? 'episodes' : 'off';
  }

  const rawThreshold = raw.watchingThresholdEpisodes;
  const numericThreshold =
    typeof rawThreshold === 'number'
      ? rawThreshold
      : typeof rawThreshold === 'string' && rawThreshold.trim().length > 0
      ? Number(rawThreshold.trim())
      : NaN;

  const watchingThresholdEpisodes = Number.isFinite(numericThreshold)
    ? Math.max(
        MIN_MAL_WATCHING_THRESHOLD_EPISODES,
        Math.min(
          MAX_MAL_WATCHING_THRESHOLD_EPISODES,
          Math.round(numericThreshold)
        )
      )
    : DEFAULT_MAL_WATCHING_THRESHOLD_EPISODES;

  const audioPreference: MalAudioPreference =
    raw.audioPreference === 'sub' ||
    raw.audioPreference === 'ita' ||
    raw.audioPreference === 'ask'
      ? raw.audioPreference
      : DEFAULT_MAL_SETTINGS.audioPreference;

  return {
    autoSyncMode,
    autoSyncOnComplete: autoSyncMode !== 'off',
    watchingThresholdEnabled: Boolean(raw.watchingThresholdEnabled),
    watchingThresholdEpisodes,
    audioPreference,
  };
}

// ============================================================================
// Notification Settings (matching KuroTV_S / KuroTV_M contract)
// ============================================================================

export type EpisodeCheckIntervalMinutes = 15 | 30 | 60 | 180 | 360 | 720 | 1440;
export type UpdateCheckIntervalMinutes = 60 | 360 | 720 | 1440 | 4320 | 10080;

export const EPISODE_CHECK_INTERVAL_VALUES: readonly EpisodeCheckIntervalMinutes[] = [
  15, 30, 60, 180, 360, 720, 1440,
];

export const UPDATE_CHECK_INTERVAL_VALUES: readonly UpdateCheckIntervalMinutes[] = [
  60, 360, 720, 1440, 4320, 10080,
];

export interface NotificationSettings {
  enabled: boolean;
  episodesEnabled: boolean;
  includeFavorites: boolean;
  episodeCheckIntervalMinutes: EpisodeCheckIntervalMinutes;
  updatesEnabled: boolean;
  updateCheckIntervalMinutes: UpdateCheckIntervalMinutes;
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  enabled: true,
  episodesEnabled: true,
  includeFavorites: false,
  episodeCheckIntervalMinutes: 60,
  updatesEnabled: true,
  updateCheckIntervalMinutes: 720,
};

export function normalizeEpisodeCheckInterval(value: unknown): EpisodeCheckIntervalMinutes {
  if (typeof value === 'number' && Number.isFinite(value)) {
    for (const candidate of EPISODE_CHECK_INTERVAL_VALUES) {
      if (candidate === value) return candidate;
    }
  }
  return DEFAULT_NOTIFICATION_SETTINGS.episodeCheckIntervalMinutes;
}

export function normalizeUpdateCheckInterval(value: unknown): UpdateCheckIntervalMinutes {
  if (typeof value === 'number' && Number.isFinite(value)) {
    for (const candidate of UPDATE_CHECK_INTERVAL_VALUES) {
      if (candidate === value) return candidate;
    }
  }
  return DEFAULT_NOTIFICATION_SETTINGS.updateCheckIntervalMinutes;
}

/**
 * Normalizes untrusted notification settings while strictly preserving `false` booleans.
 * Excludes OS permissions, battery prompt flags, and runtime `NOTIFICATION_STATE`.
 */
export function normalizeNotificationSettings(value: unknown): NotificationSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...DEFAULT_NOTIFICATION_SETTINGS };
  }
  const raw = value as Record<string, unknown>;
  return {
    enabled:
      typeof raw.enabled === 'boolean'
        ? raw.enabled
        : DEFAULT_NOTIFICATION_SETTINGS.enabled,
    episodesEnabled:
      typeof raw.episodesEnabled === 'boolean'
        ? raw.episodesEnabled
        : DEFAULT_NOTIFICATION_SETTINGS.episodesEnabled,
    includeFavorites:
      typeof raw.includeFavorites === 'boolean'
        ? raw.includeFavorites
        : DEFAULT_NOTIFICATION_SETTINGS.includeFavorites,
    episodeCheckIntervalMinutes: normalizeEpisodeCheckInterval(
      raw.episodeCheckIntervalMinutes
    ),
    updatesEnabled:
      typeof raw.updatesEnabled === 'boolean'
        ? raw.updatesEnabled
        : DEFAULT_NOTIFICATION_SETTINGS.updatesEnabled,
    updateCheckIntervalMinutes: normalizeUpdateCheckInterval(
      raw.updateCheckIntervalMinutes
    ),
  };
}

export function formatIntervalShort(minutes: number): string {
  if (minutes < 60) return `${minutes}M`;
  if (minutes < 1440) {
    const hours = Math.round(minutes / 60);
    return `${hours}H`;
  }
  const days = Math.round(minutes / 1440);
  return `${days}GG`;
}

export function formatIntervalLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} MINUTI`;
  if (minutes === 60) return '1 ORA';
  if (minutes < 1440) return `${Math.round(minutes / 60)} ORE`;
  if (minutes === 1440) return '24 ORE';
  return `${Math.round(minutes / 1440)} GIORNI`;
}

// ============================================================================
// Download Confirmation Preference (matching KuroTV_S / KuroTV_M contract)
// ============================================================================

export const DEFAULT_CONFIRM_SINGLE_EPISODE_DOWNLOAD = false;

/**
 * Normalizes `confirmSingleEpisodeDownload`: preserves `false` explicitly and
 * returns `false` for any non-boolean input.
 */
export function normalizeConfirmSingleEpisodeDownload(raw: unknown): boolean {
  return typeof raw === 'boolean' ? raw : DEFAULT_CONFIRM_SINGLE_EPISODE_DOWNLOAD;
}

export interface SharedSettings {
  aniSkipSettings?: AniSkipSettings;
  endingThresholdSeconds?: number;
  preferredQuality?: string;
  autoplayNext?: boolean;
  defaultServer?: string;
  tld?: string;
  customDomain?: string;
  historyRetentionDays?: number;
  searchHistoryRetentionDays?: number;
  search_history?: SearchHistoryItem[];
  playerTapDelayMs?: number;
  malSettings?: MalSettings;
  themeSettings?: ThemeSettings;
  notificationSettings?: NotificationSettings;
  confirmSingleEpisodeDownload?: boolean;
  [key: string]: unknown;
}

export interface ProfileItem {
  id: string;
  name: string;
  avatarColor: string;
  avatar_color?: string;
  created_at?: number;
  updated_at?: number;
}

export type DeviceType = 'mobile' | 'tv' | 'web' | 'desktop' | string;

export interface KuroSyncClientOptions {
  baseUrl: string;
  deviceToken?: string;
}

export interface ClientHealthResponse {
  ok: boolean;
  initialized: boolean;
  version: string;
  error?: string;
}

export interface DeviceLoginRequest {
  password: string;
  profileId: string;
  deviceName?: string;
  deviceType?: 'mobile' | 'tv' | 'desktop' | 'web' | string;
  platform?: string;
}

export interface DeviceLoginResponse {
  ok: boolean;
  deviceToken: string;
  deviceId: string;
  profile: {
    id: string;
    name: string;
  };
}

export interface PairingStartRequest {
  deviceName: string;
  deviceType?: 'tv' | 'mobile' | 'desktop' | string;
  platform?: string;
}

export interface PairingStartResponse {
  code: string;
  pairSecret: string;
  expiresIn: number;
  verifyUrl: string;
}

export interface PairingStatusResponse {
  status: 'pending' | 'approved' | 'expired' | 'consumed' | string;
  deviceToken?: string;
  deviceId?: string;
  profileId?: string;
  profileName?: string;
}

export interface PairingApproveRequest {
  code: string;
  profileId: string;
  deviceLabel?: string;
}

export interface PairingApproveResponse {
  ok: boolean;
  deviceId: string;
}

export interface TokenExchangeRequest {
  token: string;
  deviceName?: string;
  deviceType?: DeviceType;
  platform?: string;
}

export interface TokenExchangeResponse {
  ok: boolean;
  deviceToken: string;
  deviceId: string;
  profileId: string;
}

export interface LogoutResponse {
  ok: boolean;
  message: string;
}

export interface SwitchProfileResponse {
  ok: boolean;
  profileId: string;
  profile: ProfileItem;
}

export interface CreateProfileRequest {
  name: string;
  avatarColor?: string;
}

export interface UpdateProfileRequest {
  name?: string;
  avatarColor?: string;
}

export interface ProfileMutationResponse {
  ok: boolean;
  profile: ProfileItem;
}

export interface DeleteProfileResponse {
  ok: boolean;
  deletedId: string;
}

export interface DeviceItem {
  id: string;
  profile_id: string;
  profile_name?: string | null;
  name: string;
  device_type: DeviceType;
  platform: string;
  last_seen_at: number;
  created_at: number;
  revoked_at: number | null;
  is_current?: boolean;
}

export interface ListDevicesResponse {
  ok: boolean;
  devices: DeviceItem[];
  currentDeviceId?: string;
}

export interface UpdateDeviceRequest {
  name?: string;
  profileId?: string;
}

export interface UpdateDeviceResponse {
  ok: boolean;
  device: DeviceItem;
}

export interface RevokeDeviceResponse {
  ok: boolean;
  revokedId?: string;
  revokedAt?: number;
  deletedId?: string;
  purged?: boolean;
}

export interface DeleteDeviceResponse {
  ok: boolean;
  deletedId: string;
  purged: boolean;
}

export interface PurgeRevokedDevicesResponse {
  ok: boolean;
  purgedCount: number;
}

export interface RevokeWebSessionsRequest {
  profileId?: string;
  includeCurrent?: boolean;
}

export interface RevokeWebSessionsResponse {
  ok: boolean;
  revokedCount: number;
  revokedAt: number;
}

export interface MalAuthSyncRecord {
  profileId?: string;
  clientId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  tokenType: string;
  username?: string;
  userId?: number;
  picture?: string;
  updatedAt: number;
}

export type SyncEntityType =
  | 'favorite'
  | 'continue_watching'
  | 'watch_history'
  | 'watch_progress'
  | 'shared_settings'
  | 'search_history'
  | 'mal_auth'
  | string;

export interface TombstoneItem {
  type: SyncEntityType;
  key: string;
  deletedAt: number;
}

export interface DeltaPushDeletion {
  type: SyncEntityType;
  key: string;
  deletedAt?: number;
}

export interface DeltaPushRequest {
  favorites?: AnimeItem[];
  continueWatching?: ContinueWatchingItem[];
  watchHistory?: WatchHistoryItem[];
  watchProgress?: WatchProgressItem[];
  sharedSettings?: Record<string, unknown>;
  searchHistory?: SearchHistoryItem[];
  malAuth?: MalAuthSyncRecord | null;
  deletions?: DeltaPushDeletion[];
}

export interface DeltaPushResponse {
  ok: boolean;
  serverTime: number;
  appliedCount: number;
}

export interface RemotePullResponse {
  serverTime: number;
  profile?: { id: string; name: string };
  deltas: {
    favorites: AnimeItem[];
    continueWatching: ContinueWatchingItem[];
    watchHistory: WatchHistoryItem[];
    watchProgress: WatchProgressItem[];
    sharedSettings: Record<string, unknown>;
    searchHistory: SearchHistoryItem[];
    malAuth?: MalAuthSyncRecord | null;
  };
  tombstones: TombstoneItem[];
}

export interface BackupExportData {
  version: number;
  exportedAt: number;
  profiles: unknown[];
  favorites: unknown[];
  continueWatching: unknown[];
  watchHistory: unknown[];
  watchProgress: unknown[];
  sharedSettings: unknown[];
  malAuth?: unknown[];
  tombstones: unknown[];
}

export interface BackupImportResponse {
  ok: boolean;
  restoredCount: number;
}

export interface LocalStorageState {
  favorites: AnimeItem[];
  continueWatching: ContinueWatchingItem[];
  watchHistory: WatchHistoryItem[];
  watchProgress: WatchProgressItem[];
  sharedSettings: Record<string, unknown>;
  searchHistory: SearchHistoryItem[];
  malAuth?: MalAuthSyncRecord | null;
}

export interface MergeResult {
  state: LocalStorageState;
  appliedDeletions: number;
  appliedUpserts: number;
}

export type {
  AnimeItem,
  AniSkipSettings,
  ContinueWatchingItem,
  SearchHistoryItem,
  WatchHistoryItem,
  WatchProgressItem,
};
