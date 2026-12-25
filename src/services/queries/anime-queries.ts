import {
  QueryClient,
  queryOptions,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  AnimeComment,
  AnimeCommentInfo,
  AnimeDetail,
  AnimeHomePage,
  AnimeItem,
  AniSkipResult,
  CommentScope,
  DirectVideoSource,
  Episode,
  SchedulePageData,
  SearchFilter,
} from '@/types';
import { AnimeWorldScraper, isCommentAuthError, scraperConfig } from '../scraper';
import type { SearchResult } from '../scraper/parsers/search.parser';
import {
  AppStorage,
  registerAnimeDetailFetcher,
  registerDomainSyncHandler,
} from '../storage';

export type AniSkipFetcher = (params: {
  malId: number;
  episodeNumber: number;
  episodeLength: number;
  signal?: AbortSignal;
}) => Promise<AniSkipResult[]>;

let aniSkipFetcher: AniSkipFetcher | null = null;
let scraperDomainInitialized = false;

export function registerAniSkipFetcher(fetcher: AniSkipFetcher): void {
  aniSkipFetcher = fetcher;
}

export function initScraperDomainSync(): void {
  if (scraperDomainInitialized) return;
  scraperDomainInitialized = true;

  registerDomainSyncHandler({
    setBaseUrl: (url: string) => scraperConfig.setBaseUrl(url),
    setTld: (tld: string) => scraperConfig.setTld(tld),
    getTld: () => scraperConfig.getTld(),
  });

  registerAnimeDetailFetcher((animeId: string) =>
    AnimeWorldScraper.getAnimeDetail(animeId)
  );

  const customDomain = AppStorage.getCustomDomain();
  if (customDomain) {
    scraperConfig.setBaseUrl(customDomain);
  } else {
    scraperConfig.setTld(AppStorage.getTld());
  }
}

initScraperDomainSync();

export const animeQueryKeys = {
  all: ['anime'] as const,
  home: () => [...animeQueryKeys.all, 'home'] as const,
  schedule: () => [...animeQueryKeys.all, 'schedule'] as const,
  latest: (page = 1) => [...animeQueryKeys.all, 'latest', page] as const,
  upcoming: (page = 1) => [...animeQueryKeys.all, 'upcoming', page] as const,
  detail: (id: string) => [...animeQueryKeys.all, 'detail', id] as const,
  comments: (
    animeId: string,
    scope: CommentScope,
    episodeCommentId?: string | null,
    episodeNumber?: number | null
  ) =>
    [
      ...animeQueryKeys.all,
      'comments',
      animeId,
      scope,
      scope === 'episode' ? (episodeCommentId || `ep-${episodeNumber ?? ''}`) : null,
    ] as const,
  search: (filter: SearchFilter | string) =>
    [...animeQueryKeys.all, 'search', filter] as const,
  video: (episodeDataId: string, serverId = '9') =>
    [...animeQueryKeys.all, 'video', episodeDataId, serverId] as const,
  aniskip: (malId?: number | null, episodeNumber?: number | null) =>
    [...animeQueryKeys.all, 'aniskip', malId ?? null, episodeNumber ?? null] as const,
};

export const homeQueryOptions = () =>
  queryOptions({
    queryKey: animeQueryKeys.home(),
    queryFn: async () => {
      try {
        const data = await AnimeWorldScraper.getHomePage();
        if (data) {
          AppStorage.saveHomeData(data);
        }
        return data;
      } catch (err) {
        const cached = AppStorage.getHomeData();
        if (cached) {
          return cached;
        }
        throw err;
      }
    },
    initialData: () => AppStorage.getHomeData() ?? undefined,
    initialDataUpdatedAt: 0,
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });

export const latestEpisodesQueryOptions = (page = 1) =>
  queryOptions({
    queryKey: animeQueryKeys.latest(page),
    queryFn: () => AnimeWorldScraper.getLatestEpisodes(page),
    staleTime: 5 * 60 * 1000,
    gcTime: 20 * 60 * 1000,
  });

export const upcomingAnimeQueryOptions = (page = 1) =>
  queryOptions({
    queryKey: animeQueryKeys.upcoming(page),
    queryFn: () => AnimeWorldScraper.getUpcoming(page),
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });

