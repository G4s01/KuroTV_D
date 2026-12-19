import fs from 'node:fs';
import path from 'node:path';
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
  });
});
