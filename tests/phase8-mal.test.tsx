import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import {
  MalConnectCard,
  MalMatchPickerModal,
  MalStatusPill,
  MalSyncDiffModal,
  MalSyncSummaryCard,
  MalView,
} from '@/components/mal';
import { CURRENT_CHANGELOG } from '@/constants/changelog';
import { RouterProvider } from '@/router';
import {
  MAL_LOOPBACK_REDIRECT_URI,
  MAL_OAUTH_TOKEN_URL,
  MAL_REDIRECT_URI,
  MalAuthService,
  MalClient,
  MalHttpTransportError,
  MalSyncService,
  buildMalAuthorizeUrl,
  clearMalListCache,
  computeLocalAppToMalDiffSnapshot,
  generateOAuthState,
  generatePkceCodeVerifier,
  getMalAuthSyncRecordForScope,
  getMalIdMapStore,
  getMalSettings,
  isOngoingAnimeDetail,
  parseMalCallbackUrl,
  parsePositiveTotalEpisodes,
  recordAnimeMalMapping,
  registerMalCoreHooks,
  resolveMalToAnimeWorld,
  saveMalListCache,
  saveMalSettings,
  setMalScraperAdapterForTest,
  setStoredMalClientId,
  shouldRevokeMalSessionOnRefreshError,
  type MalAnimeListEntry,
  type MalHttpRequestConfig,
  type MalHttpTransport,
} from '@/services/mal';
import {
  AppStorage,
  StorageKeys,
  desktopStorageAdapter,
} from '@/services/storage';
import {
  KuroSyncClient,
  SyncManager,
  isMalAuthCallbackDeepLink,
  resetDeviceMetadataCacheForTesting,
} from '@/services/sync';
import { ThemeProvider } from '@/theme';
import type { AnimeDetail } from '@/types';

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

function makeDetail(overrides: Partial<AnimeDetail> & { id: string }): AnimeDetail {
  return {
    title: overrides.title || 'Test Anime',
    thumbnail: 'https://cdn.example/poster.jpg',
    image: 'https://cdn.example/poster.jpg',
    link: `https://www.animeworld.ac/play/${overrides.id}`,
    genres: [],
    type: 'Anime',
    status: 'Finito',
    totalEpisodes: 12,
    episodes: [],
    servers: [],
    ...overrides,
  };
}

