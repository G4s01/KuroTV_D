import { sanitizeTitleForSearch } from '@/services/scraper/utils';
import { AppStorage } from '@/services/storage/app-storage';
import type { AnimeItem } from '@/types';

const TMDB_API_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';
const CACHE_STORAGE_KEY = 'tmdb.backdrops.v1';
const CACHE_HIT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_MISS_TTL_MS = 6 * 60 * 60 * 1000;
const ANIMATION_GENRE_ID = 16;
const MAX_PERSISTED_ENTRIES = 120;

export interface TmdbBackdropResult {
  tmdbId: number;
  mediaType: 'tv' | 'movie';
  backdropPath: string;
  backdropUrl: string;
  thumbUrl: string;
}

interface TmdbCacheEntry {
  result: TmdbBackdropResult | null;
  expiresAt: number;
}

interface TmdbSearchCandidate {
  id?: number;
  media_type?: string;
  name?: string;
  title?: string;
  original_name?: string;
  original_title?: string;
  backdrop_path?: string | null;
  genre_ids?: number[];
  popularity?: number;
  vote_count?: number;
  origin_country?: string[];
  original_language?: string;
}

interface TmdbSearchResponse {
  results?: TmdbSearchCandidate[];
}

export interface TmdbFetchOptions {
  token?: string;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
}

const memoryCache = new Map<string, TmdbCacheEntry>();
let storageLoaded = false;

export function getTmdbReadToken(): string {
  const viteToken = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  )?.env?.VITE_TMDB_READ_TOKEN?.trim();
  if (viteToken) return viteToken;

  if (typeof process !== 'undefined' && process.env?.VITE_TMDB_READ_TOKEN) {
    return process.env.VITE_TMDB_READ_TOKEN.trim();
  }
  return '';
}

export function hasTmdbReadToken(): boolean {
  return getTmdbReadToken().length > 0;
}

export function buildTmdbBackdropUrl(
  backdropPath: string,
  size: 'w780' | 'w1280' | 'original' = 'w1280'
): string {
  const clean = backdropPath.trim();
  if (!clean) return '';
  const normalized = clean.startsWith('/') ? clean : `/${clean}`;
  return `${TMDB_IMAGE_BASE}/${size}${normalized}`;
}

export function buildTmdbSearchQueries(rawTitle: string): string[] {
  const primary = sanitizeTitleForSearch(rawTitle);
  if (!primary) return [];

  const candidates: string[] = [primary];

  const strippedSeason = primary
    .replace(
      /\s*(?:[-:]\s*)?(?:\d+(?:st|nd|rd|th)\s+Season|Season\s+\d+|Stagione\s+\d+|Cour\s+\d+|Part(?:e)?\s+\d+|S\d+|II+|IV|V)\s*$/i,
      ''
    )
    .replace(/\s+\d+$/, '')
    .trim();

  if (strippedSeason && strippedSeason.length >= 2 && strippedSeason !== primary) {
    candidates.push(strippedSeason);
  }

  return Array.from(new Set(candidates));
}

function loadCacheFromStorage(): void {
  if (storageLoaded) return;
  storageLoaded = true;
  try {
    const raw = AppStorage.getObject<Record<string, TmdbCacheEntry>>(CACHE_STORAGE_KEY);
    if (!raw || typeof raw !== 'object') return;
    const now = Date.now();
    for (const [key, entry] of Object.entries(raw)) {
      if (entry && typeof entry.expiresAt === 'number' && entry.expiresAt > now) {
        memoryCache.set(key, entry);
      }
    }
  } catch {
    // Ignore storage read errors safely
  }
}

function persistCacheToStorage(): void {
  try {
    const now = Date.now();
    const validEntries = Array.from(memoryCache.entries())
      .filter(([, entry]) => entry.expiresAt > now)
      .slice(-MAX_PERSISTED_ENTRIES);
    const payload: Record<string, TmdbCacheEntry> = {};
    for (const [key, entry] of validEntries) {
      payload[key] = entry;
    }
    AppStorage.setObject(CACHE_STORAGE_KEY, payload);
  } catch {
    // Ignore storage write errors safely
  }
}

export function clearTmdbBackdropCache(): void {
  memoryCache.clear();
  storageLoaded = true;
  try {
    AppStorage.remove(CACHE_STORAGE_KEY);
  } catch {
    // Ignore storage errors safely
  }
}

