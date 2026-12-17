import type { Episode } from '@/types';
import type { WatchProgressItem } from '@/services/storage';

export interface AnimePlayTarget {
  episode: Episode;
  resumePosition: number;
  hasStartedWatching: boolean;
}

function normalizeEpisodeToken(value?: string | null): string {
  if (!value) return '';
  return value.trim().replace(/^\/+|\/+$/g, '');
}

function extractEpisodeTokenFromReferer(referer?: string): string {
  if (!referer) return '';
  const cleaned = referer.split('?')[0].split('#')[0];
  const segments = cleaned.split('/').filter(Boolean);
  const playIndex = segments.findIndex((seg) => seg.toLowerCase() === 'play');
  if (playIndex >= 0 && segments[playIndex + 2]) {
    return normalizeEpisodeToken(segments[playIndex + 2]);
  }
  return normalizeEpisodeToken(segments[segments.length - 1] ?? '');
}

export function findEpisodeByDeepLinkToken(
  episodes: Episode[],
  rawToken?: string
): Episode | undefined {
  const token = normalizeEpisodeToken(rawToken);
  if (!token || episodes.length === 0) return undefined;

  const tokenLower = token.toLowerCase();

  // 1. Exact token match across episode identifiers and server entries
  const exactMatch = episodes.find((episode) => {
    const candidates = [
      normalizeEpisodeToken(episode.id),
      normalizeEpisodeToken(episode.dataId),
      extractEpisodeTokenFromReferer(episode.referer),
    ];

    if (episode.servers) {
      for (const srv of episode.servers) {
        candidates.push(normalizeEpisodeToken(srv.id));
        candidates.push(normalizeEpisodeToken(srv.dataId));
        candidates.push(extractEpisodeTokenFromReferer(srv.referer));
      }
    }

    return candidates.some((candidate) => candidate && candidate === token);
  });
  if (exactMatch) return exactMatch;

  // 2. Case-insensitive match
  const caseInsensitiveMatch = episodes.find((episode) => {
    const candidates = [
      normalizeEpisodeToken(episode.id),
      normalizeEpisodeToken(episode.dataId),
      extractEpisodeTokenFromReferer(episode.referer),
    ];

    if (episode.servers) {
      for (const srv of episode.servers) {
        candidates.push(normalizeEpisodeToken(srv.id));
        candidates.push(normalizeEpisodeToken(srv.dataId));
        candidates.push(extractEpisodeTokenFromReferer(srv.referer));
      }
    }

    return candidates.some(
      (candidate) => candidate && candidate.toLowerCase() === tokenLower
    );
  });
  if (caseInsensitiveMatch) return caseInsensitiveMatch;

  // 3. Fallback if token encodes an explicit episode number (e.g. "12" or "ep-12")
  const numericMatch = token.match(/^(?:ep[-_]?)?(\d+)$/i);
  if (numericMatch) {
    const episodeNumber = Number.parseInt(numericMatch[1], 10);
    if (Number.isFinite(episodeNumber)) {
      return episodes.find((episode) => episode.number === episodeNumber);
    }
  }

  return undefined;
}

export function resolveAnimePlayTarget(
  episodes: Episode[],
  progressList: Array<WatchProgressItem | undefined>,
  latestProgress?: WatchProgressItem | null
): AnimePlayTarget | null {
  if (!episodes || episodes.length === 0) {
    return null;
  }

  const latestCompleted =
    Boolean(latestProgress) &&
    (latestProgress?.isCompleted ||
      (typeof latestProgress?.duration === 'number' &&
        latestProgress.duration > 0 &&
        latestProgress.currentTime / latestProgress.duration >= 0.9));

  const lastWatchedIdx = latestProgress
    ? episodes.findIndex((ep) => ep.number === latestProgress.episodeNumber)
    : -1;

  if (lastWatchedIdx !== -1 && latestProgress) {
    const watchedEp = episodes[lastWatchedIdx];
    const hasNext = lastWatchedIdx < episodes.length - 1;

    if (latestCompleted && hasNext) {
      return {
        episode: episodes[lastWatchedIdx + 1],
        resumePosition: 0,
        hasStartedWatching: false,
      };
    }

    return {
      episode: watchedEp,
      resumePosition: latestCompleted ? 0 : Math.max(0, latestProgress.currentTime),
      hasStartedWatching: !latestCompleted && latestProgress.currentTime > 0,
    };
  }

  const maxStartedIdx = progressList.reduce(
    (bestIdx, progress, idx) =>
      progress && progress.currentTime > 0 ? idx : bestIdx,
    -1
  );

  if (maxStartedIdx !== -1) {
    const progress = progressList[maxStartedIdx];
    const isCompleted =
      Boolean(progress) &&
      (Boolean(progress?.isCompleted) ||
        (typeof progress?.duration === 'number' &&
          progress.duration > 0 &&
          (progress.currentTime ?? 0) / progress.duration >= 0.9));
    const hasNext = maxStartedIdx < episodes.length - 1;

    if (isCompleted && hasNext) {
      return {
        episode: episodes[maxStartedIdx + 1],
        resumePosition: 0,
        hasStartedWatching: false,
      };
    }

    return {
      episode: episodes[maxStartedIdx],
      resumePosition: isCompleted ? 0 : Math.max(0, progress?.currentTime ?? 0),
      hasStartedWatching: !isCompleted && (progress?.currentTime ?? 0) > 0,
    };
  }

  return {
    episode: episodes[0],
    resumePosition: 0,
    hasStartedWatching: false,
  };
}
