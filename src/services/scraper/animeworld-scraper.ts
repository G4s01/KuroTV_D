import type {
  AnimeComment,
  AnimeDetail,
  AnimeHomePage,
  AnimeItem,
  DirectVideoSource,
  Episode,
  EpisodeInfoApiResponse,
  FetchCommentsParams,
  SchedulePageData,
  ScraperConfig,
  SearchFilter,
} from '@/types';
import { scraperConfig } from './config';
import { defaultHttpClient, HttpClient } from './http-client';
import { CommentAuthError, parseCommentsHtml } from './parsers/comments.parser';
import { parseDetailPage } from './parsers/detail.parser';
import { parseHomePage } from './parsers/home.parser';
import { parseSchedulePage } from './parsers/schedule.parser';
import { buildFilterQuery, parseSearchPage, type SearchResult } from './parsers/search.parser';
import { resolveVideoSource } from './parsers/video.parser';
import { resolveUrl } from './utils';

export type MalMappingRecorder = (detail: AnimeDetail) => void;
let malMappingRecorder: MalMappingRecorder | null = null;

/**
 * Registers a passive MAL ID mapping callback (connected by Phase 8 MAL module).
 */
export function registerMalMappingRecorder(recorder: MalMappingRecorder): void {
  malMappingRecorder = recorder;
}

export class AnimeWorldScraperService {
  private httpClient: HttpClient;

  constructor(client: HttpClient = defaultHttpClient) {
    this.httpClient = client;
  }

  public getHttpClient(): HttpClient {
    return this.httpClient;
  }

  public setTld(tld: string): void {
    scraperConfig.setTld(tld);
  }

  public getTld(): string {
    return scraperConfig.getTld();
  }

  public setBaseUrl(url: string): void {
    scraperConfig.setBaseUrl(url);
  }

  public getBaseUrl(): string {
    return scraperConfig.getBaseUrl();
  }

  public getConfig(): ScraperConfig {
    return scraperConfig.getConfig();
  }

  public async getHomePage(): Promise<AnimeHomePage> {
    const endpoints = scraperConfig.getEndpoints();
    const html = await this.httpClient.getPage(endpoints.sitePrefixNoS);
    return parseHomePage(html, endpoints.sitePrefixNoS);
  }

  public async getLatestEpisodes(page = 1): Promise<AnimeItem[]> {
    const endpoints = scraperConfig.getEndpoints();
    const url = `${endpoints.last}${page}`;
    const html = await this.httpClient.getPage(url);
    return parseSearchPage(html, endpoints.sitePrefixNoS).items;
  }

  public async getUpcoming(page = 1): Promise<AnimeItem[]> {
    const endpoints = scraperConfig.getEndpoints();
    const url = `${endpoints.sitePrefixNoS}/upcoming${page > 1 ? `?page=${page}` : ''}`;
    const html = await this.httpClient.getPage(url);
    return parseSearchPage(html, endpoints.sitePrefixNoS).items;
  }

  public async getSchedule(): Promise<SchedulePageData> {
    const endpoints = scraperConfig.getEndpoints();
    const url = endpoints.schedule || `${endpoints.sitePrefixNoS}/schedule`;
    const html = await this.httpClient.getPage(url);
    return parseSchedulePage(html, endpoints.sitePrefixNoS);
  }

  public async searchAnime(
    filter: SearchFilter | string,
    signal?: AbortSignal,
    page?: number
  ): Promise<SearchResult> {
    const endpoints = scraperConfig.getEndpoints();
    let url = '';

    if (typeof filter === 'string') {
      // AnimeWorld's /search endpoint hard-caps results at 40 items (paginationMaxPage=1),
      // while /filter?keyword=... returns the same ordering with full multi-page pagination.
      const effectiveFilter: SearchFilter = {
        query: filter.trim(),
        ...(page && page > 1 ? { page } : {}),
      };
      const queryParams = buildFilterQuery(effectiveFilter);
      url = `${endpoints.filter}${queryParams}`;
    } else {
      const effectiveFilter: SearchFilter =
        page && page > 1 && !filter.page ? { ...filter, page } : filter;
      const queryParams = buildFilterQuery(effectiveFilter);
      url = `${endpoints.filter}${queryParams}`;
    }

    const html = await this.httpClient.getPage(url, undefined, signal);
    return parseSearchPage(html, endpoints.sitePrefixNoS);
  }

  public async getAnimeDetail(animeIdOrUrl: string): Promise<AnimeDetail> {
    if (!animeIdOrUrl || !animeIdOrUrl.trim()) {
      throw new Error('[AnimeWorldScraper] getAnimeDetail: animeIdOrUrl is required');
    }

    const endpoints = scraperConfig.getEndpoints();
    let targetUrl = animeIdOrUrl.trim();

    if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://')) {
      let cleanPath = targetUrl;
      if (!cleanPath.startsWith('/')) {
        cleanPath = cleanPath.startsWith('play/')
          ? `/${cleanPath}`
          : `/play/${cleanPath}`;
      }
      targetUrl = resolveUrl(cleanPath, endpoints.sitePrefixNoS);
    }

    const response = await this.httpClient.get<string>(targetUrl, {
      responseType: 'text',
    });
    const html = response.data;
    const effectiveUrl = response.finalUrl || targetUrl;
    const detail = parseDetailPage(html, targetUrl, endpoints.sitePrefixNoS);
    if (!detail) {
      throw new Error(`[AnimeWorldScraper] Failed to parse anime detail from: ${targetUrl}`);
    }
    // Keep resolved mirror URL (e.g. .so -> .ac) so CSRF POSTs for comments hit the right origin
    if (detail.commentInfo && effectiveUrl) {
      detail.commentInfo.referer = effectiveUrl;
    }

