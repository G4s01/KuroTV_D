import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/components';
import { VideoPlayerView } from '@/components/player';
import { SettingsHubView, SourceSettingsView } from '@/components/settings';
import { CURRENT_CHANGELOG } from '@/constants/changelog';
import { useResponsiveLayout, computeResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { RouterProvider, useRouter } from '@/router';
import {
  DownloadService,
  type DownloadTransport,
} from '@/services/downloads';
import { registerLocalEpisodeResolver } from '@/services/player';
import { initScraperDomainSync } from '@/services/queries';
import {
  MAL_API_BASE_URL,
  MAL_LOOPBACK_REDIRECT_URI,
  MAL_OAUTH_TOKEN_URL,
  MalApiError,
  MalAuthService,
  MalClient,
  MalHttpTransportError,
  getMalListCache,
  saveMalListCache,
  setStoredMalClientId,
  type MalHttpRequestConfig,
  type MalHttpTransport,
} from '@/services/mal';
import { AnimeWorldScraper } from '@/services/scraper';
import {
  AppStorage,
  DEFAULT_PLAYER_TAP_DELAY_MS,
  StorageKeys,
  desktopStorageAdapter,
} from '@/services/storage';
import {
  KuroSyncClient,
  KuroSyncHttpError,
  SyncManager,
  mergeLocalAndRemote,
  resetDeviceMetadataCacheForTesting,
} from '@/services/sync';
import { ThemeProvider } from '@/theme';
import type { AnimeDetail, Episode } from '@/types';

const REPO_ROOT = path.resolve(__dirname, '..');

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <RouterProvider>{ui}</RouterProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

function collectFiles(dir: string, exts: string[]): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        entry.name === 'node_modules' ||
        entry.name === 'target' ||
        entry.name === 'dist' ||
        entry.name === 'gen'
      ) {
        continue;
      }
      results.push(...collectFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function makeDetail(id = 'frieren'): AnimeDetail {
  const episodes: Episode[] = [
    {
      id: `${id}-ep-1`,
      number: 1,
      title: 'Episodio 1',
      dataId: 'ep-tok-1',
      servers: [
        { id: '9', name: 'AnimeWorld Server', dataId: 'srv-9-1' },
        { id: '6', name: 'StreamTape Alt', dataId: 'srv-6-1' },
      ],
    },
    {
      id: `${id}-ep-2`,
      number: 2,
      title: 'Episodio 2',
      dataId: 'ep-tok-2',
      servers: [
        { id: '9', name: 'AnimeWorld Server', dataId: 'srv-9-2' },
        { id: '6', name: 'StreamTape Alt', dataId: 'srv-6-2' },
      ],
    },
  ];
  return {
    id,
    title: 'Sousou no Frieren',
    thumbnail: 'https://cdn.example.com/frieren.jpg',
    image: 'https://cdn.example.com/frieren.jpg',
    link: `https://www.animeworld.ac/play/${id}`,
    genres: ['Fantasy', 'Adventure'],
    synopsis: 'Storia di Frieren.',
    status: 'Finito',
    totalEpisodes: 28,
    malId: 52991,
    episodes,
    servers: [
      { id: '9', name: 'AnimeWorld Server', episodes },
      { id: '6', name: 'StreamTape Alt', episodes },
    ],
  };
}

async function seedConnectedMalSession(customTransport?: MalHttpTransport) {
  const clientId = 'abcdef1234567890abcdef1234567890';
  setStoredMalClientId(clientId);

  const fallbackTransport: MalHttpTransport = {
    async request<T>(config: MalHttpRequestConfig) {
      if (config.url === MAL_OAUTH_TOKEN_URL) {
        return {
          status: 200,
          data: {
            access_token: 'mal_initial_access',
            refresh_token: 'mal_initial_refresh',
            expires_in: 3600,
            token_type: 'Bearer',
          } as T,
        };
      }
      if (config.url.includes('/users/@me')) {
        return {
          status: 200,
          data: { id: 77, name: 'kuro_phase10' } as T,
        };
      }
      throw new Error(`Unexpected auth request: ${config.url}`);
    },
  };

  MalAuthService.setHttpClientForTest(customTransport || fallbackTransport);
  MalAuthService.setDesktopDriverForTest({
    startLoopback: async () => ({
      sessionId: 'loop-p10',
      port: 43821,
      redirectUri: MAL_LOOPBACK_REDIRECT_URI,
    }),
    openBrowser: async () => true,
    waitLoopbackCallback: async () => {
      const pending = MalAuthService.getActivePending();
      return `${MAL_LOOPBACK_REDIRECT_URI}?code=code_ok&state=${pending?.state}`;
    },
    cancelLoopback: async () => {},
  });

  const res = await MalAuthService.startLogin(clientId, {
    redirectMode: 'loopback',
  });
  expect(res.ok).toBe(true);
}

beforeEach(() => {
  localStorage.clear();
  desktopStorageAdapter.clearAll();
  resetDeviceMetadataCacheForTesting();
  SyncManager.reloadFromStorage();
  DownloadService.setTransportForTesting(null);
  DownloadService.reloadFromStorage();
  MalAuthService.setHttpClientForTest(null);
  MalAuthService.setDesktopDriverForTest(null);
  MalClient.setHttpClientForTest(null);
  vi.restoreAllMocks();
});

afterEach(() => {
  SyncManager.stopPeriodicSync();
  SyncManager.cancelAutoSync();
  DownloadService.setTransportForTesting(null);
  MalAuthService.setHttpClientForTest(null);
  MalAuthService.setDesktopDriverForTest(null);
  MalClient.setHttpClientForTest(null);
  registerLocalEpisodeResolver(async () => null);
  delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  vi.restoreAllMocks();
});

describe('Phase 10 (/boost): Core Parity, Security Hardening & Edge Cases', () => {
  it('keeps Continue Watching and WatchProgress active when History Retention is OFF (-1)', async () => {
    AppStorage.setHistoryRetentionDays(-1);
    expect(AppStorage.isHistoryEnabled()).toBe(false);

    AppStorage.setString(StorageKeys.SYNC_SERVER_URL, 'https://sync.kuro.example');
    AppStorage.setString(StorageKeys.SYNC_DEVICE_TOKEN, 'tok_hist_off');
    AppStorage.setString(StorageKeys.SYNC_PROFILE_ID, 'prof_hist_off');
    SyncManager.reloadFromStorage();

    const pushSpy = vi
      .spyOn(KuroSyncClient.prototype, 'pushDelta')
      .mockResolvedValue({
        ok: true,
        serverTime: 123_456,
        appliedCount: 2,
      });

    const payload = {
      animeId: 'frieren',
      animeTitle: 'Sousou no Frieren',
      thumbnail: 'https://cdn.example.com/frieren.jpg',
      episodeId: 'frieren-ep-4',
      episodeNumber: 4,
      currentTime: 320,
      duration: 1440,
      totalEpisodes: 28,
      nextEpisode: { id: 'frieren-ep-5', number: 5, dataId: 'ep-tok-5' },
    };

    AppStorage.saveWatchProgress(payload);
    await SyncManager.recordPlaybackProgress(
      { ...payload, isCompleted: false },
      true
    );

    // Local watchProgress and continueWatching work while watchHistory remains empty
    expect(AppStorage.getWatchHistory()).toEqual([]);
    expect(AppStorage.getContinueWatching()).toHaveLength(1);
    expect(AppStorage.getWatchProgress('frieren', 4)?.currentTime).toBe(320);

    // KuroSync push carries watchProgress + continueWatching, NEVER watchHistory
    expect(pushSpy).toHaveBeenCalledTimes(1);
    const pushed = pushSpy.mock.calls[0]?.[0];
    expect(pushed?.watchHistory).toBeUndefined();
    expect(pushed?.watchProgress).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ animeId: 'frieren', episodeNumber: 4 }),
      ])
    );
    expect(pushed?.continueWatching).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ animeId: 'frieren', episodeNumber: 4 }),
      ])
    );

    // clearWatchHistory() and cleanupExpiredHistory() NEVER wipe continueWatching
    AppStorage.clearWatchHistory();
    AppStorage.cleanupExpiredHistory(-1);
    expect(AppStorage.getContinueWatching()).toHaveLength(1);
  });

  it('normalizes playerTapDelayMs and preserves it across sharedSettings KuroSync merge', () => {
    expect(AppStorage.getPlayerTapDelayMs()).toBe(DEFAULT_PLAYER_TAP_DELAY_MS);
    expect(AppStorage.setPlayerTapDelayMs(250)).toBe(250);
    expect(AppStorage.getPlayerTapDelayMs()).toBe(250);
    // Out-of-whitelist fallback
    expect(AppStorage.setPlayerTapDelayMs(999 as unknown as 0)).toBe(
      DEFAULT_PLAYER_TAP_DELAY_MS
    );
    expect(AppStorage.setPlayerTapDelayMs(100)).toBe(100);

    const localState = {
      favorites: AppStorage.getFavorites(),
      continueWatching: AppStorage.getContinueWatching(),
      watchHistory: AppStorage.getWatchHistory(),
      watchProgress: AppStorage.getAllWatchProgress(),
      sharedSettings: {
        ...AppStorage.getSettings(),
        updatedAt: Date.now(),
      },
      searchHistory: AppStorage.getSearchHistory(),
    };
    const merged = mergeLocalAndRemote(localState, {
      serverTime: Date.now() + 50_000,
      deltas: {
        favorites: [],
        continueWatching: [],
        watchHistory: [],
        watchProgress: [],
        searchHistory: [],
        sharedSettings: {
          playerTapDelayMs: 200,
          updatedAt: Date.now() + 50_000,
        },
      },
      tombstones: [],
    });
    expect(merged.state.sharedSettings.playerTapDelayMs).toBe(200);
  });

  it('handles Cloudflare 403 HTML proxy block non-destructively with pause & dismissError suppression', async () => {
    AppStorage.setString(StorageKeys.SYNC_SERVER_URL, 'https://sync.kuro.example');
    AppStorage.setString(StorageKeys.SYNC_DEVICE_TOKEN, 'keep_secret_token');
    AppStorage.setString(StorageKeys.SYNC_PROFILE_ID, 'prof_cf');
    AppStorage.setString(StorageKeys.SYNC_PROFILE_NAME, 'Tester');
    SyncManager.reloadFromStorage();

    vi.spyOn(KuroSyncClient.prototype, 'pullDelta').mockRejectedValue(
      new KuroSyncHttpError('Cloudflare challenge (HTTP 403 HTML)', {
        status: 403,
        isProxyBlock: true,
        isHtmlResponse: true,
      })
    );

    const res = await SyncManager.performFullSync(undefined, false, { manual: true });
    expect(res.ok).toBe(false);
    expect(res.isProxyBlocked).toBe(true);
    expect(res.errorKind).toBe('proxy_blocked');
    expect(res.isAuthError).not.toBe(true);

    // Credentials remain intact
    expect(SyncManager.isConnected()).toBe(true);
    expect(AppStorage.getString(StorageKeys.SYNC_DEVICE_TOKEN)).toBe('keep_secret_token');
    expect(SyncManager.getStatus().isAutoSyncSuppressed).toBe(true);

    // Dismissing error preserves background suppression without revoking session
    SyncManager.dismissError();
    expect(SyncManager.getStatus().isErrorDismissed).toBe(true);
    expect(SyncManager.isBackgroundSyncSuppressed()).toBe(true);

    // Manual pause/unpause clears error suppression cleanly and triggers resync
    const pullOkSpy = vi
      .spyOn(KuroSyncClient.prototype, 'pullDelta')
      .mockResolvedValue({
        serverTime: 900_000,
        deltas: {
          favorites: [],
          continueWatching: [],
          watchHistory: [],
          watchProgress: [],
          sharedSettings: {},
          searchHistory: [],
        },
        tombstones: [],
      });
    vi.spyOn(KuroSyncClient.prototype, 'pushDelta').mockResolvedValue({
      ok: true,
      serverTime: 900_000,
      appliedCount: 0,
    });

    SyncManager.setPaused(true);
    expect(SyncManager.isPaused()).toBe(true);
    SyncManager.setPaused(false);
    expect(SyncManager.isPaused()).toBe(false);
    await waitFor(() => expect(pullOkSpy).toHaveBeenCalled());
    expect(SyncManager.getStatus().isAutoSyncSuppressed).toBe(false);
  });

  it('prevents stale router closures and player seek hijack during immediate Alt+ArrowLeft back navigation', async () => {
    const detail = makeDetail('solo-leveling');
    vi.spyOn(AnimeWorldScraper, 'getHomePage').mockResolvedValue({
      sliders: [],
      trending: [],
      all: [],
      subITA: [],
      dubbed: [],
      ongoing: [],
      newAdded: [],
      upcoming: [],
      upcomingTitle: 'IN ARRIVO',
      topAnime: [],
    });
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(detail);
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockResolvedValue({
      url: 'https://cdn.example.com/solo-ep1.mp4',
      format: 'mp4',
      headers: {},
      serverName: 'Server 9',
      serverId: '9',
    });

    renderWithProviders(<AppShell />);

    // Open AnimeDetail -> Player via deep link without sleeping between events
    act(() => {
      window.dispatchEvent(
        new CustomEvent('kuro:deep-link', {
          detail: ['https://www.animeworld.ac/play/solo-leveling/ep-tok-1'],
        })
      );
    });

    const videoEl = (await screen.findByLabelText('VIDEO PLAYER')) as HTMLVideoElement;
    Object.defineProperty(videoEl, 'duration', { value: 1400, configurable: true });
    videoEl.currentTime = 120;

    // Immediate Alt+ArrowLeft must return to AnimeDetailView (never skip back to Home AND never seek video -10s)
    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });
    expect(videoEl.currentTime).toBe(120);

    await waitFor(() => {
      expect(screen.getByTestId('anime-detail-screen')).toBeInTheDocument();
    });
  });

  it('respects preferredServerId priority in DownloadService before falling back to Server 9 and alternates', async () => {
    const detail = makeDetail('frieren');
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(detail);
    const resolveOrder: string[] = [];
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockImplementation(
      async (ep, serverId) => {
        resolveOrder.push(`${serverId}:${ep.dataId}`);
        if (serverId === '6') {
          return {
            url: 'https://cdn.example.com/frieren-ep1-srv6.mp4',
            format: 'mp4',
            headers: { Referer: 'https://www.animeworld.ac/' } as Record<string, string>,
            serverName: 'StreamTape Alt',
            serverId: '6',
          };
        }
        return {
          url: 'https://cdn.example.com/frieren-ep1-srv9.m3u8',
          format: 'hls',
          headers: {} as Record<string, string>,
          serverName: 'AnimeWorld Server',
          serverId: '9',
        };
      }
    );

    const startTransferSpy = vi.fn(async (req, onProgress) => {
      onProgress(32768, 32768, 100);
      return {
        id: req.id,
        status: 'completed' as const,
        filePath: '/tmp/downloads/frieren/ep_1.mp4',
        downloadedBytes: 32768,
        totalBytes: 32768,
      };
    });

    const transport: DownloadTransport = {
      startTransfer: startTransferSpy,
      interruptTransfer: async () => true,
      checkLocalFile: async () => ({ exists: true, sizeBytes: 32768 }),
      deleteEpisodeFile: async () => {},
      deleteAnimeDir: async () => {},
      clearAllFiles: async () => {},
      registerCustomDir: async (dir) => dir,
      getDefaultDir: async () => '/tmp/downloads',
      getStorageStats: async () => ({
        appDownloadsBytes: 32768,
        freeDiskBytes: 1_000_000_000,
        activeDirectory: '/tmp/downloads',
        defaultDirectory: '/tmp/downloads',
      }),
    };
    DownloadService.setTransportForTesting(transport);

    const epWithoutUrl: Episode = {
      ...detail.episodes![0]!,
      videoUrl: undefined,
    };

    const queued = await DownloadService.startDownload(
      { id: detail.id, title: detail.title, thumbnail: detail.thumbnail },
      epWithoutUrl,
      '6'
    );
    expect(queued.preferredServerId).toBe('6');

    await waitFor(() =>
      expect(DownloadService.getDownloadItem('frieren-ep-1')?.status).toBe('completed')
    );

    // Preferred server '6' MUST have been resolved first with its server-specific dataId
    expect(resolveOrder[0]).toBe('6:srv-6-1');
    expect(startTransferSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://cdn.example.com/frieren-ep1-srv6.mp4',
      }),
      expect.any(Function)
    );
  });

  it('covers MalClient 401 refresh-retry, form PATCH num_watched_episodes, paging.next rejection, stale pruning, DELETE & watched cleanup', async () => {
    await seedConnectedMalSession();

    const requests: MalHttpRequestConfig[] = [];
    let forceFirst401 = true;

    const apiTransport: MalHttpTransport = {
      async request<T>(config: MalHttpRequestConfig) {
        requests.push(config);
        if (config.url === MAL_OAUTH_TOKEN_URL && config.method === 'POST') {
          return {
            status: 200,
            data: {
              access_token: 'mal_refreshed_access',
              refresh_token: 'mal_refreshed_refresh',
              expires_in: 3600,
              token_type: 'Bearer',
            } as T,
          };
        }

        if (config.url.includes('/users/@me/animelist')) {
          if (forceFirst401) {
            forceFirst401 = false;
            throw new MalHttpTransportError('Expired token', { status: 401 });
          }
          return {
            status: 200,
            data: {
              data: [
                {
                  node: { id: 52991, title: 'Sousou no Frieren', num_episodes: 28 },
                  list_status: {
                    status: 'watching',
                    score: 9,
                    num_episodes_watched: 5,
                  },
                },
              ],
              // Malicious external paging.next must NEVER be followed!
              paging: {
                next: 'https://attacker.example/v2/users/@me/animelist?offset=1000',
              },
            } as T,
          };
        }

        if (
          config.method === 'PATCH' &&
          config.url === `${MAL_API_BASE_URL}/anime/52991/my_list_status`
        ) {
          return {
            status: 200,
            data: {
              status: 'watching',
              score: 9,
              num_episodes_watched: 6,
              updated_at: '2026-12-18T12:00:00Z',
            } as T,
          };
        }

        if (
          config.method === 'GET' &&
          config.url.startsWith(`${MAL_API_BASE_URL}/anime/52991?`)
        ) {
          // Simulate entry removed remotely on MAL (`my_list_status` missing)
          return {
            status: 200,
            data: {
              id: 52991,
              title: 'Sousou no Frieren',
              num_episodes: 28,
            } as T,
          };
        }

        if (
          config.method === 'DELETE' &&
          config.url === `${MAL_API_BASE_URL}/anime/100/my_list_status`
        ) {
          return { status: 204, data: {} as T };
        }

        throw new Error(`Unexpected MAL call: ${config.method} ${config.url}`);
      },
    };

    MalAuthService.setHttpClientForTest(apiTransport);
    MalClient.setHttpClientForTest(apiTransport);

    // 1. 401 refresh-retry succeeds & malicious external paging.next is ignored
    const list = await MalClient.fetchUserAnimeList('watching');
    expect(list).toHaveLength(1);
    expect(list[0]?.malId).toBe(52991);
    expect(
      requests.some((r) => r.url.includes('attacker.example'))
    ).toBe(false);
    expect(MalAuthService.getSession()?.accessToken).toBe('mal_refreshed_access');

    // 2. PATCH sends application/x-www-form-urlencoded with num_watched_episodes
    const patched = await MalClient.updateAnimeListStatus(52991, {
      status: 'watching',
      numWatchedEpisodes: 6,
      score: 9,
      animeSnapshot: { title: 'Sousou no Frieren', numEpisodes: 28 },
    });
    expect(patched.watchedEpisodes).toBe(6);
    const patchReq = requests.find((r) => r.method === 'PATCH');
    expect(patchReq?.headers?.['Content-Type']).toBe('application/x-www-form-urlencoded');
    const patchParams = new URLSearchParams(patchReq?.data || '');
    expect(patchParams.get('num_watched_episodes')).toBe('6');
    expect(patchParams.has('num_episodes_watched')).toBe(false);

    // 3. getAnimeUserStatus prunes stale cache entry when MAL no longer has my_list_status
    const statusDetails = await MalClient.getAnimeUserStatus(52991);
    expect(statusDetails.listEntry).toBeNull();
    expect(
      getMalListCache()?.watching.some((entry) => entry.malId === 52991)
    ).toBe(false);

    // 4. DELETE removes entry from local cache
    saveMalListCache({
      watching: [
        {
          malId: 100,
          title: 'To Delete',
          status: 'watching',
          score: 0,
          watchedEpisodes: 1,
          numEpisodes: 12,
        },
      ],
      plan_to_watch: [],
      completed: [],
      updatedAt: Date.now(),
    });
    await MalClient.deleteAnimeListEntry(100);
    expect(getMalListCache()?.watching.some((e) => e.malId === 100)).toBe(false);

    // 5. Persistent 401 after refresh retry raises MalApiError(isAuthError=true)
    const unauthTransport: MalHttpTransport = {
      async request() {
        throw new MalHttpTransportError('Still unauthorized', { status: 401 });
      },
    };
    MalAuthService.setHttpClientForTest(unauthTransport);
    MalClient.setHttpClientForTest(unauthTransport);
    await expect(MalClient.getCurrentUser()).rejects.toBeInstanceOf(MalApiError);

    // 6. AppStorage.removeMalWatchedProgressAbove preserves episodes <= keepEp and strips higher completed ones
    AppStorage.saveWatchProgress({
      animeId: 'frieren',
      animeTitle: 'Sousou no Frieren',
      thumbnail: 'poster.jpg',
      episodeId: 'ep-3',
      episodeNumber: 3,
      currentTime: 1380,
      duration: 1440,
      totalEpisodes: 28,
    });
    AppStorage.saveWatchProgress({
      animeId: 'frieren',
      animeTitle: 'Sousou no Frieren',
      thumbnail: 'poster.jpg',
      episodeId: 'ep-8',
      episodeNumber: 8,
      currentTime: 1390,
      duration: 1440,
      totalEpisodes: 28,
    });
    const modified = AppStorage.removeMalWatchedProgressAbove('frieren', 5, 'local');
    expect(modified).toBe(true);
    expect(AppStorage.getWatchProgress('frieren', 3)).toBeDefined();
    expect(AppStorage.getWatchProgress('frieren', 8)).toBeUndefined();
  });

  it('autoplays next episode on video ended when autoplayNext is true and sends proxied/local URLs to external player', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ found: false, results: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const detail = makeDetail('frieren');
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(detail);
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockImplementation(async (ep) => ({
      url: `https://cdn.example.com/${ep.id}.mp4`,
      format: 'mp4',
      serverName: 'AnimeWorld Server',
      serverId: '9',
      headers: { Referer: 'https://www.animeworld.ac/play/frieren' },
    }));

    const tauriInvokeMock = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'build_proxied_stream_url') {
        return `http://127.0.0.1:41234/stream?url=${encodeURIComponent(String(args?.url || ''))}&token=tok123`;
      }
      if (cmd === 'build_proxied_local_url') {
        return `http://127.0.0.1:41234/local?path=${encodeURIComponent(String(args?.filePath || ''))}&token=tok123`;
      }
      if (cmd === 'open_external_player') {
        return { launched: true, playerName: 'mpv' };
      }
      return null;
    });
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: tauriInvokeMock,
    };

    const PlayerHarness: React.FC<{ initialLocalUri?: string }> = ({ initialLocalUri }) => {
      const { currentRoute, navigate } = useRouter();
      React.useEffect(() => {
        navigate({
          name: 'player',
          animeId: 'frieren',
          episodeId: 'frieren-ep-1',
          episodeNumber: 1,
          animeTitle: 'Sousou no Frieren',
          localUri: initialLocalUri,
        });
      }, [navigate, initialLocalUri]);
      if (currentRoute.name !== 'player') return null;
      return (
        <>
          <div data-testid="active-ep">{currentRoute.episodeNumber}</div>
          <VideoPlayerView
            animeId={currentRoute.animeId}
            episodeId={currentRoute.episodeId}
            episodeNumber={currentRoute.episodeNumber}
            animeTitle={currentRoute.animeTitle}
            localUri={currentRoute.localUri}
          />
        </>
      );
    };

    // 1. autoplayNext enabled + online stream -> external player gets proxied stream URL, ended advances to Ep 2
    AppStorage.saveSettings({ autoplayNext: true });
    const firstRender = renderWithProviders(<PlayerHarness />);
    await waitFor(() => {
      expect(screen.getByTestId('active-ep').textContent).toBe('1');
      const vid = firstRender.container.querySelector('video') as HTMLVideoElement | null;
      expect(vid?.src).toContain('http://127.0.0.1:41234/stream');
    });

    fireEvent.click(screen.getByLabelText('APRI IN PLAYER ESTERNO'));
    await waitFor(() => {
      const call = tauriInvokeMock.mock.calls.find(([cmd]) => cmd === 'open_external_player');
      expect(call).toBeDefined();
      expect(call?.[1]).toEqual(
        expect.objectContaining({
          targetUrl: expect.stringMatching(/^http:\/\/127\.0\.0\.1:41234\/stream\?/),
          referer: null,
        })
      );
    });

    const videoEl = firstRender.container.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(videoEl, 'duration', { value: 1440, configurable: true });
    fireEvent.loadedMetadata(videoEl);
    fireEvent.ended(videoEl);

    await waitFor(() => {
      expect(screen.getByTestId('active-ep').textContent).toBe('2');
    });
    expect(AppStorage.getWatchProgress('frieren', 1)?.isCompleted).toBe(true);
    firstRender.unmount();

    // 2. autoplayNext disabled -> ended keeps user on Ep 1
    AppStorage.saveSettings({ autoplayNext: false });
    const secondRender = renderWithProviders(<PlayerHarness />);
    await waitFor(() => {
      const vid = secondRender.container.querySelector('video') as HTMLVideoElement | null;
      expect(vid?.src).toContain('http://127.0.0.1:41234/stream');
    });
    const vid2 = secondRender.container.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(vid2, 'duration', { value: 1440, configurable: true });
    fireEvent.loadedMetadata(vid2);
    fireEvent.ended(vid2);
    expect(screen.getByTestId('active-ep').textContent).toBe('1');
    secondRender.unmount();

    // 3. Offline file -> external player receives direct local path rather than /local HTTP proxy
    tauriInvokeMock.mockClear();
    registerLocalEpisodeResolver(async (_aid, epNum) =>
      epNum === 1 ? '/downloads/frieren/ep_1.mp4' : null
    );
    const offlineRender = renderWithProviders(
      <PlayerHarness initialLocalUri="/downloads/frieren/ep_1.mp4" />
    );
    await waitFor(() => {
      const vid = offlineRender.container.querySelector('video') as HTMLVideoElement | null;
      expect(vid?.src).toContain('http://127.0.0.1:41234/local');
    });
    fireEvent.click(screen.getByLabelText('APRI IN PLAYER ESTERNO'));
    await waitFor(() => {
      const call = tauriInvokeMock.mock.calls.find(([cmd]) => cmd === 'open_external_player');
      expect(call).toBeDefined();
      expect(call?.[1]).toEqual(
        expect.objectContaining({
          targetUrl: '/downloads/frieren/ep_1.mp4',
        })
      );
    });
    offlineRender.unmount();
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  });

  it('increases card & episode column density dynamically when compactMode is toggled', async () => {
    const standard = computeResponsiveLayout(1280, 800, { compactMode: false });
    const compact = computeResponsiveLayout(1280, 800, { compactMode: true });
    expect(compact.numColumns).toBeGreaterThan(standard.numColumns);
    expect(compact.episodeColumns).toBeGreaterThanOrEqual(standard.episodeColumns);
    expect(compact.getCardDimensions({ minCardWidth: 165, gap: 14 }).numColumns).toBeGreaterThan(
      standard.getCardDimensions({ minCardWidth: 165, gap: 14 }).numColumns
    );

    const Probe: React.FC = () => {
      const layout = useResponsiveLayout();
      return <span data-testid="cols">{layout.numColumns}</span>;
    };
    render(<Probe />);
    const initialCols = Number(screen.getByTestId('cols').textContent);

    await act(async () => {
      AppStorage.saveSettings({ compactMode: true });
    });
    await waitFor(() => {
      expect(Number(screen.getByTestId('cols').textContent)).toBeGreaterThan(initialCols);
    });
  });

  it('preserves customDomain in AnimeWorldScraper, AppStorage, and SettingsHubView without setTld clobbering', async () => {
    initScraperDomainSync();
    const onBack = vi.fn();
    const { rerender } = renderWithProviders(<SourceSettingsView onBack={onBack} />);

    const input = screen.getByTestId('source-custom-url-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'https://mirror-anime.example.org/watch' } });
    fireEvent.click(screen.getByTestId('source-apply-btn'));

    expect(AnimeWorldScraper.getBaseUrl()).toBe('https://mirror-anime.example.org');
    expect(AppStorage.getCustomDomain()).toBe('https://mirror-anime.example.org');
    expect(screen.getByTestId('source-notice').textContent).toContain('MIRROR-ANIME.EXAMPLE.ORG');

    const pending = AppStorage.getPendingSyncMutations();
    expect(pending.sharedSettings?.customDomain).toBe('https://mirror-anime.example.org');

    rerender(
      <SettingsHubView
        onOpenSubpage={vi.fn()}
        onOpenProfileModal={vi.fn()}
        onOpenSyncConnect={vi.fn()}
        onOpenMal={vi.fn()}
      />
    );
    expect(screen.getByTestId('settings-row-source').textContent).toContain(
      'MIRROR-ANIME.EXAMPLE.ORG'
    );

    // Quick TLD selection clears customDomain explicitly
    AppStorage.setTld('ac');
    expect(AppStorage.getCustomDomain()).toBeUndefined();
    expect(AnimeWorldScraper.getBaseUrl()).toBe('https://www.animeworld.ac');
  });

  it('enforces AGENTS.md static security, version parity, CI release workflow & OTA worker policies', () => {
    // 1. Version parity across package.json, Cargo.toml, tauri.conf.json, CURRENT_CHANGELOG
    const pkg = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')
    ) as {
      version: string;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const tauriConf = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'src-tauri/tauri.conf.json'), 'utf8')
    ) as {
      version: string;
      bundle?: {
        createUpdaterArtifacts?: boolean | string;
        linux?: {
          appimage?: { bundleMediaFramework?: boolean };
        };
      };
      plugins?: { updater?: { endpoints?: string[]; pubkey?: string } };
    };
    const cargoToml = fs.readFileSync(
      path.join(REPO_ROOT, 'src-tauri/Cargo.toml'),
      'utf8'
    );
    const cargoVersionMatch = cargoToml.match(/^version\s*=\s*"([^"]+)"/m);

    expect(pkg.version).toBe(CURRENT_CHANGELOG.version);
    expect(tauriConf.version).toBe(pkg.version);
    expect(cargoVersionMatch?.[1]).toBe(pkg.version);
    expect(tauriConf.bundle?.createUpdaterArtifacts).toBe(true);
    expect(tauriConf.bundle?.linux?.appimage?.bundleMediaFramework).toBe(true);
    expect(tauriConf.plugins?.updater?.pubkey).toBe('');
    expect(tauriConf.plugins?.updater?.endpoints?.[0]).toContain('/desktop/latest.json');

    // 2. Zero banned RN / Expo / Electron dependencies
    const allDeps = {
      ...(pkg.dependencies || {}),
      ...(pkg.devDependencies || {}),
    };
    for (const depName of Object.keys(allDeps)) {
      expect(depName).not.toMatch(/^(react-native|expo|electron|@shopify\/flash-list)/);
    }

    // 3. Static checks across src/ & src-tauri/src/: no native browser dialogs, no runtime docs reads, no anilistId in MAL
    const srcFiles = collectFiles(path.join(REPO_ROOT, 'src'), ['.ts', '.tsx']);
    expect(srcFiles.length).toBeGreaterThan(20);
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `window dialog banned in ${file}`).not.toMatch(
        /\bwindow\.(alert|confirm|prompt)\s*\(/
      );
      expect(content, `runtime docs/PLAN.md read banned in ${file}`).not.toMatch(
        /['"](?:\.\.?\/)*(?:docs\/|PLAN\.md|CHANGELOG\.md)/
      );
      if (file.includes(`${path.sep}services${path.sep}mal${path.sep}`)) {
        const codeOnly = content
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/\/\/.*$/gm, '');
        expect(codeOnly, `anilistId forbidden in MAL module code ${file}`).not.toContain(
          'anilistId'
        );
      }
    }

    // 4. .gitignore blocks secrets, keys, certs, and local env files
    const gitignore = fs.readFileSync(path.join(REPO_ROOT, '.gitignore'), 'utf8');
    for (const requiredPattern of ['.env', '.env*.local', 'credentials/', '*.key', '*.pfx', '*.p12', '*.enc']) {
      expect(gitignore).toContain(requiredPattern);
    }

    // 5. GitHub Actions release workflow & build-release.sh integrity (ubuntu-22.04 + windows-latest + Minisign secrets + .deb/.rpm signatures + manifests)
    const releaseYmlPath = path.join(REPO_ROOT, '.github/workflows/release.yml');
    expect(fs.existsSync(releaseYmlPath)).toBe(true);
    const releaseYml = fs.readFileSync(releaseYmlPath, 'utf8');
    expect(releaseYml).toContain('ubuntu-22.04');
    expect(releaseYml).toContain('windows-latest');
    expect(releaseYml).toContain('TAURI_SIGNING_PRIVATE_KEY');
    expect(releaseYml).toContain('TAURI_SIGNING_PUBLIC_KEY');
    expect(releaseYml).toContain('latest.json');
    expect(releaseYml).toContain('manifest.json');
    expect(releaseYml).toContain('appimage,deb,rpm');
    expect(releaseYml).toContain('bundles: nsis');
    expect(releaseYml).not.toContain('bundles: nsis,msi');
    expect(releaseYml).toContain('linux-x86_64-deb');
    expect(releaseYml).toContain('linux-x86_64-rpm');
    expect(releaseYml).toContain('gstreamer1.0-plugins-good');
    expect(releaseYml).toContain('gstreamer1.0-libav');
    expect(releaseYml).toContain('libgstautodetect.so');
    expect(releaseYml).toContain('--config');

    const buildScript = fs.readFileSync(path.join(REPO_ROOT, 'scripts/build-release.sh'), 'utf8');
    expect(buildScript).toContain('TAURI_SIGNING_PUBLIC_KEY');
    expect(buildScript).toContain('linux-x86_64-deb');
    expect(buildScript).toContain('linux-x86_64-rpm');
    expect(buildScript).toContain('WIN_BUNDLES="nsis"');
    expect(buildScript).toContain('--config');

    const cleanR2 = fs.readFileSync(path.join(REPO_ROOT, 'scripts/clean-r2-old-versions.mjs'), 'utf8');
    expect(cleanR2).toContain('desktop/latest-linux-x86_64.AppImage');
    expect(cleanR2).toContain('desktop/latest-linux-x86_64.deb');
    expect(cleanR2).toContain('desktop/latest-linux-x86_64.rpm');
    expect(cleanR2).toContain('desktop/latest-windows-x86_64.exe');
    expect(cleanR2).not.toContain('latest-windows-x86_64.msi');
    expect(cleanR2).not.toContain('.deb.sig');

    const buildRs = fs.readFileSync(path.join(REPO_ROOT, 'src-tauri/build.rs'), 'utf8');
    expect(buildRs).toContain('cargo:rerun-if-env-changed=TAURI_SIGNING_PUBLIC_KEY');

    // 6. Cloudflare Worker kuro-tv path isolation & backup block
    const workerSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'workers/kuro-tv/src/index.ts'),
      'utf8'
    );
    expect(workerSrc).toContain('ALLOWED_DESKTOP_PATH');
    expect(workerSrc).toContain('secure-backups');
    expect(workerSrc).toContain('verifySecretToken');

    // 7. Release scripts strictly confine R2 uploads to desktop/ and never silently deploy the Worker
    const uploadR2Src = fs.readFileSync(
      path.join(REPO_ROOT, 'scripts/upload-r2.mjs'),
      'utf8'
    );
    expect(uploadR2Src).toContain("!key.startsWith('desktop/')");
    expect(buildScript).not.toContain('wrangler deploy');
    expect(buildScript).toContain('KURO-TV_SECRET_TOKEN');
    expect(buildScript).toContain('KURO_TV_SECRET_TOKEN');
    expect(buildScript).toContain('OTA_SECRET_TOKEN');
    expect(buildScript).toContain('VITE_OTA_TOKEN');
    expect(buildScript).toContain('VITE_KURO_TV_SECRET_TOKEN');
    expect(buildScript).toContain('[[ "${key}" != desktop/* ]]');
    expect(releaseYml).toContain('secrets.KURO_TV_SECRET_TOKEN || secrets.OTA_SECRET_TOKEN');
  });

  it('enforces clean-r2-old-versions.mjs protection for tv/*, mobile/*, canonical desktop/*, and all secure-backups/', () => {
    const cleanScriptUrl = pathToFileURL(
      path.join(REPO_ROOT, 'scripts/clean-r2-old-versions.mjs')
    ).href;
    const output = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { PROTECTED_KEYS, isDeletableOldDesktopVersion } from ${JSON.stringify(cleanScriptUrl)};
         const requiredProtected = [
           'manifest.json',
           'latest.apk',
           'tv/manifest.json',
           'tv/latest.apk',
           'tv/latest-arm64-v8a.apk',
           'tv/latest-armeabi-v7a.apk',
           'tv/latest-x86_64.apk',
           'mobile/manifest.json',
           'mobile/latest.apk',
           'desktop/latest.json',
           'desktop/manifest.json',
           'desktop/latest-linux-x86_64.AppImage',
           'desktop/latest-linux-x86_64.deb',
           'desktop/latest-linux-x86_64.rpm',
           'desktop/latest-windows-x86_64.exe',
         ];
         const safeKeys = [
           ...requiredProtected,
           'tv/kurotv-v1.0.0-arm64-v8a.apk',
           'tv/old-release.apk',
           'mobile/kurotv-mobile-v1.0.0.apk',
           'mobile/old.apk',
           'kurotv-v1.0.0.apk',
           'desktop/latest-linux-x86_64.AppImage.tar.gz',
           'desktop/latest-windows-x86_64.exe.sig',
           'secure-backups/kurotv.jks.enc',
           'tv/secure-backups/signing.jks.enc',
           'mobile/secure-backups/env.enc',
           'desktop/secure-backups/kurotv-desktop.key.enc',
           'desktop/secure-backups/KuroTV_D-0.1.0-windows-x86_64-setup.exe',
           'desktop/unrelated-file.txt',
           '../desktop/KuroTV_D-0.1.0-windows-x86_64-setup.exe',
           '',
         ];
         const staleKeys = [
           'desktop/kurotv-d-v0.1.0-linux-x86_64.AppImage',
           'desktop/kurotv_desktop_v0.1.1-linux-amd64.deb',
           'desktop/KuroTV_D-0.1.2-windows-x86_64-setup.exe',
           'desktop/KuroTV_D-0.1.2-linux-x86_64.rpm',
           'desktop/KuroTV_D-0.1.2-windows-x86_64-setup.exe.sig',
         ];
         console.log(JSON.stringify({
           missingProtected: requiredProtected.filter((k) => !PROTECTED_KEYS.has(k)),
           wronglyDeletable: safeKeys.filter((k) => isDeletableOldDesktopVersion(k)),
           notDeletable: staleKeys.filter((k) => !isDeletableOldDesktopVersion(k)),
         }));`,
      ],
      { encoding: 'utf8' }
    );
    const result = JSON.parse(output.trim()) as {
      missingProtected: string[];
      wronglyDeletable: string[];
      notDeletable: string[];
    };
    expect(result.missingProtected).toEqual([]);
    expect(result.wronglyDeletable).toEqual([]);
    expect(result.notDeletable).toEqual([]);
  });

  it('verifies Worker kuro-tv routes, KURO-TV_SECRET_TOKEN auth, cache headers, 200 vs 206 Range handling & 403 security gates', async () => {
    const workerModulePath = '../workers/kuro-tv/src/index.ts';
    const workerMod = await import(/* @vite-ignore */ workerModulePath);
    const worker = workerMod.default as {
      fetch: (
        request: Request,
        env: Record<string, unknown>,
        ctx: Record<string, unknown>
      ) => Promise<Response>;
    };

    interface MockEntry {
      body: string;
      etag: string;
    }

    function createMockBucket(
      files: Record<string, MockEntry>,
      options?: { forcePopulateRangeWithoutHeader?: boolean }
    ) {
      const makeObject = (entry: MockEntry, rangeHeader: string | null) => {
        const bytes = new TextEncoder().encode(entry.body);
        let parsedRange: { offset: number; length: number } | undefined;
        let slice = bytes;

        if (rangeHeader) {
          const m = rangeHeader.match(/^bytes=(\d+)-(\d*)$/);
          if (m) {
            const start = Number(m[1]);
            const end = m[2] ? Math.min(Number(m[2]), bytes.length - 1) : bytes.length - 1;
            const len = Math.max(0, end - start + 1);
            parsedRange = { offset: start, length: len };
            slice = bytes.slice(start, end + 1);
          }
        } else if (options?.forcePopulateRangeWithoutHeader) {
          // Simulates R2/Miniflare returning object.range even when no Range header was sent
          parsedRange = { offset: 0, length: bytes.length };
        }

        return {
          key: '',
          size: bytes.length,
          httpEtag: entry.etag,
          range: parsedRange,
          body: new Uint8Array(slice),
          text: async () => entry.body,
          writeHttpMetadata: () => {},
        };
      };

      return {
        async get(key: string, opts?: { range?: Headers }) {
          const entry = files[key];
          if (!entry) return null;
          const rangeHeader = opts?.range?.get('range') ?? null;
          return makeObject(entry, rangeHeader);
        },
        async head(key: string) {
          const entry = files[key];
          if (!entry) return null;
          const bytes = new TextEncoder().encode(entry.body);
          return {
            key,
            size: bytes.length,
            httpEtag: entry.etag,
            writeHttpMetadata: () => {},
          };
        },
      };
    }

    const r2Files: Record<string, MockEntry> = {
      'tv/manifest.json': {
        body: JSON.stringify({
          version: '2.0.0',
          versionCode: 20,
          apkUrl: 'https://legacy.example/tv/latest-arm64-v8a.apk',
          apks: {
            'arm64-v8a': { url: 'https://legacy.example/tv/latest-arm64-v8a.apk' },
          },
        }),
        etag: '"tv-m"',
      },
      'manifest.json': {
        body: JSON.stringify({
          version: '1.9.0',
          versionCode: 19,
          apkUrl: 'https://legacy.example/latest.apk',
        }),
        etag: '"root-m"',
      },
      'tv/latest-arm64-v8a.apk': { body: '0123456789ABCDEF', etag: '"tv-apk"' },
      'latest.apk': { body: 'ROOT_LEGACY_APK', etag: '"root-apk"' },
      'mobile/manifest.json': {
        body: JSON.stringify({
          version: '1.5.0',
          versionCode: 15,
          apkUrl: 'https://legacy.example/mobile/latest.apk',
        }),
        etag: '"mob-m"',
      },
      'mobile/latest.apk': { body: 'MOBILE_APK_DATA!', etag: '"mob-apk"' },
      'desktop/latest.json': {
        body: JSON.stringify({
          version: '0.1.9',
          notes: 'Release notes',
          platforms: {
            'linux-x86_64': {
              url: 'https://legacy.example/desktop/latest-linux-x86_64.AppImage',
              signature: 'SIG_LINUX',
            },
          },
        }),
        etag: '"desk-l"',
      },
      'desktop/manifest.json': {
        body: JSON.stringify({
          version: '0.1.9',
          platforms: {
            'linux-x86_64': {
              url: 'https://legacy.example/desktop/latest-linux-x86_64.AppImage',
              installers: {
                deb: 'https://legacy.example/desktop/latest-linux-x86_64.deb',
              },
            },
          },
        }),
        etag: '"desk-m"',
      },
      'desktop/latest-linux-x86_64.AppImage': { body: 'DESKTOP_APPIMAGE', etag: '"desk-bin"' },
      'desktop/latest-windows-x86_64.exe.sig': { body: 'dW50cnVzdGVk', etag: '"desk-sig"' },
    };

    const primaryBucket = createMockBucket(r2Files, { forcePopulateRangeWithoutHeader: true });
    const legacyOnlyBucket = createMockBucket({
      'manifest.json': r2Files['manifest.json']!,
      'latest.apk': r2Files['latest.apk']!,
    });

    const env = {
      RELEASES_BUCKET: primaryBucket,
      R2_BUCKET: legacyOnlyBucket,
      'KURO-TV_SECRET_TOKEN': 'top-secret-hyphen',
      KURO_TV_SECRET_TOKEN: 'lower-priority-underscore',
      OTA_SECRET_TOKEN: 'lowest-priority-ota',
    };

    const ctx = {};
    const origin = 'https://kuro-tv.g4s01.workers.dev';

    // 1. Public health endpoints
    const healthRes = await worker.fetch(new Request(`${origin}/health`), env, ctx);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as {
      status: string;
      platforms: string[];
      bucketBound: boolean;
      authConfigured: boolean;
    };
    expect(healthJson.status).toBe('ok');
    expect(healthJson.platforms).toEqual(['tv', 'mobile', 'desktop']);
    expect(healthJson.bucketBound).toBe(true);
    expect(healthJson.authConfigured).toBe(true);

    // 2. KURO-TV_SECRET_TOKEN takes precedence over KURO_TV_SECRET_TOKEN & OTA_SECRET_TOKEN
    expect(
      (await worker.fetch(new Request(`${origin}/desktop/latest.json`), env, ctx)).status
    ).toBe(401);
    expect(
      (
        await worker.fetch(
          new Request(`${origin}/desktop/latest.json`, {
            headers: { 'X-OTA-Token': 'lower-priority-underscore' },
          }),
          env,
          ctx
        )
      ).status
    ).toBe(401);
    expect(
      (
        await worker.fetch(
          new Request(`${origin}/desktop/latest.json`, {
            headers: { Authorization: 'Bearer lowest-priority-ota' },
          }),
          env,
          ctx
        )
      ).status
    ).toBe(401);

    // Whitespace-only KURO-TV_SECRET_TOKEN falls through cleanly to KURO_TV_SECRET_TOKEN
    const fallbackEnv = {
      R2_BUCKET: primaryBucket,
      'KURO-TV_SECRET_TOKEN': '   ',
      KURO_TV_SECRET_TOKEN: 'fallback-underscore',
      OTA_SECRET_TOKEN: 'lowest-priority-ota',
    };
    expect(
      (
        await worker.fetch(
          new Request(`${origin}/desktop/latest.json`, {
            headers: { 'X-OTA-Token': 'fallback-underscore' },
          }),
          fallbackEnv,
          ctx
        )
      ).status
    ).toBe(200);

    // 3. Manifest routes across TV, legacy root, Mobile, Desktop + Cache-Control: private, max-age=60 on ?token=
    const tvManifestRes = await worker.fetch(
      new Request(`${origin}/tv/manifest.json?token=top-secret-hyphen`),
      env,
      ctx
    );
    expect(tvManifestRes.status).toBe(200);
    expect(tvManifestRes.headers.get('Cache-Control')).toBe('private, max-age=60');
    const tvManifest = (await tvManifestRes.json()) as {
      version: string;
      apkUrl: string;
      apks: { 'arm64-v8a': { url: string } };
    };
    expect(tvManifest.version).toBe('2.0.0');
    expect(tvManifest.apkUrl).toBe(`${origin}/tv/latest-arm64-v8a.apk?token=top-secret-hyphen`);
    expect(tvManifest.apks['arm64-v8a'].url).toBe(
      `${origin}/tv/latest-arm64-v8a.apk?token=top-secret-hyphen`
    );

    // Legacy root /manifest.json prefers tv/manifest.json over root manifest.json
    const rootManifestRes = await worker.fetch(
      new Request(`${origin}/manifest.json`, {
        headers: { Authorization: 'Bearer top-secret-hyphen' },
      }),
      env,
      ctx
    );
    expect(rootManifestRes.status).toBe(200);
    expect(((await rootManifestRes.json()) as { version: string }).version).toBe('2.0.0');
    expect(rootManifestRes.headers.get('Cache-Control')).toBe('private, max-age=60');

    // Legacy root fallback when tv/ object is absent (using R2_BUCKET binding fallback)
    const rootFallbackRes = await worker.fetch(
      new Request(`${origin}/latest.apk`, {
        headers: { 'X-OTA-Token': 'top-secret-hyphen' },
      }),
      { ...env, RELEASES_BUCKET: undefined, R2_BUCKET: legacyOnlyBucket },
      ctx
    );
    expect(rootFallbackRes.status).toBe(200);
    expect(await rootFallbackRes.text()).toBe('ROOT_LEGACY_APK');

    // Legacy /download/*.apk alias resolves tv/<file>.apk first
    const downloadAliasRes = await worker.fetch(
      new Request(`${origin}/download/latest-arm64-v8a.apk?token=top-secret-hyphen`),
      env,
      ctx
    );
    expect(downloadAliasRes.status).toBe(200);
    expect(await downloadAliasRes.text()).toBe('0123456789ABCDEF');

    // Mobile manifest & APK
    const mobManifestRes = await worker.fetch(
      new Request(`${origin}/mobile/manifest.json?token=top-secret-hyphen`),
      env,
      ctx
    );
    expect(mobManifestRes.status).toBe(200);
    expect(mobManifestRes.headers.get('Cache-Control')).toBe('private, max-age=60');
    expect(((await mobManifestRes.json()) as { apkUrl: string }).apkUrl).toBe(
      `${origin}/mobile/latest.apk?token=top-secret-hyphen`
    );

    // Desktop latest.json, manifest.json & .sig
    const deskLatestRes = await worker.fetch(
      new Request(`${origin}/desktop/latest.json?token=top-secret-hyphen`),
      env,
      ctx
    );
    expect(deskLatestRes.status).toBe(200);
    expect(deskLatestRes.headers.get('Cache-Control')).toBe('private, max-age=60');
    const deskLatest = (await deskLatestRes.json()) as {
      platforms: { 'linux-x86_64': { url: string } };
    };
    expect(deskLatest.platforms['linux-x86_64'].url).toBe(
      `${origin}/desktop/latest-linux-x86_64.AppImage?token=top-secret-hyphen`
    );

    const deskManifestRes = await worker.fetch(
      new Request(`${origin}/desktop/manifest.json?token=top-secret-hyphen`),
      env,
      ctx
    );
    expect(deskManifestRes.status).toBe(200);
    const deskManifest = (await deskManifestRes.json()) as {
      platforms: { 'linux-x86_64': { installers: { deb: string } } };
    };
    expect(deskManifest.platforms['linux-x86_64'].installers.deb).toBe(
      `${origin}/desktop/latest-linux-x86_64.deb?token=top-secret-hyphen`
    );

    const deskSigRes = await worker.fetch(
      new Request(`${origin}/desktop/latest-windows-x86_64.exe.sig`, {
        headers: { 'X-OTA-Token': 'top-secret-hyphen' },
      }),
      env,
      ctx
    );
    expect(deskSigRes.status).toBe(200);
    expect(deskSigRes.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(await deskSigRes.text()).toBe('dW50cnVzdGVk');

    // 4. Prevent spurious 206 when NO Range header is sent; emit 206 ONLY with Range header
    const noRangeRes = await worker.fetch(
      new Request(`${origin}/tv/latest-arm64-v8a.apk`, {
        headers: { 'X-OTA-Token': 'top-secret-hyphen' },
      }),
      env,
      ctx
    );
    expect(noRangeRes.status).toBe(200);
    expect(noRangeRes.headers.get('Content-Range')).toBeNull();
    expect(noRangeRes.headers.get('Accept-Ranges')).toBe('bytes');
    expect(await noRangeRes.text()).toBe('0123456789ABCDEF');

    const withRangeRes = await worker.fetch(
      new Request(`${origin}/tv/latest-arm64-v8a.apk`, {
        headers: {
          'X-OTA-Token': 'top-secret-hyphen',
          Range: 'bytes=0-3',
        },
      }),
      env,
      ctx
    );
    expect(withRangeRes.status).toBe(206);
    expect(withRangeRes.headers.get('Content-Range')).toBe('bytes 0-3/16');
    expect(withRangeRes.headers.get('Content-Length')).toBe('4');
    expect(await withRangeRes.text()).toBe('0123');

    // 5. Explicit 403 blocks on all secure-backups/, traversal, dotfiles, secret extensions & cross-platform leaks
    // Note: raw `/desktop/../` and `/desktop/%2e%2e/` are collapsed by WHATWG `new URL(...)` before routing;
    // encoded-slash, backslash, double-encoded, and null-byte traversal reach `resolveRoute` and must return 403.
    for (const blockedPath of [
      '/secure-backups/key.enc',
      '/tv/secure-backups/app.jks',
      '/mobile/secure-backups/secrets.tar.gz.enc',
      '/desktop/secure-backups/kurotv-desktop.key.enc',
      '/desktop/%73ecure-backups/kurotv-desktop.key.enc',
      '/desktop/%2e%2e%2ftv/manifest.json',
      '/desktop/%2e%2e%2fmobile/latest.apk',
      '/desktop/%252e%252e/tv/manifest.json',
      '/desktop/..%2ftv/manifest.json',
      '/desktop/..%5ctv/manifest.json',
      '/tv/..%5clatest.apk',
      '/desktop/latest.json%00.txt',
      '/desktop/.env',
      '/desktop/kurotv-desktop.key',
      '/tv/signing.jks',
      '/mobile/cert.pem',
      '/desktop/archive.enc',
      '/desktop/latest.apk',
      '/tv/latest-linux-x86_64.AppImage',
      '/mobile/latest-windows-x86_64.exe',
    ]) {
      const blockedRes = await worker.fetch(
        new Request(`${origin}${blockedPath}`, {
          headers: { 'X-OTA-Token': 'top-secret-hyphen' },
        }),
        env,
        ctx
      );
      expect(blockedRes.status, `${blockedPath} must return 403`).toBe(403);
    }

    // 6. Unauthenticated secret-backup probe still returns 401 (no route enumeration)
    const unauthBackupRes = await worker.fetch(
      new Request(`${origin}/desktop/secure-backups/kurotv-desktop.key.enc`),
      env,
      ctx
    );
    expect(unauthBackupRes.status).toBe(401);
  });
});