export const scheduleQueryOptions = () =>
  queryOptions({
    queryKey: animeQueryKeys.schedule(),
    queryFn: async () => {
      try {
        const data = await AnimeWorldScraper.getSchedule();
        if (data) {
          AppStorage.saveScheduleData(data);
        }
        return data;
      } catch (err) {
        const cached = AppStorage.getScheduleData();
        if (cached) {
          return cached;
        }
        throw err;
      }
    },
    initialData: () => AppStorage.getScheduleData() ?? undefined,
    initialDataUpdatedAt: 0,
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });

function mapItemToPlaceholderDetail(item: AnimeItem): AnimeDetail {
  return {
    id: item.id,
    title: item.title,
    thumbnail: item.thumbnail || '',
    banner: item.banner || item.thumbnail || '',
    synopsis: '',
    genres: item.genres || [],
    score: item.score,
    rating: item.score !== undefined ? String(item.score) : undefined,
    status: item.status,
    releaseYear: item.releaseYear,
    link: item.link || `/play/${item.id}`,
    episodes: [],
    servers: [],
  };
}

export const animeDetailQueryOptions = (id: string, client?: QueryClient) =>
  queryOptions({
    queryKey: animeQueryKeys.detail(id),
    queryFn: async () => {
      if (!id || !id.trim()) {
        throw new Error('ID anime non specificato');
      }
      return AnimeWorldScraper.getAnimeDetail(id);
    },
    placeholderData: (previousData) => {
      if (previousData) return previousData;
      if (!id) return undefined;

      if (client) {
        const homeData = client.getQueryData<AnimeHomePage>(animeQueryKeys.home());
        if (homeData) {
          const allHome = [
            ...(homeData.sliders || []),
            ...(homeData.all || []),
            ...(homeData.trending || []),
            ...(homeData.subITA || []),
            ...(homeData.dubbed || []),
            ...(homeData.ongoing || []),
            ...(homeData.newAdded || []),
            ...(homeData.upcoming || []),
            ...(homeData.topAnime || []).flat(),
          ];
          const match = allHome.find((item) => item.id === id);
          if (match) return mapItemToPlaceholderDetail(match);
        }
      }

      const cachedHome = AppStorage.getHomeData();
      if (cachedHome) {
        const allHome = [
          ...(cachedHome.sliders || []),
          ...(cachedHome.all || []),
          ...(cachedHome.trending || []),
          ...(cachedHome.subITA || []),
          ...(cachedHome.dubbed || []),
          ...(cachedHome.ongoing || []),
          ...(cachedHome.newAdded || []),
          ...(cachedHome.upcoming || []),
          ...(cachedHome.topAnime || []).flat(),
        ];
        const match = allHome.find((item) => item.id === id);
        if (match) return mapItemToPlaceholderDetail(match);
      }

      const fav = AppStorage.getFavorites().find((f) => f.id === id);
      if (fav) return mapItemToPlaceholderDetail(fav);

      const cw = AppStorage.getContinueWatching().find((c) => c.animeId === id);
      if (cw) {
        return {
          id: cw.animeId,
          title: cw.title,
          thumbnail: cw.thumbnail || '',
          banner: cw.thumbnail || '',
          synopsis: '',
          genres: [],
          link: `/play/${cw.animeId}`,
          episodes: [],
          servers: [],
        } as AnimeDetail;
      }

      return undefined;
    },
    enabled: Boolean(id && id.trim().length > 0),
    staleTime: 30 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: 2,
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 10000),
  });

export const animeSearchQueryOptions = (filter: SearchFilter | string) =>
  queryOptions({
    queryKey: animeQueryKeys.search(filter),
    queryFn: ({ signal }) => AnimeWorldScraper.searchAnime(filter, signal),
    staleTime: 5 * 60 * 1000,
  });

export const episodeVideoQueryOptions = (
  episode: Episode | null | undefined,
  serverId = '9'
) =>
  queryOptions({
    queryKey: animeQueryKeys.video(episode?.dataId || '', serverId),
    queryFn: () =>
      episode ? AnimeWorldScraper.resolveEpisodeVideo(episode, serverId) : null,
    enabled: Boolean(episode?.dataId),
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });

export const aniSkipQueryOptions = (
  malId?: number | null,
  episodeNumber?: number | null,
  episodeLength = 0,
  enabled = true
) =>
  queryOptions({
    queryKey: animeQueryKeys.aniskip(malId, episodeNumber),
    queryFn: ({ signal }) =>
      aniSkipFetcher &&
      malId &&
      malId > 0 &&
      episodeNumber !== undefined &&
      episodeNumber !== null
        ? aniSkipFetcher({
            malId,
            episodeNumber,
            episodeLength,
            signal,
          })
        : Promise.resolve([]),
    enabled: Boolean(
      enabled &&
        malId &&
        malId > 0 &&
        episodeNumber !== undefined &&
        episodeNumber !== null &&
        episodeNumber >= 0
    ),
    staleTime: 24 * 60 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
  });

export function useAnimeHome(): UseQueryResult<AnimeHomePage, Error> {
  return useQuery(homeQueryOptions());
}

export function useAnimeSchedule(): UseQueryResult<SchedulePageData, Error> {
  return useQuery(scheduleQueryOptions());
}

export function useAnimeLatest(page = 1): UseQueryResult<AnimeItem[], Error> {
  return useQuery(latestEpisodesQueryOptions(page));
}

export function useAnimeDetail(id: string): UseQueryResult<AnimeDetail, Error> {
  const client = useQueryClient();
  return useQuery(animeDetailQueryOptions(id, client));
}

export function resolveEpisodeCommentId(
  detail: AnimeDetail | null | undefined,
  episodeNumber?: number | null,
  preferredCommentId?: string | null
): string | undefined {
  const cleanPreferred = preferredCommentId?.trim();
  if (cleanPreferred) return cleanPreferred;
  if (!detail || typeof episodeNumber !== 'number') return undefined;

  const fromPrimary = detail.episodes?.find(
    (ep) => ep.number === episodeNumber && ep.commentId?.trim()
  );
  if (fromPrimary?.commentId?.trim()) return fromPrimary.commentId.trim();

  for (const srv of detail.servers || detail.serverList || []) {
    const match = srv.episodes?.find(
      (ep) => ep.number === episodeNumber && ep.commentId?.trim()
    );
    if (match?.commentId?.trim()) return match.commentId.trim();
  }

  return undefined;
}

export interface AnimeCommentsQueryParams {
  animeId: string;
  scope: CommentScope;
  episodeNumber?: number | null;
  episodeCommentId?: string | null;
  commentInfo?: AnimeCommentInfo | null;
  enabled?: boolean;
}

export const animeCommentsQueryOptions = (
  params: Omit<AnimeCommentsQueryParams, 'enabled'>,
  client?: QueryClient
) =>
  queryOptions({
    queryKey: animeQueryKeys.comments(
      params.animeId,
      params.scope,
      params.episodeCommentId,
      params.episodeNumber
    ),
    queryFn: async ({ signal }): Promise<AnimeComment[]> => {
      const { animeId, scope, episodeNumber } = params;
      if (!animeId || !animeId.trim()) {
        throw new Error('ID anime non specificato');
      }

      const fetchFreshDetail = async (): Promise<AnimeDetail> => {
        if (client) {
          return client.fetchQuery({
            ...animeDetailQueryOptions(animeId, client),
            staleTime: 0,
          });
        }
        return AnimeWorldScraper.getAnimeDetail(animeId);
      };

      const cachedDetail = client?.getQueryData<AnimeDetail>(
        animeQueryKeys.detail(animeId)
      );

      let effectiveCommentInfo = params.commentInfo ?? cachedDetail?.commentInfo ?? null;
      let effectiveEpisodeCommentId =
        scope === 'episode'
          ? resolveEpisodeCommentId(
              cachedDetail,
              episodeNumber,
              params.episodeCommentId
            )
          : undefined;

      // Lazy refresh if detail was loaded from placeholder/offline cache or fast-path player
      if (
        !effectiveCommentInfo?.token ||
        !effectiveCommentInfo.commentId ||
        (scope === 'episode' && !effectiveEpisodeCommentId)
      ) {
        const refreshed = await fetchFreshDetail();
        effectiveCommentInfo = refreshed.commentInfo ?? null;
        if (scope === 'episode') {
          effectiveEpisodeCommentId = resolveEpisodeCommentId(
            refreshed,
            episodeNumber,
            params.episodeCommentId
          );
        }
      }

      if (!effectiveCommentInfo?.token || !effectiveCommentInfo.commentId) {
        throw new Error('COMMENTI NON DISPONIBILI PER QUESTO ANIME.');
      }

      if (scope === 'episode' && !effectiveEpisodeCommentId) {
        throw new Error('ID COMMENTI EPISODIO NON DISPONIBILE.');
      }

      try {
        return await AnimeWorldScraper.getComments({
          commentInfo: effectiveCommentInfo,
          scope,
          episodeCommentId: effectiveEpisodeCommentId,
          signal,
        });
      } catch (err) {
        if (isCommentAuthError(err) && !signal?.aborted) {
          const refreshed = await fetchFreshDetail();
          const retryInfo = refreshed.commentInfo;
          const retryEpId =
            scope === 'episode'
              ? resolveEpisodeCommentId(
                  refreshed,
                  episodeNumber,
                  params.episodeCommentId
                )
              : undefined;

          if (!retryInfo?.token || !retryInfo.commentId) {
            throw err;
          }
          if (scope === 'episode' && !retryEpId) {
            throw new Error('ID COMMENTI EPISODIO NON DISPONIBILE.');
          }
          return AnimeWorldScraper.getComments({
            commentInfo: retryInfo,
            scope,
            episodeCommentId: retryEpId,
            signal,
          });
        }
        throw err;
      }
    },
    enabled: Boolean(params.animeId && params.animeId.trim().length > 0),
    staleTime: 2 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    retry: (failureCount, err) => !isCommentAuthError(err) && failureCount < 1,
  });