function scoreCandidate(candidate: TmdbSearchCandidate, query: string): number {
  const normalizedQuery = query.toLowerCase();
  const names = [
    candidate.name,
    candidate.title,
    candidate.original_name,
    candidate.original_title,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());

  let score = 0;

  if (Array.isArray(candidate.genre_ids) && candidate.genre_ids.includes(ANIMATION_GENRE_ID)) {
    score += 100;
  }
  if (candidate.original_language === 'ja' || candidate.origin_country?.includes('JP')) {
    score += 35;
  }
  if (candidate.media_type === 'tv') {
    score += 15;
  }
  if (names.some((name) => name === normalizedQuery)) {
    score += 60;
  } else if (names.some((name) => name.includes(normalizedQuery) || normalizedQuery.includes(name))) {
    score += 25;
  }

  const pop = typeof candidate.popularity === 'number' && Number.isFinite(candidate.popularity)
    ? candidate.popularity
    : 0;
  score += Math.min(30, pop * 0.2);

  return score;
}

export function pickBestTmdbBackdrop(
  results: TmdbSearchCandidate[] | undefined,
  query: string
): TmdbBackdropResult | null {
  if (!Array.isArray(results) || results.length === 0) return null;

  const eligible = results.filter(
    (item): item is TmdbSearchCandidate & { id: number; backdrop_path: string; media_type: 'tv' | 'movie' } =>
      typeof item.id === 'number' &&
      item.id > 0 &&
      (item.media_type === 'tv' || item.media_type === 'movie') &&
      typeof item.backdrop_path === 'string' &&
      item.backdrop_path.trim().length > 0
  );

  if (eligible.length === 0) return null;

  eligible.sort((a, b) => scoreCandidate(b, query) - scoreCandidate(a, query));
  const best = eligible[0];

  return {
    tmdbId: best.id,
    mediaType: best.media_type,
    backdropPath: best.backdrop_path,
    backdropUrl: buildTmdbBackdropUrl(best.backdrop_path, 'w1280'),
    thumbUrl: buildTmdbBackdropUrl(best.backdrop_path, 'w780'),
  };
}

export async function fetchTmdbBackdropByTitle(
  rawTitle: string,
  options?: TmdbFetchOptions
): Promise<TmdbBackdropResult | null> {
  const token = (options?.token ?? getTmdbReadToken()).trim();
  if (!token) return null;

  const queries = buildTmdbSearchQueries(rawTitle);
  if (queries.length === 0) return null;

  const cacheKey = queries[0].toLowerCase();
  loadCacheFromStorage();

  const cached = memoryCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  const fetchImpl = options?.fetcher ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!fetchImpl) return null;

  let resolved: TmdbBackdropResult | null = null;
  let hadNetworkFailure = false;

  for (const query of queries) {
    try {
      const url = `${TMDB_API_BASE}/search/multi?query=${encodeURIComponent(query)}&language=it-IT&include_adult=false`;
      const response = await fetchImpl(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        signal: options?.signal,
      });

      if (!response.ok) {
        hadNetworkFailure = true;
        break;
      }

      const data = (await response.json()) as TmdbSearchResponse;
      resolved = pickBestTmdbBackdrop(data?.results, query);
      if (resolved) break;
    } catch {
      hadNetworkFailure = true;
      break;
    }
  }

  if (!hadNetworkFailure) {
    memoryCache.set(cacheKey, {
      result: resolved,
      expiresAt: Date.now() + (resolved ? CACHE_HIT_TTL_MS : CACHE_MISS_TTL_MS),
    });
    persistCacheToStorage();
  }

  return resolved;
}

export async function fetchRecommendedTmdbBackdrops(
  items: AnimeItem[],
  options?: TmdbFetchOptions
): Promise<Record<string, TmdbBackdropResult>> {
  const token = (options?.token ?? getTmdbReadToken()).trim();
  if (!token || items.length === 0) return {};

  const entries = await Promise.all(
    items.map(async (item) => {
      if (!item?.id || !item?.title) return null;
      const backdrop = await fetchTmdbBackdropByTitle(item.title, {
        ...options,
        token,
      });
      if (!backdrop) return null;
      return [item.id, backdrop] as const;
    })
  );

  const map: Record<string, TmdbBackdropResult> = {};
  for (const entry of entries) {
    if (entry) {
      map[entry[0]] = entry[1];
    }
  }
  return map;
}
