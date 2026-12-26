import {
  APP_THEME_FAMILIES,
  normalizeConfirmSingleEpisodeDownload,
  normalizeMalSettings,
  normalizeNotificationSettings,
  normalizeThemeSettings,
  sanitizeCustomThemeColors,
  sanitizeCustomThemes,
  type AnimeItem,
  type AppThemeFamily,
  type AppThemeMode,
  type ContinueWatchingItem,
  type LocalStorageState,
  type MergeResult,
  type NotificationSettings,
  type RemotePullResponse,
  type SearchHistoryItem,
  type ThemeSettings,
  type WatchHistoryItem,
  type WatchProgressItem,
} from './types';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function mergeThemeSettings(localRaw: unknown, remoteRaw: unknown): ThemeSettings {
  const hasLocal = isPlainObject(localRaw);
  const hasRemote = isPlainObject(remoteRaw);
  if (!hasLocal && hasRemote) {
    return normalizeThemeSettings(remoteRaw);
  }
  const localNorm = normalizeThemeSettings(localRaw);
  if (!hasRemote) {
    return localNorm;
  }

  const remoteObj = remoteRaw as Record<string, unknown>;
  const hasFamily = 'family' in remoteObj && remoteObj.family !== undefined;
  const hasPresetId = 'presetId' in remoteObj && remoteObj.presetId !== undefined;
  const hasMode = 'mode' in remoteObj && remoteObj.mode !== undefined;

  const mergedModes: Record<AppThemeFamily, AppThemeMode> = { ...localNorm.modes };
  if (isPlainObject(remoteObj.modes)) {
    for (const key of APP_THEME_FAMILIES) {
      const val = remoteObj.modes[key];
      if (val === 'dark' || val === 'light') {
        mergedModes[key] = val;
      } else if (
        key === 'oled' &&
        (remoteObj.modes.default === 'dark' || remoteObj.modes.default === 'light')
      ) {
        mergedModes.oled = remoteObj.modes.default;
      }
    }
  }

  const mergedPalettes = {
    dark: { ...localNorm.customPalettes.dark },
    light: { ...localNorm.customPalettes.light },
  };
  if (isPlainObject(remoteObj.customPalettes)) {
    if ('dark' in remoteObj.customPalettes && remoteObj.customPalettes.dark !== undefined) {
      mergedPalettes.dark = sanitizeCustomThemeColors(remoteObj.customPalettes.dark);
    }
    if ('light' in remoteObj.customPalettes && remoteObj.customPalettes.light !== undefined) {
      mergedPalettes.light = sanitizeCustomThemeColors(remoteObj.customPalettes.light);
    }
  }

  const mergedCustomThemes =
    'customThemes' in remoteObj && remoteObj.customThemes !== undefined
      ? sanitizeCustomThemes(remoteObj.customThemes)
      : localNorm.customThemes;

  return normalizeThemeSettings({
    family: hasFamily ? remoteObj.family : localNorm.family,
    mode: hasMode ? remoteObj.mode : localNorm.mode,
    presetId: hasPresetId
      ? remoteObj.presetId
      : hasFamily && remoteObj.family === 'custom'
        ? null
        : localNorm.presetId,
    modes: mergedModes,
    customPalettes: mergedPalettes,
    customThemes: mergedCustomThemes,
  });
}

export function mergeNotificationSettings(
  localRaw: unknown,
  remoteRaw: unknown
): NotificationSettings {
  const hasLocal = isPlainObject(localRaw);
  const hasRemote = isPlainObject(remoteRaw);
  if (!hasLocal && hasRemote) {
    return normalizeNotificationSettings(remoteRaw);
  }
  const localNorm = normalizeNotificationSettings(localRaw);
  if (!hasRemote) {
    return localNorm;
  }

  const remoteObj = remoteRaw as Record<string, unknown>;
  const combined: Record<string, unknown> = { ...localNorm };
  for (const key of [
    'enabled',
    'episodesEnabled',
    'includeFavorites',
    'episodeCheckIntervalMinutes',
    'updatesEnabled',
    'updateCheckIntervalMinutes',
  ] as const) {
    if (key in remoteObj && remoteObj[key] !== undefined) {
      combined[key] = remoteObj[key];
    }
  }
  return normalizeNotificationSettings(combined);
}

