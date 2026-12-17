import type { AnimeDetail, AnimeItem } from '@/types';
import { AppStorage } from './app-storage';

const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

export type AnimeDetailFetcher = (animeId: string) => Promise<AnimeDetail | null>;

let detailFetcher: AnimeDetailFetcher | null = null;

/**
 * Registers the scraper's getAnimeDetail function (called by Phase 3 scraper module)
 * to keep storage free of circular dependencies.
 */
export function registerAnimeDetailFetcher(fetcher: AnimeDetailFetcher): void {
  detailFetcher = fetcher;
}

/**
 * 1. Controllo passivo istantaneo sui dati recenti della Home (a costo di rete zero).
 */
export async function syncCaughtUpWithHomeList(
  recentItems: AnimeItem[],
  fetcher: AnimeDetailFetcher | null = detailFetcher
): Promise<boolean> {
  if (!recentItems || recentItems.length === 0 || !fetcher) return false;

  const continueList = AppStorage.getContinueWatching();
  const caughtUpItems = continueList.filter((item) => item.isCaughtUp);
  if (caughtUpItems.length === 0) return false;

  let anyUpdated = false;

  for (const item of caughtUpItems) {
    const match = recentItems.find(
      (r) =>
        r.id === item.animeId ||
        (r.title && item.title && r.title.toLowerCase().trim() === item.title.toLowerCase().trim())
    );

    if (match && match.badge) {
      const numMatch = match.badge.match(/(\d+)/);
      if (numMatch && numMatch[1]) {
        const epNum = parseInt(numMatch[1], 10);
        if (epNum > item.episodeNumber) {
          try {
            const detail = await fetcher(item.animeId);
            if (detail?.episodes && detail.episodes.length > 0) {
              const newEp =
                detail.episodes.find((e) => e.number === epNum) ||
                detail.episodes.find((e) => e.number > item.episodeNumber);
              if (newEp) {
                const updated = AppStorage.updateContinueWatchingEpisode(
                  item.animeId,
                  { id: newEp.id, number: newEp.number, dataId: newEp.dataId },
                  detail.totalEpisodes
                );
                if (updated) anyUpdated = true;
              }
            }
          } catch (err) {
            console.warn('[continue-watching-sync] Errore sync da Home list:', err);
          }
        }
      }
    }
  }

  return anyUpdated;
}

/**
 * 2. Controllo remoto periodico (Ibrido Smart ogni 4 ore o forzato al refresh).
 */
export async function syncCaughtUpWithRemote(
  force = false,
  fetcher: AnimeDetailFetcher | null = detailFetcher
): Promise<boolean> {
  if (!fetcher) return false;
  const continueList = AppStorage.getContinueWatching();
  const caughtUpItems = continueList.filter((item) => item.isCaughtUp);
  if (caughtUpItems.length === 0) return false;

  const now = Date.now();
  const dueItems = caughtUpItems.filter(
    (item) => force || !item.lastCheckedAt || now - item.lastCheckedAt >= FOUR_HOURS_MS
  );

  if (dueItems.length === 0) return false;

  let anyUpdated = false;

  const results = await Promise.allSettled(
    dueItems.map(async (item) => {
      try {
        const detail = await fetcher(item.animeId);
        if (!detail) {
          AppStorage.markContinueWatchingChecked(item.animeId);
          return false;
        }

        const episodes = detail.episodes || [];
        const nextEp = episodes.find((e) => e.number > item.episodeNumber);

        if (nextEp) {
          AppStorage.updateContinueWatchingEpisode(
            item.animeId,
            { id: nextEp.id, number: nextEp.number, dataId: nextEp.dataId },
            detail.totalEpisodes
          );
          return true;
        }

        const statusStr = (detail.status || detail.state || '').toLowerCase();
        const totalStr = String(detail.totalEpisodes || '').trim();
        const isStillOngoing =
          totalStr.includes('?') || statusStr.includes('in corso') || statusStr.includes('ongoing');

        if (!isStillOngoing && totalStr && !totalStr.includes('?')) {
          const totalNum = parseInt(totalStr, 10);
          if (!isNaN(totalNum) && item.episodeNumber >= totalNum) {
            AppStorage.removeContinueWatching(item.animeId);
            return true;
          }
        }

        if (detail.totalEpisodes && detail.totalEpisodes !== item.totalEpisodes) {
          AppStorage.updateContinueWatchingEpisode(
            item.animeId,
            { id: item.episodeId, number: item.episodeNumber, dataId: item.dataId },
            detail.totalEpisodes
          );
          return true;
        }

        AppStorage.markContinueWatchingChecked(item.animeId);
        return false;
      } catch (err) {
        console.warn(`[continue-watching-sync] Errore check per ${item.title}:`, err);
        return false;
      }
    })
  );

  for (const res of results) {
    if (res.status === 'fulfilled' && res.value === true) {
      anyUpdated = true;
    }
  }

  return anyUpdated;
}
