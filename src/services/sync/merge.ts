import {
  normalizeMalSettings,
  type AnimeItem,
  type ContinueWatchingItem,
  type LocalStorageState,
  type MergeResult,
  type RemotePullResponse,
  type SearchHistoryItem,
  type WatchHistoryItem,
  type WatchProgressItem,
} from './types';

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

  // 5. Shared Settings
  const pendingShared =
    localPendingMutations?.sharedSettings &&
    typeof localPendingMutations.sharedSettings === 'object' &&
    !Array.isArray(localPendingMutations.sharedSettings)
      ? (localPendingMutations.sharedSettings as Record<string, unknown>)
      : {};

  const sharedSettings: Record<string, unknown> = {
    ...local.sharedSettings,
    ...(remote.deltas?.sharedSettings || {}),
    ...pendingShared,
  };

  if (
    'malSettings' in sharedSettings &&
    sharedSettings.malSettings !== undefined &&
    sharedSettings.malSettings !== null
  ) {
    sharedSettings.malSettings = normalizeMalSettings(sharedSettings.malSettings);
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