export function useAnimeComments(
  params: AnimeCommentsQueryParams
): UseQueryResult<AnimeComment[], Error> {
  const client = useQueryClient();
  const { enabled = true, ...queryParams } = params;
  return useQuery({
    ...animeCommentsQueryOptions(queryParams, client),
    enabled: Boolean(enabled && queryParams.animeId?.trim()),
  });
}

export function useAnimeSearch(
  filter: SearchFilter | string,
  options?: { enabled?: boolean }
): UseQueryResult<SearchResult, Error> {
  const hasFilter =
    typeof filter === 'string'
      ? filter.trim().length > 0
      : Boolean(
          (filter.query && filter.query.trim().length > 0) ||
            (filter.keyword && filter.keyword.trim().length > 0) ||
            (Array.isArray(filter.genres) && filter.genres.length > 0) ||
            (filter.genre !== undefined && filter.genre !== '') ||
            filter.year !== undefined ||
            (filter.type !== undefined && filter.type !== '') ||
            (filter.status !== undefined && filter.status !== '') ||
            (filter.dub !== undefined && filter.dub !== '') ||
            (filter.audio !== undefined && filter.audio !== '') ||
            (filter.season !== undefined && filter.season !== '') ||
            (filter.sort !== undefined && filter.sort !== '')
        );

  return useQuery({
    ...animeSearchQueryOptions(filter),
    enabled: options?.enabled ?? hasFilter,
  });
}

export function useEpisodeVideo(
  episode: Episode | null | undefined,
  serverId = '9',
  options?: { enabled?: boolean }
): UseQueryResult<DirectVideoSource | null, Error> {
  return useQuery({
    ...episodeVideoQueryOptions(episode, serverId),
    enabled: Boolean(options?.enabled !== false && episode?.dataId),
  });
}

export function useAniSkipTimes(params: {
  malId?: number | null;
  episodeNumber?: number | null;
  episodeLength?: number;
  enabled?: boolean;
}): UseQueryResult<AniSkipResult[], Error> {
  const { malId, episodeNumber, episodeLength = 0, enabled = true } = params;
  return useQuery(aniSkipQueryOptions(malId, episodeNumber, episodeLength, enabled));
}

export async function prefetchAnimeDetail(
  queryClient: QueryClient,
  id: string
): Promise<void> {
  if (!id) return;
  await queryClient.prefetchQuery(animeDetailQueryOptions(id, queryClient));
}

export async function prefetchEpisodeVideo(
  queryClient: QueryClient,
  episode: Episode,
  serverId = '9'
): Promise<void> {
  if (!episode?.dataId) return;
  await queryClient.prefetchQuery(episodeVideoQueryOptions(episode, serverId));
}