/**
 * Pure deterministic state merge between local storage and KuroTV_S pull deltas.
 * Enforces tombstone dominance, timeline monotonicity, continue-watching episode
 * non-regression, caught-up propagation, and scoped MAL credentials/settings merge.
 */
export function mergeLocalAndRemote(
  local: LocalStorageState,
  remote: RemotePullResponse,
  localDeletions?: Array<{ type: string; key: string; deletedAt?: number }>,
  localPendingMutations?: Record<string, unknown>,
  knownTombstones?: Array<{ type: string; key: string; deletedAt?: number }>
): MergeResult {
  const tombstoneMap = new Map<string, number>();

  for (const t of knownTombstones || []) {
    if (t?.type && t?.key) {
      tombstoneMap.set(`${t.type}:${t.key}`, t.deletedAt || 0);
      if (t.type === 'search_history') {
        tombstoneMap.set(
          `search_history:${t.key.trim().toLowerCase()}`,
          t.deletedAt || 0
        );
      }
    }
  }

  for (const t of remote.tombstones || []) {
    if (!t?.type || !t?.key) continue;
    const prev = tombstoneMap.get(`${t.type}:${t.key}`) || 0;
    const mergedTime = Math.max(prev, t.deletedAt || 0);
    tombstoneMap.set(`${t.type}:${t.key}`, mergedTime);
    if (t.type === 'search_history') {
      tombstoneMap.set(
        `search_history:${t.key.trim().toLowerCase()}`,
        mergedTime
      );
    }
  }

  for (const d of localDeletions || []) {
    if (!d?.type || !d?.key) continue;
    const time = d.deletedAt || Date.now();
    const existing = tombstoneMap.get(`${d.type}:${d.key}`) || 0;
    const mergedTime = Math.max(existing, time);
    tombstoneMap.set(`${d.type}:${d.key}`, mergedTime);
    if (d.type === 'search_history') {
      tombstoneMap.set(
        `search_history:${d.key.trim().toLowerCase()}`,
        mergedTime
      );
    }
  }

  let appliedDeletions = 0;
  let appliedUpserts = 0;

  // 1. Favorites
  const favMap = new Map<string, AnimeItem>();
  for (const item of local.favorites || []) {
    const tomb = tombstoneMap.get(`favorite:${item.id}`);
    if (tomb !== undefined && (item.updatedAt || 0) <= tomb) {
      appliedDeletions++;
    } else {
      favMap.set(item.id, { ...item });
    }
  }

  for (const item of remote.deltas?.favorites || []) {
    const tomb = tombstoneMap.get(`favorite:${item.id}`);
    if (tomb !== undefined && (item.updatedAt || 0) <= tomb) {
      continue;
    }
    const existing = favMap.get(item.id);
    if (!existing || (item.updatedAt || 0) >= (existing.updatedAt || 0)) {
      favMap.set(item.id, { ...item });
      appliedUpserts++;
    }
  }

  // 2. Continue Watching (timeline safeguard + non-regression + isCaughtUp)
  const cwMap = new Map<string, ContinueWatchingItem>();
  for (const item of local.continueWatching || []) {
    const tomb = tombstoneMap.get(`continue_watching:${item.animeId}`);
    if (tomb !== undefined && (item.updatedAt || 0) <= tomb) {
      appliedDeletions++;
    } else {
      cwMap.set(item.animeId, { ...item });
    }
  }

  for (const item of remote.deltas?.continueWatching || []) {
    const tomb = tombstoneMap.get(`continue_watching:${item.animeId}`);
    if (tomb !== undefined && (item.updatedAt || 0) <= tomb) {
      continue;
    }
    const existing = cwMap.get(item.animeId);
    if (!existing) {
      cwMap.set(item.animeId, { ...item });
      appliedUpserts++;
    } else {
      const localAhead = existing.episodeNumber > item.episodeNumber;
      const remoteAhead = item.episodeNumber > existing.episodeNumber;

      let merged: ContinueWatchingItem;
      if (localAhead) {
        merged = {
          ...item,
          ...existing,
          episodeNumber: existing.episodeNumber,
          episodeId: existing.episodeId,
          dataId: existing.dataId,
          serverId: existing.serverId,
          position: existing.position,
          percentage: existing.percentage,
          totalEpisodes: existing.totalEpisodes || item.totalEpisodes,
          isCaughtUp: existing.isCaughtUp,
          updatedAt: Math.max(existing.updatedAt || 0, item.updatedAt || 0),
        };
      } else if (remoteAhead) {
        merged = {
          ...existing,
          ...item,
          episodeNumber: item.episodeNumber,
          episodeId: item.episodeId,
          dataId: item.dataId,
          serverId: item.serverId,
          position: item.position,
          percentage: item.percentage,
          totalEpisodes: item.totalEpisodes || existing.totalEpisodes,
          isCaughtUp:
            item.isCaughtUp !== undefined
              ? item.isCaughtUp
              : existing.isCaughtUp,
          updatedAt: Math.max(existing.updatedAt || 0, item.updatedAt || 0),
        };
      } else {
        const base =
          (item.updatedAt || 0) >= (existing.updatedAt || 0)
            ? { ...existing, ...item }
            : { ...item, ...existing };

        merged = {
          ...base,
          position: Math.max(existing.position, item.position),
          percentage: Math.max(existing.percentage, item.percentage),
          isCaughtUp:
            item.isCaughtUp !== undefined
              ? item.isCaughtUp
              : existing.isCaughtUp,
          updatedAt: Math.max(existing.updatedAt || 0, item.updatedAt || 0),
        };
      }

      cwMap.set(item.animeId, merged);
      appliedUpserts++;
    }
  }

  // 3. Watch History
  const whMap = new Map<string, WatchHistoryItem>();
  for (const item of local.watchHistory || []) {
    const key = `${item.animeId}:${item.episodeNumber}`;
    const tomb = tombstoneMap.get(`watch_history:${key}`);
    if (tomb !== undefined && (item.updatedAt || 0) <= tomb) {
      appliedDeletions++;
    } else {
      whMap.set(key, { ...item });
    }
  }

  for (const item of remote.deltas?.watchHistory || []) {
    const key = `${item.animeId}:${item.episodeNumber}`;
    const tomb = tombstoneMap.get(`watch_history:${key}`);
    if (tomb !== undefined && (item.updatedAt || 0) <= tomb) {
      continue;
    }
    const existing = whMap.get(key);
    if (!existing || (item.updatedAt || 0) >= (existing.updatedAt || 0)) {
      whMap.set(key, {
        ...item,
        isCompleted: Boolean(existing?.isCompleted || item.isCompleted),
      });
      appliedUpserts++;
    }
  }

  // 4. Watch Progress
  const wpMap = new Map<string, WatchProgressItem>();
  for (const item of local.watchProgress || []) {
    const key = `${item.animeId}:${item.episodeNumber}`;
    const tomb = tombstoneMap.get(`watch_progress:${key}`);
    if (tomb !== undefined && (item.updatedAt || 0) <= tomb) {
      appliedDeletions++;
    } else {
      wpMap.set(key, { ...item });
    }
  }

  for (const item of remote.deltas?.watchProgress || []) {
    const key = `${item.animeId}:${item.episodeNumber}`;
    const tomb = tombstoneMap.get(`watch_progress:${key}`);
    if (tomb !== undefined && (item.updatedAt || 0) <= tomb) {
      continue;
    }
    const existing = wpMap.get(key);
    if (!existing) {
      wpMap.set(key, { ...item });
      appliedUpserts++;
    } else {
      const base =
        (item.updatedAt || 0) >= (existing.updatedAt || 0)
          ? { ...existing, ...item }
          : { ...item, ...existing };

      wpMap.set(key, {
        ...base,
        currentTime: Math.max(existing.currentTime, item.currentTime),
        percentage: Math.max(existing.percentage, item.percentage),
        isCompleted: Boolean(existing.isCompleted || item.isCompleted),
        updatedAt: Math.max(existing.updatedAt || 0, item.updatedAt || 0),
      });
      appliedUpserts++;
    }
  }

  // 5. Shared Settings (order: local -> remote -> localPendingMutations)
  const localShared = isPlainObject(local.sharedSettings) ? local.sharedSettings : undefined;
  const remoteShared = isPlainObject(remote.deltas?.sharedSettings)
    ? remote.deltas.sharedSettings
    : undefined;
  const pendingShared = isPlainObject(localPendingMutations?.sharedSettings)
    ? localPendingMutations.sharedSettings
    : {};

  const sharedSettings: Record<string, unknown> = {
    ...(localShared || {}),
    ...(remoteShared || {}),
    ...pendingShared,
  };

  if (
    'malSettings' in sharedSettings &&
    sharedSettings.malSettings !== undefined &&
    sharedSettings.malSettings !== null
  ) {
    sharedSettings.malSettings = normalizeMalSettings(sharedSettings.malSettings);
  }

  // themeSettings: merge local -> remote -> pending (never fabricate on legacy payloads)
  if (
    isPlainObject(localShared?.themeSettings) ||
    isPlainObject(remoteShared?.themeSettings) ||
    isPlainObject(pendingShared.themeSettings)
  ) {
    let mergedTheme: unknown = isPlainObject(localShared?.themeSettings)
      ? localShared.themeSettings
      : undefined;
    if (isPlainObject(remoteShared?.themeSettings)) {
      mergedTheme = isPlainObject(mergedTheme)
        ? mergeThemeSettings(mergedTheme, remoteShared.themeSettings)
        : normalizeThemeSettings(remoteShared.themeSettings);
    }
    if (isPlainObject(pendingShared.themeSettings)) {
      mergedTheme = isPlainObject(mergedTheme)
        ? mergeThemeSettings(mergedTheme, pendingShared.themeSettings)
        : normalizeThemeSettings(pendingShared.themeSettings);
    }
    sharedSettings.themeSettings = normalizeThemeSettings(mergedTheme);
  } else if ('themeSettings' in sharedSettings && !isPlainObject(sharedSettings.themeSettings)) {
    delete sharedSettings.themeSettings;
  }

  // notificationSettings: merge local -> remote -> pending (preserving `false`)
  if (
    isPlainObject(localShared?.notificationSettings) ||
    isPlainObject(remoteShared?.notificationSettings) ||
    isPlainObject(pendingShared.notificationSettings)
  ) {
    let mergedNotif: unknown = isPlainObject(localShared?.notificationSettings)
      ? localShared.notificationSettings
      : undefined;
    if (isPlainObject(remoteShared?.notificationSettings)) {
      mergedNotif = isPlainObject(mergedNotif)
        ? mergeNotificationSettings(mergedNotif, remoteShared.notificationSettings)
        : normalizeNotificationSettings(remoteShared.notificationSettings);
    }
    if (isPlainObject(pendingShared.notificationSettings)) {
      mergedNotif = isPlainObject(mergedNotif)
        ? mergeNotificationSettings(mergedNotif, pendingShared.notificationSettings)
        : normalizeNotificationSettings(pendingShared.notificationSettings);
    }
    sharedSettings.notificationSettings = normalizeNotificationSettings(mergedNotif);
  } else if (
    'notificationSettings' in sharedSettings &&
    !isPlainObject(sharedSettings.notificationSettings)
  ) {
    delete sharedSettings.notificationSettings;
  }

  // confirmSingleEpisodeDownload: normalize preserving `false` (never fabricate when absent)
  if (
    'confirmSingleEpisodeDownload' in sharedSettings &&
    sharedSettings.confirmSingleEpisodeDownload !== undefined
  ) {
    sharedSettings.confirmSingleEpisodeDownload = normalizeConfirmSingleEpisodeDownload(
      sharedSettings.confirmSingleEpisodeDownload
    );
  }

  // 6. Search History
  const searchHistoryMap = new Map<string, SearchHistoryItem>();
  for (const s of local.searchHistory || []) {
    const queryKey = s.query.trim().toLowerCase();
    const tomb =
      tombstoneMap.get(`search_history:${s.query}`) ??
      tombstoneMap.get(`search_history:${queryKey}`);
    if (tomb !== undefined && (s.timestamp || 0) <= tomb) {
      appliedDeletions++;
    } else {
      searchHistoryMap.set(queryKey, { ...s });
    }
  }

  for (const s of remote.deltas?.searchHistory || []) {
    const queryKey = s.query.trim().toLowerCase();
    const tomb =
      tombstoneMap.get(`search_history:${s.query}`) ??
      tombstoneMap.get(`search_history:${queryKey}`);
    if (tomb !== undefined && (s.timestamp || 0) <= tomb) {
      continue;
    }
    const existing = searchHistoryMap.get(queryKey);
    if (!existing || s.timestamp >= existing.timestamp) {
      searchHistoryMap.set(queryKey, { ...s });
      appliedUpserts++;
    }
  }

  // 7. Scoped MAL Auth Credentials (only `malAuth` + `'mal_auth'` tombstone)
  const malTombTimes = [
    tombstoneMap.get('mal_auth:default'),
    tombstoneMap.get('mal_auth:malAuth'),
    tombstoneMap.get('mal_auth:malauth'),
  ].filter((t): t is number => typeof t === 'number');
  const malAuthTomb =
    malTombTimes.length > 0 ? Math.max(...malTombTimes) : undefined;

  let mergedMalAuth = local.malAuth ? { ...local.malAuth } : null;
  if (
    mergedMalAuth &&
    malAuthTomb !== undefined &&
    (mergedMalAuth.updatedAt || 0) <= malAuthTomb
  ) {
    mergedMalAuth = null;
    appliedDeletions++;
  }

  const remoteMalAuth = remote.deltas?.malAuth ?? null;
  if (
    remoteMalAuth &&
    remoteMalAuth.accessToken &&
    remoteMalAuth.refreshToken
  ) {
    const superseded =
      malAuthTomb !== undefined &&
      (remoteMalAuth.updatedAt || 0) <= malAuthTomb;
    if (
      !superseded &&
      (!mergedMalAuth ||
        (remoteMalAuth.updatedAt || 0) >= (mergedMalAuth.updatedAt || 0))
    ) {
      mergedMalAuth = { ...remoteMalAuth };
      appliedUpserts++;
    }
  }

  return {
    state: {
      favorites: Array.from(favMap.values()).sort(
        (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
      ),
      continueWatching: Array.from(cwMap.values()).sort(
        (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
      ),
      watchHistory: Array.from(whMap.values()).sort(
        (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
      ),
      watchProgress: Array.from(wpMap.values()),
      sharedSettings,
      searchHistory: Array.from(searchHistoryMap.values()).sort(
        (a, b) => (b.timestamp || 0) - (a.timestamp || 0)
      ),
      ...(mergedMalAuth !== null ||
      local.malAuth !== undefined ||
      remote.deltas?.malAuth !== undefined ||
      malAuthTomb !== undefined
        ? { malAuth: mergedMalAuth }
        : {}),
    },
    appliedDeletions,
    appliedUpserts,
  };
}