    if (
      malMappingRecorder &&
      typeof detail.malId === 'number' &&
      Number.isFinite(detail.malId) &&
      detail.malId > 0
    ) {
      try {
        malMappingRecorder(detail);
      } catch {
        // Non-blocking passive mapping cache update
      }
    }

    return detail;
  }

  public async getComments(params: FetchCommentsParams): Promise<AnimeComment[]> {
    const { commentInfo, scope, episodeCommentId, signal } = params;
    const cleanToken = commentInfo?.token?.trim() || '';
    const cleanAnimeCommentId = commentInfo?.commentId?.trim() || '';
    const cleanEpisodeCommentId = episodeCommentId?.trim() || '';

    if (!cleanToken || !cleanAnimeCommentId) {
      throw new CommentAuthError('Token o ID commenti anime mancante.');
    }
    if (scope === 'episode' && !cleanEpisodeCommentId) {
      throw new Error(
        '[AnimeWorldScraper] getComments: episodeCommentId is required for episode scope'
      );
    }

    const endpoints = scraperConfig.getEndpoints();
    let origin = endpoints.sitePrefixNoS;
    if (commentInfo.referer) {
      try {
        const parsed = new URL(commentInfo.referer);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          origin = parsed.origin;
        }
      } catch {
        // Fallback to configured site origin
      }
    }

    const pathSegments = [encodeURIComponent(cleanAnimeCommentId)];
    if (scope === 'episode') {
      pathSegments.push(encodeURIComponent(cleanEpisodeCommentId));
    }

    const url = `${origin}/api/comments/anime/get/${pathSegments.join('/')}`;
    const referer = commentInfo.referer || `${origin}/`;

    let res;
    try {
      res = await this.httpClient.post<string>(url, '', {
        responseType: 'text',
        signal,
        headers: {
          'CSRF-Token': cleanToken,
          'X-Requested-With': 'XMLHttpRequest',
          'Content-Type': 'application/x-www-form-urlencoded',
          Referer: referer,
          Origin: origin,
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/\bHTTP\s+(401|403|419)\b/i.test(msg)) {
        throw new CommentAuthError(`Errore autorizzazione commenti (${msg})`);
      }
      throw err;
    }

    return parseCommentsHtml(res.data, origin);
  }

  public async resolveEpisodeVideo(
    episode: Episode,
    preferredServerId = '9'
  ): Promise<DirectVideoSource | null> {
    try {
      const candidateServers: {
        serverId: string;
        dataId: string;
        referer?: string;
      }[] = [];

      if (episode.servers && episode.servers.length > 0) {
        const preferred = episode.servers.find((s) => s.id === preferredServerId);
        if (preferred?.dataId) {
          candidateServers.push({
            serverId: preferred.id,
            dataId: preferred.dataId,
            referer: preferred.referer || episode.referer,
          });
        }
        for (const s of episode.servers) {
          if (s.id !== preferredServerId && s.dataId) {
            candidateServers.push({
              serverId: s.id,
              dataId: s.dataId,
              referer: s.referer || episode.referer,
            });
          }
        }
      }

      if (candidateServers.length === 0 && episode.dataId) {
        candidateServers.push({
          serverId: preferredServerId,
          dataId: episode.dataId,
          referer: episode.referer,
        });
      }

      if (candidateServers.length === 0) {
        console.warn('[AnimeWorldScraper] Episode missing dataId for video resolution');
        return null;
      }

      const endpoints = scraperConfig.getEndpoints();

      for (const candidate of candidateServers) {
        try {
          const apiUrl = `${endpoints.apiEpisode}${candidate.dataId}`;
          const res = await this.httpClient.get<EpisodeInfoApiResponse>(apiUrl, {
            headers: {
              'X-Requested-With': 'XMLHttpRequest',
              Referer: candidate.referer || endpoints.sitePrefixS,
            },
          });

          const data = res.data;
          if (data?.grabber) {
            const candidateEpisode: Episode = {
              ...episode,
              dataId: candidate.dataId,
              referer: candidate.referer || episode.referer,
            };

            const source = await resolveVideoSource(
              data.grabber,
              candidate.serverId,
              candidateEpisode,
              this.httpClient
            );

            if (source?.url) {
              return source;
            }
          }
        } catch (candidateError) {
          console.warn(
            `[AnimeWorldScraper] Video resolution failed for server ${candidate.serverId}:`,
            candidateError
          );
        }
      }

      return null;
    } catch (error) {
      console.warn('[AnimeWorldScraper] resolveEpisodeVideo error:', error);
      return null;
    }
  }

  public async getRandomAnime(): Promise<string> {
    try {
      const endpoints = scraperConfig.getEndpoints();
      const res = await this.httpClient.get<string>(endpoints.random, {
        maxRedirects: 0,
        validateStatus: (s) => s >= 200 && s < 400,
      });

      const location = res.headers['location'];
      if (location) {
        return resolveUrl(location, endpoints.sitePrefixNoS);
      }
      return endpoints.sitePrefixNoS;
    } catch (error) {
      console.warn('[AnimeWorldScraper] getRandomAnime error:', error);
      return scraperConfig.getBaseUrl();
    }
  }
}

export const AnimeWorldScraper = new AnimeWorldScraperService();