describe('Phase 8: MyAnimeList API v2, OAuth PKCE Loopback, Auto-Sync & Desktop UI', () => {
  beforeEach(() => {
    localStorage.clear();
    desktopStorageAdapter.clearAll();
    resetDeviceMetadataCacheForTesting();
    SyncManager.reloadFromStorage();
    registerMalCoreHooks();
    MalAuthService.setHttpClientForTest(null);
    MalAuthService.setDesktopDriverForTest(null);
    MalClient.setHttpClientForTest(null);
    setMalScraperAdapterForTest(null);
    MalSyncService.clearSessionAutoSyncCacheForTest();
    MalAuthService.handleSyncScopeChanged();
    MalSyncService.handleSyncScopeChanged();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    SyncManager.stopPeriodicSync();
    SyncManager.cancelAutoSync();
    MalAuthService.setHttpClientForTest(null);
    MalAuthService.setDesktopDriverForTest(null);
    MalClient.setHttpClientForTest(null);
    setMalScraperAdapterForTest(null);
    vi.restoreAllMocks();
  });

  it('completes OAuth 2.0 PKCE loopback login, verifies CSRF state, and handles token refresh resilience', async () => {
    const verifier = generatePkceCodeVerifier(64);
    const state = generateOAuthState(32);
    expect(verifier).toHaveLength(64);
    expect(state).toHaveLength(32);

    const authUrl = buildMalAuthorizeUrl({
      clientId: '1234567890abcdef1234567890abcdef',
      codeVerifier: verifier,
      state,
      redirectUri: MAL_LOOPBACK_REDIRECT_URI,
    });
    expect(authUrl).toContain('code_challenge_method=plain');
    expect(authUrl).toContain(encodeURIComponent(MAL_LOOPBACK_REDIRECT_URI));

    expect(parseMalCallbackUrl(`${MAL_REDIRECT_URI}?code=c1&state=s1`)).toEqual({
      code: 'c1',
      state: 's1',
      error: undefined,
      errorDescription: undefined,
    });
    expect(isMalAuthCallbackDeepLink(`${MAL_REDIRECT_URI}?code=c1&state=s1`)).toBe(true);

    let exchangedRedirectUri = '';
    const mockTransport: MalHttpTransport = {
      async request<T>(config: MalHttpRequestConfig) {
        if (config.url === MAL_OAUTH_TOKEN_URL && config.method === 'POST') {
          const body = new URLSearchParams(config.data || '');
          exchangedRedirectUri = body.get('redirect_uri') || '';
          const grantType = body.get('grant_type');
          if (grantType === 'authorization_code') {
            return {
              status: 200,
              data: {
                access_token: 'mal_access_1',
                refresh_token: 'mal_refresh_1',
                expires_in: 3600,
                token_type: 'Bearer',
              } as T,
            };
          }
          if (grantType === 'refresh_token') {
            return {
              status: 200,
              data: {
                access_token: 'mal_access_2',
                refresh_token: 'mal_refresh_2',
                expires_in: 3600,
                token_type: 'Bearer',
              } as T,
            };
          }
        }
        if (config.url.includes('/users/@me')) {
          return {
            status: 200,
            data: { id: 42, name: 'kuro_tester', picture: 'https://cdn.example/avatar.png' } as T,
          };
        }
        throw new Error(`Unexpected request: ${config.method} ${config.url}`);
      },
    };

    MalAuthService.setHttpClientForTest(mockTransport);
    MalAuthService.setDesktopDriverForTest({
      startLoopback: async () => ({
        sessionId: 'loop-1',
        port: 43821,
        redirectUri: MAL_LOOPBACK_REDIRECT_URI,
      }),
      openBrowser: async () => true,
      waitLoopbackCallback: async () => {
        const pending = MalAuthService.getActivePending();
        expect(pending?.redirectUri).toBe(MAL_LOOPBACK_REDIRECT_URI);
        return `${MAL_LOOPBACK_REDIRECT_URI}?code=pkce_code_ok&state=${pending?.state}`;
      },
      cancelLoopback: async () => {},
    });

    const loginRes = await MalAuthService.startLogin('abcdef1234567890abcdef1234567890', {
      redirectMode: 'loopback',
    });
    expect(loginRes.ok).toBe(true);
    expect(exchangedRedirectUri).toBe(MAL_LOOPBACK_REDIRECT_URI);
    expect(MalAuthService.getStatus()).toMatchObject({
      isConnected: true,
      username: 'kuro_tester',
      userId: 42,
    });

    // Wrong CSRF state is rejected cleanly
    AppStorage.setObject(AppStorage.getMalScopedStorageKey(StorageKeys.MAL_OAUTH_PENDING, 'local'), {
      codeVerifier: 'v'.repeat(43),
      state: 'expected_state',
      clientId: 'abcdef1234567890abcdef1234567890',
      redirectUri: MAL_REDIRECT_URI,
      redirectMode: 'deep_link',
      createdAt: Date.now(),
    });
    const csrfErr = await MalAuthService.handleCallbackUrl(
      `${MAL_REDIRECT_URI}?code=abc&state=tampered`
    );
    expect(csrfErr.ok).toBe(false);
    expect(csrfErr.error).toContain('CSRF');

    // Network/5xx on refresh must NOT wipe session; invalid_grant DOES revoke without tombstone
    expect(shouldRevokeMalSessionOnRefreshError(503, undefined)).toBe(false);
    expect(shouldRevokeMalSessionOnRefreshError(429, undefined)).toBe(false);
    expect(shouldRevokeMalSessionOnRefreshError(400, 'invalid_grant')).toBe(true);
    expect(shouldRevokeMalSessionOnRefreshError(401, undefined)).toBe(true);

    // Forced refresh single-flight
    const refreshedToken = await MalAuthService.getValidAccessToken(true);
    expect(refreshedToken).toBe('mal_access_2');
    expect(MalAuthService.getSession()?.refreshToken).toBe('mal_refresh_2');

    // 5xx error during refresh leaves session intact
    MalAuthService.setHttpClientForTest({
      async request() {
        throw new MalHttpTransportError('Service Unavailable', { status: 503 });
      },
    });
    await expect(MalAuthService.getValidAccessToken(true)).rejects.toThrow();
    expect(MalAuthService.isConnected()).toBe(true);
  });

  it('enforces detail.malId invariant (never anilistId), parses episodes, and resolves SUB/ITA variants', async () => {
    expect(parsePositiveTotalEpisodes('12 / 12')).toBe(12);
    expect(parsePositiveTotalEpisodes('??')).toBeNull();
    expect(isOngoingAnimeDetail({ status: 'In corso', totalEpisodes: '?' })).toBe(true);
    expect(isOngoingAnimeDetail({ status: 'Finito', totalEpisodes: 24 })).toBe(false);

    // Series with ONLY anilistId must NEVER enter mal.idMap
    recordAnimeMalMapping(
      makeDetail({
        id: 'only-anilist.abc',
        title: 'Only AniList',
        anilistId: 999888,
        malId: undefined,
      })
    );
    expect(getMalIdMapStore().byAnimeId['only-anilist.abc']).toBeUndefined();

    // Series with valid malId DOES register cleanly
    recordAnimeMalMapping(
      makeDetail({
        id: 'frieren-sub.xyz',
        title: 'Sousou no Frieren',
        malId: 52991,
        anilistId: 154587,
        totalEpisodes: 28,
        status: 'Finito',
      })
    );
    expect(getMalIdMapStore().byAnimeId['frieren-sub.xyz']?.malId).toBe(52991);

    // Audio preference picks ITA over SUB when multiple exact MAL matches exist
    setMalScraperAdapterForTest({
      searchAnime: async () => ({
        items: [
          {
            id: 'frieren-sub.xyz',
            title: 'Frieren',
            thumbnail: '',
            link: 'https://www.animeworld.ac/play/frieren-sub.xyz',
            genres: [],
          },
          {
            id: 'frieren-ita.xyz',
            title: 'Frieren (ITA)',
            thumbnail: '',
            link: 'https://www.animeworld.ac/play/frieren-ita.xyz',
            genres: [],
            audio: 'Italiano',
          },
        ],
      }),
      getAnimeDetail: async (id) =>
        id === 'frieren-ita.xyz'
          ? makeDetail({
              id: 'frieren-ita.xyz',
              title: 'Frieren (ITA)',
              malId: 52991,
              audio: 'Italiano',
              totalEpisodes: 28,
            })
          : makeDetail({
              id: 'frieren-sub.xyz',
              title: 'Frieren',
              malId: 52991,
              audio: 'Giapponese',
              totalEpisodes: 28,
            }),
    });

    saveMalSettings({ audioPreference: 'ita' });
    const entry: MalAnimeListEntry = {
      malId: 52991,
      title: 'Sousou no Frieren',
      status: 'watching',
      score: 9,
      watchedEpisodes: 5,
      numEpisodes: 28,
    };

    const resolved = await resolveMalToAnimeWorld(entry);
    expect(resolved).toEqual({
      status: 'resolved',
      animeId: 'frieren-ita.xyz',
      source: 'audio_preference',
    });

    // 'ask' preference without local history/primary asks picker
    saveMalSettings({ audioPreference: 'ask' });
    // Clear saved primary mapping to test picker prompt
    AppStorage.setObject(StorageKeys.MAL_ID_MAP, {
      byAnimeId: getMalIdMapStore().byAnimeId,
      byMalId: {},
    });
    const pickerRes = await resolveMalToAnimeWorld(entry);
    expect(pickerRes.status).toBe('needs_picker');
    if (pickerRes.status === 'needs_picker') {
      expect(pickerRes.reason).toBe('multiple_variants');
      expect(pickerRes.candidates).toHaveLength(2);
    }
  });

  it('computes App -> MAL diff anti-off-by-one, enforces Watching threshold, and queues offline updates', async () => {
    setStoredMalClientId('client1234567890abcdef');
    AppStorage.setObject(AppStorage.getMalScopedStorageKey(StorageKeys.MAL_AUTH_SESSION, 'local'), {
      accessToken: 'tok_valid',
      refreshToken: 'ref_valid',
      expiresAt: Date.now() + 3_600_000,
      tokenType: 'Bearer',
      username: 'sync_tester',
      userId: 7,
      updatedAt: Date.now(),
    });

    recordAnimeMalMapping(
      makeDetail({
        id: 'dandadan.1',
        title: 'DanDaDan',
        malId: 57334,
        totalEpisodes: 12,
        status: 'Finito',
      })
    );
    recordAnimeMalMapping(
      makeDetail({
        id: 'one-piece.2',
        title: 'One Piece',
        malId: 21,
        totalEpisodes: '?',
        status: 'In corso',
      })
    );

    // Ep. 2 completed, ContinueWatching points to unwatched Ep. 3 (isCaughtUp = false) -> count MUST be 2, not 3!
    AppStorage.saveWatchProgress({
      animeId: 'dandadan.1',
      animeTitle: 'DanDaDan',
      episodeId: 'ep-2',
      episodeNumber: 2,
      totalEpisodes: 12,
      currentTime: 1380,
      duration: 1440,
    });
    AppStorage.setObject(StorageKeys.CONTINUE_WATCHING, [
      {
        animeId: 'dandadan.1',
        title: 'DanDaDan',
        thumbnail: '',
        episodeId: 'ep-3',
        episodeNumber: 3,
        currentTime: 0,
        duration: 1440,
        isCaughtUp: false,
        updatedAt: Date.now(),
      },
    ]);

    // Ep. 12 finished cleanly
    AppStorage.saveWatchProgress({
      animeId: 'dandadan.1',
      animeTitle: 'DanDaDan',
      episodeId: 'ep-12',
      episodeNumber: 12,
      totalEpisodes: 12,
      currentTime: 1440,
      duration: 1440,
    });

    // Ongoing anime at ep 5 -> must remain 'watching', NEVER 'completed'
    AppStorage.saveWatchProgress({
      animeId: 'one-piece.2',
      animeTitle: 'One Piece',
      episodeId: 'ep-5',
      episodeNumber: 5,
      totalEpisodes: '?',
      isOngoing: true,
      currentTime: 1400,
      duration: 1440,
    });

    saveMalListCache({
      watching: [
        {
          malId: 21,
          title: 'One Piece',
          status: 'watching',
          score: 0,
          watchedEpisodes: 2,
          numEpisodes: 0,
          mediaStatus: 'currently_airing',
        },
      ],
      plan_to_watch: [
        {
          malId: 57334,
          title: 'DanDaDan',
          status: 'plan_to_watch',
          score: 0,
          watchedEpisodes: 0,
          numEpisodes: 12,
          mediaStatus: 'finished_airing',
        },
      ],
      completed: [],
      updatedAt: Date.now(),
    });

    const diff = computeLocalAppToMalDiffSnapshot();
    expect(diff.proposals).toHaveLength(2);
    const dandadanProp = diff.proposals.find((p) => p.malId === 57334);
    const opProp = diff.proposals.find((p) => p.malId === 21);
    expect(dandadanProp).toMatchObject({
      targetStatus: 'completed',
      targetEpisodes: 12,
      reason: 'complete_series',
    });
    expect(opProp).toMatchObject({
      targetStatus: 'watching',
      targetEpisodes: 5,
      reason: 'advance_episodes',
    });

    // removeProposalFromQueue trims local highwater/progress above MAL's 2 episodes without ignoring
    MalSyncService.removeProposalFromQueue(opProp!);
    const afterRemove = computeLocalAppToMalDiffSnapshot();
    expect(afterRemove.proposals.find((p) => p.malId === 21)).toBeUndefined();

    // Auto-sync mode + Watching threshold (3 episodes)
    saveMalSettings({
      autoSyncMode: 'episodes',
      watchingThresholdEnabled: true,
      watchingThresholdEpisodes: 3,
    });

    const belowThreshold = await MalSyncService.enqueueOrAutoSyncEpisode({
      animeId: 'frieren-new.9',
      malId: 9001,
      episodeNumber: 2,
      title: 'New Show',
      totalEpisodes: 24,
    });
    expect(belowThreshold.status).toBe('below_watching_threshold');

    // Network error queues offline update cleanly, then flush succeeds!
    let failNetwork = true;
    const patchedCalls: Array<{ url: string; body: string }> = [];
    MalClient.setHttpClientForTest({
      async request<T>(cfg: MalHttpRequestConfig) {
        if (failNetwork) {
          throw new MalHttpTransportError('Network Error');
        }
        patchedCalls.push({ url: cfg.url, body: cfg.data || '' });
        const form = new URLSearchParams(cfg.data || '');
        return {
          status: 200,
          data: {
            status: form.get('status') || 'watching',
            num_episodes_watched: Number(form.get('num_watched_episodes') || 0),
            score: 0,
            updated_at: new Date().toISOString(),
          } as T,
        };
      },
    });

    const queuedRes = await MalSyncService.enqueueOrAutoSyncEpisode({
      animeId: 'frieren-new.9',
      malId: 9001,
      episodeNumber: 3,
      title: 'New Show',
      totalEpisodes: 24,
    });
    expect(queuedRes).toEqual({
      status: 'queued',
      targetStatus: 'watching',
      targetEpisodes: 3,
    });
    expect(MalSyncService.getPendingUpdatesCount()).toBe(1);

    // Same (scopeId, malId, ep) deduped in session
    const dedupRes = await MalSyncService.enqueueOrAutoSyncEpisode({
      animeId: 'frieren-new.9',
      malId: 9001,
      episodeNumber: 3,
      title: 'New Show',
      totalEpisodes: 24,
    });
    expect(dedupRes.status).toBe('deduped');

    failNetwork = false;
    const flushed = await MalSyncService.flushPendingUpdates();
    expect(flushed).toEqual({ flushed: 1, remaining: 0 });
    expect(patchedCalls[0].url).toContain('/anime/9001/my_list_status');
  });

  it('isolates MAL credentials/settings per KuroSync profile and syncs only malAuth + malSettings (never lists/cache)', async () => {
    AppStorage.setString(StorageKeys.SYNC_SERVER_URL, 'https://sync.example.workers.dev');
    AppStorage.setString(StorageKeys.SYNC_DEVICE_TOKEN, 'dev-tok');
    AppStorage.setString(StorageKeys.SYNC_PROFILE_ID, 'prof-1');
    AppStorage.setString(StorageKeys.SYNC_PROFILE_NAME, 'Principale');
    AppStorage.setSyncServerSupportsMalAuth(true, 'https://sync.example.workers.dev');
    SyncManager.reloadFromStorage();

    setStoredMalClientId('prof1client12345678', 'prof-1');
    AppStorage.setObject(StorageKeys.MAL_AUTH_SESSION + '.p.prof-1', {
      accessToken: 'p1_access',
      refreshToken: 'p1_refresh',
      expiresAt: Date.now() + 3_600_000,
      tokenType: 'Bearer',
      username: 'user_p1',
      updatedAt: 2000,
    });
    saveMalSettings(
      { autoSyncMode: 'completed_only', watchingThresholdEnabled: true, watchingThresholdEpisodes: 5 },
      'prof-1',
      true
    );
    // Editing MAL settings in connected scope queues sharedSettings.malSettings (never lists)
    const afterLocalSave = saveMalSettings(
      { watchingThresholdEpisodes: 6 },
      'prof-1',
      false
    );
    expect(afterLocalSave.watchingThresholdEpisodes).toBe(6);
    expect(AppStorage.getPendingSyncMutations().sharedSettings).toBeDefined();
    // Simulate a clean pull before verifying remote overwrite of malSettings
    AppStorage.setObject(StorageKeys.SYNC_PENDING_MUTATIONS, {});
    // Keep separate data in 'local' to prove non-contamination
    AppStorage.setObject(AppStorage.getMalScopedStorageKey(StorageKeys.MAL_AUTH_SESSION, 'local'), {
      accessToken: 'local_access',
      refreshToken: 'local_refresh',
      expiresAt: Date.now() + 3_600_000,
      tokenType: 'Bearer',
      username: 'user_local',
      updatedAt: 1000,
    });

    expect(getMalAuthSyncRecordForScope('prof-1')?.username).toBe('user_p1');
    expect(getMalSettings('local').autoSyncMode).toBe('off');

    const remoteTs = Date.now() + 60_000;
    let pushedPayload: Record<string, unknown> | null = null;
    vi.spyOn(KuroSyncClient.prototype, 'pushDelta').mockImplementation(async (payload) => {
      pushedPayload = payload as unknown as Record<string, unknown>;
      return { ok: true, serverTime: remoteTs, appliedCount: 1 };
    });
    vi.spyOn(KuroSyncClient.prototype, 'pullDelta').mockResolvedValue({
      serverTime: remoteTs,
      deltas: {
        favorites: [],
        continueWatching: [],
        watchHistory: [],
        watchProgress: [],
        searchHistory: [],
        malAuth: {
          profileId: 'prof-1',
          clientId: 'prof1client12345678',
          accessToken: 'p1_access_remote',
          refreshToken: 'p1_refresh_remote',
          expiresAt: Date.now() + 7_200_000,
          tokenType: 'Bearer',
          username: 'user_p1_remote',
          updatedAt: remoteTs,
        },
        sharedSettings: {
          updatedAt: remoteTs,
          malSettings: {
            autoSyncMode: 'episodes',
            autoSyncOnComplete: true,
            watchingThresholdEnabled: true,
            watchingThresholdEpisodes: 8,
            audioPreference: 'sub',
          },
        },
      },
      tombstones: [],
    });

    const syncRes = await SyncManager.performFullSync();
    expect(syncRes.ok).toBe(true);
    expect(pushedPayload).not.toBeNull();
    expect(JSON.stringify(pushedPayload)).not.toContain('malListCache');
    expect(JSON.stringify(pushedPayload)).not.toContain('watchedHighwater');
    expect(MalAuthService.getSession('prof-1')?.username).toBe('user_p1_remote');
    expect(getMalSettings('prof-1')).toMatchObject({
      autoSyncMode: 'episodes',
      watchingThresholdEpisodes: 8,
      audioPreference: 'sub',
    });
    // Local profile stayed untouched
    expect(MalAuthService.getSession('local')?.username).toBe('user_local');

    // Explicit logout records tombstone 'mal_auth'
    MalAuthService.logout();
    const deletions = AppStorage.getPendingSyncDeletions();
    expect(deletions.some((d) => d.type === 'mal_auth' && d.key === 'default')).toBe(true);
  });

  it('renders MalConnectCard, MalView, DiffModal, SettingsModal, Picker, StatusPill and SummaryCard cleanly', async () => {
    // 1. Disconnected MalConnectCard
    const { unmount: unmountConnect } = renderWithProviders(<MalConnectCard />);
    expect(screen.getByTestId('mal-connect-card')).toBeInTheDocument();
    expect(screen.getByTestId('mal-mode-loopback')).toBeInTheDocument();
    expect(screen.getByTestId('mal-mode-deeplink')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /COME OTTENERE IL CLIENT ID/i }));
    expect(screen.getByText(/127\.0\.0\.1:43821\/mal-callback/i)).toBeInTheDocument();
    unmountConnect();

    // 2. Connected MalView + DiffModal + SettingsModal + SummaryCard
    setStoredMalClientId('client1234567890abcdef');
    AppStorage.setObject(AppStorage.getMalScopedStorageKey(StorageKeys.MAL_AUTH_SESSION, 'local'), {
      accessToken: 'tok_ui',
      refreshToken: 'ref_ui',
      expiresAt: Date.now() + 3_600_000,
      tokenType: 'Bearer',
      username: 'desktop_mal',
      userId: 101,
      updatedAt: Date.now(),
    });
    saveMalListCache({
      watching: [
        {
          malId: 52991,
          title: 'Sousou no Frieren',
          status: 'watching',
          score: 10,
          watchedEpisodes: 14,
          numEpisodes: 28,
          mediaType: 'TV',
        },
      ],
      plan_to_watch: [
        {
          malId: 21,
          title: 'One Piece',
          status: 'plan_to_watch',
          score: 0,
          watchedEpisodes: 0,
          numEpisodes: 0,
        },
      ],
      completed: [],
      updatedAt: Date.now(),
    });

    vi.spyOn(MalClient, 'fetchAllTrackedLists').mockResolvedValue(
      AppStorage.getObject(AppStorage.getMalScopedStorageKey(StorageKeys.MAL_LIST_CACHE, 'local'))!
    );
    vi.spyOn(MalClient, 'getAnimeUserStatus').mockResolvedValue({
      malId: 52991,
      title: 'Sousou no Frieren',
      numEpisodes: 28,
      listEntry: {
        malId: 52991,
        title: 'Sousou no Frieren',
        status: 'watching',
        score: 10,
        watchedEpisodes: 14,
        numEpisodes: 28,
      },
    });

    const { unmount: unmountView } = renderWithProviders(
      <div>
        <MalView />
        <MalStatusPill anime={makeDetail({ id: 'frieren.1', title: 'Frieren', malId: 52991 })} />
        <MalSyncSummaryCard onOpenMalScreen={vi.fn()} />
      </div>
    );

    await waitFor(() => expect(screen.getByText('Sousou no Frieren')).toBeInTheDocument());
    expect(screen.getAllByText(/@desktop_mal/i).length).toBeGreaterThan(0);

    // Switch tab to Plan to Watch
    fireEvent.click(screen.getByTestId('mal-tab-plan_to_watch'));
    await waitFor(() => expect(screen.getByText('One Piece')).toBeInTheDocument());

    // Open Settings Modal and toggle watching threshold
    fireEvent.click(screen.getByTestId('mal-settings-open-btn'));
    await waitFor(() => expect(screen.getByTestId('mal-settings-modal')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('mal-threshold-toggle'));
    expect(getMalSettings().watchingThresholdEnabled).toBe(true);
    fireEvent.click(screen.getByLabelText('CHIUDI IMPOSTAZIONI MYANIMELIST'));

    // Status pill opens MalEntrySheet
    await waitFor(() => expect(screen.getByTestId('mal-status-pill')).toHaveTextContent('EP. 14/28'));
    fireEvent.click(screen.getByTestId('mal-status-pill'));
    await waitFor(() => expect(screen.getByTestId('mal-entry-sheet')).toBeInTheDocument());
    unmountView();
  });

  it('supports MalSyncDiffModal & MalMatchPickerModal and routes kurotv://mal-callback inside AppShell', async () => {
    const onApplied = vi.fn();
    vi.spyOn(MalClient, 'updateAnimeListStatus').mockResolvedValue({
      status: 'completed',
      score: 0,
      watchedEpisodes: 12,
    });

    const { unmount } = renderWithProviders(
      <div>
        <MalSyncDiffModal
          isVisible={true}
          onClose={vi.fn()}
          diff={{
            proposals: [
              {
                malId: 57334,
                animeId: 'dandadan.1',
                animeIds: ['dandadan.1'],
                title: 'DanDaDan',
                currentMalStatus: 'watching',
                currentMalEpisodes: 5,
                targetStatus: 'completed',
                targetEpisodes: 12,
                totalEpisodes: 12,
                reason: 'complete_series',
                selected: true,
              },
            ],
            unmapped: [],
            alreadySyncedCount: 0,
          }}
          isLoadingDiff={false}
          onProposalsApplied={onApplied}
          onIgnoredChanged={vi.fn()}
        />
        <MalMatchPickerModal
          isVisible={true}
          entry={{
            malId: 52991,
            title: 'Frieren',
            status: 'watching',
            score: 0,
            watchedEpisodes: 1,
            numEpisodes: 28,
          }}
          reason="multiple_variants"
          initialCandidates={[
            { id: 'frieren-sub.1', title: 'Frieren SUB', thumbnail: '', audio: 'sub', exactMalMatch: true },
            { id: 'frieren-ita.1', title: 'Frieren ITA', thumbnail: '', audio: 'ita', exactMalMatch: true },
          ]}
          onClose={vi.fn()}
          onSelectCandidate={vi.fn()}
        />
      </div>
    );

    fireEvent.click(screen.getByTestId('mal-diff-apply-btn'));
    await waitFor(() => expect(screen.getByText('CONFERMA INVIO A MAL')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'SINCRONIZZA' }));
    await waitFor(() => expect(onApplied).toHaveBeenCalledWith(expect.objectContaining({ succeeded: 1 })));
    expect(screen.getByText('Frieren ITA')).toBeInTheDocument();
    unmount();

    // AppShell deep-link routing for kurotv://mal-callback
    const cbSpy = vi.spyOn(MalAuthService, 'handleCallbackUrl').mockResolvedValue({ ok: true });
    render(<App />);
    await waitFor(() =>
      expect(screen.getByText(`V${CURRENT_CHANGELOG.version}`)).toBeInTheDocument()
    );
    window.dispatchEvent(
      new CustomEvent('kuro:deep-link', {
        detail: ['kurotv://mal-callback?code=dl_code&state=dl_state'],
      })
    );
    await waitFor(() =>
      expect(cbSpy).toHaveBeenCalledWith('kurotv://mal-callback?code=dl_code&state=dl_state')
    );

    // Ensure static clean constraints (no clearMalListCache/window.confirm misuse)
    clearMalListCache('local');
  });
});
