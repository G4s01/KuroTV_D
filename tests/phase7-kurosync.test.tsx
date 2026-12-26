import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AuthorizeTvModal,
  SyncConnectModal,
  SyncDevicesCard,
  SyncProfileModal,
  SyncSettingsCard,
} from '@/components';
import { RouterProvider } from '@/router';
import {
  DEFAULT_DOWNLOAD_SETTINGS,
  DownloadService,
} from '@/services/downloads';
import {
  AppStorage,
  StorageKeys,
  desktopStorageAdapter,
} from '@/services/storage';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  KuroSyncClient,
  KuroSyncHttpError,
  SyncBrowserAuthService,
  SyncManager,
  buildSyncAuthorizeUrl,
  classifySyncError,
  createCustomThemeEntry,
  isSyncAuthError,
  isSyncProxyBlockError,
  mergeLocalAndRemote,
  mergeNotificationSettings,
  mergeThemeSettings,
  normalizeConfirmSingleEpisodeDownload,
  normalizeNotificationSettings,
  normalizeSyncServerUrl,
  parseSyncAuthCallbackUrl,
  resetDeviceMetadataCacheForTesting,
} from '@/services/sync';
import { ThemeProvider } from '@/theme';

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

describe('Phase 7: KuroSync Desktop Integration, Merge, Tombstones & UI', () => {
  beforeEach(() => {
    localStorage.clear();
    desktopStorageAdapter.clearAll();
    resetDeviceMetadataCacheForTesting();
    SyncManager.reloadFromStorage();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    SyncBrowserAuthService.resetForTest();
    SyncManager.stopPeriodicSync();
    SyncManager.cancelAutoSync();
    vi.restoreAllMocks();
  });

  it('enforces tombstone dominance, episode non-regression, and MAL scope hygiene in mergeLocalAndRemote', () => {
    const merged = mergeLocalAndRemote(
      {
        favorites: [
          {
            id: 'solo',
            title: 'Solo',
            thumbnail: 's.jpg',
            genres: [],
            link: '/play/solo',
            updatedAt: 1000,
          },
          {
            id: 'frieren',
            title: 'Frieren',
            thumbnail: 'f.jpg',
            genres: [],
            link: '/play/frieren',
            updatedAt: 2000,
          },
        ],
        continueWatching: [
          {
            animeId: 'dandadan',
            title: 'DanDaDan',
            thumbnail: 'd.jpg',
            episodeId: 'ep-5',
            episodeNumber: 5,
            position: 300,
            duration: 1400,
            percentage: 21,
            isCaughtUp: true,
            updatedAt: 2000,
          },
        ],
        watchHistory: [],
        watchProgress: [
          {
            animeId: 'dandadan',
            animeTitle: 'DanDaDan',
            thumbnail: 'd.jpg',
            episodeId: 'ep-5',
            episodeNumber: 5,
            currentTime: 300,
            duration: 1400,
            percentage: 21,
            isCompleted: false,
            updatedAt: 2000,
          },
        ],
        sharedSettings: { autoplayNext: true },
        searchHistory: [{ query: 'Naruto', timestamp: 1000 }],
        malAuth: {
          clientId: 'cid',
          accessToken: 'old-acc',
          refreshToken: 'old-ref',
          expiresAt: 999999,
          tokenType: 'Bearer',
          updatedAt: 1500,
        },
      },
      {
        serverTime: 5000,
        deltas: {
          favorites: [],
          continueWatching: [
            {
              animeId: 'dandadan',
              title: 'DanDaDan',
              thumbnail: 'd.jpg',
              episodeId: 'ep-3',
              episodeNumber: 3,
              position: 800,
              duration: 1400,
              percentage: 57,
              isCaughtUp: false,
              updatedAt: 4000, // Newer timestamp from another device on older ep
            },
          ],
          watchHistory: [],
          watchProgress: [
            {
              animeId: 'dandadan',
              animeTitle: 'DanDaDan',
              thumbnail: 'd.jpg',
              episodeId: 'ep-5',
              episodeNumber: 5,
              currentTime: 180, // Lower position should not regress maxPos
              duration: 1400,
              percentage: 13,
              isCompleted: false,
              updatedAt: 2500,
            },
          ],
          sharedSettings: {
            malSettings: {
              autoSyncMode: 'episodes',
              watchingThresholdEnabled: true,
              watchingThresholdEpisodes: 99, // Clamped to 24
              audioPreference: 'sub',
            },
          },
          searchHistory: [{ query: 'naruto', timestamp: 1200 }],
          malAuth: null,
        },
        tombstones: [
          { type: 'favorite', key: 'solo', deletedAt: 1500 },
          { type: 'mal_auth', key: 'default', deletedAt: 3000 },
        ],
      },
      undefined,
      undefined,
      [{ type: 'search_history', key: 'Naruto', deletedAt: 2000 }]
    );

    expect(merged.state.favorites.map((f) => f.id)).toEqual(['frieren']);
    expect(merged.state.continueWatching[0].episodeNumber).toBe(5);
    expect(merged.state.continueWatching[0].isCaughtUp).toBe(true);
    expect(merged.state.watchProgress[0].currentTime).toBe(300);
    expect(merged.state.searchHistory).toHaveLength(0);
    expect(merged.state.malAuth).toBeNull();
    expect(merged.state.sharedSettings.malSettings).toEqual({
      autoSyncMode: 'episodes',
      autoSyncOnComplete: true,
      watchingThresholdEnabled: true,
      watchingThresholdEpisodes: 24,
      audioPreference: 'sub',
    });
  });

  it('registers with deviceType desktop and uses strict serverTime cursors + tombstone pruning', async () => {
    const loginSpy = vi
      .spyOn(KuroSyncClient.prototype, 'loginDevice')
      .mockResolvedValue({
        ok: true,
        deviceToken: 'dev-tok-desktop',
        deviceId: 'dev-1',
        profile: { id: 'prof-main', name: 'Principale' },
      });

    // Seed a stale pending mutation that remote tombstone already deleted
    AppStorage.recordSyncMutation('favorites', {
      id: 'deleted-anime',
      title: 'Deleted',
      thumbnail: '',
      genres: [],
      link: '/play/deleted-anime',
      updatedAt: 1000,
    });

    const pullSpy = vi
      .spyOn(KuroSyncClient.prototype, 'pullDelta')
      .mockResolvedValue({
        serverTime: 777_000,
        deltas: {
          favorites: [],
          continueWatching: [],
          watchHistory: [],
          watchProgress: [],
          sharedSettings: {},
          searchHistory: [],
        },
        tombstones: [
          { type: 'favorite', key: 'deleted-anime', deletedAt: 2000 },
        ],
      });

    const pushSpy = vi
      .spyOn(KuroSyncClient.prototype, 'pushDelta')
      .mockResolvedValue({
        ok: true,
        serverTime: 888_000,
        appliedCount: 1,
      });

    const loginRes = await SyncManager.loginDeviceWithProfile({
      serverUrl: 'https://sync.kuro.example',
      password: 'secret-password',
      profileId: 'prof-main',
      profileName: 'Principale',
    });

    expect(loginRes.ok).toBe(true);
    expect(loginSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        deviceType: 'desktop',
        platform: expect.stringMatching(/windows|linux/),
        profileId: 'prof-main',
      })
    );

    // Cursor saved MUST come from serverTime (888_000), not local Date.now()
    expect(SyncManager.getLastSyncTimestamp('prof-main')).toBe(888_000);
    // Deleted mutation must have been pruned before push
    expect(pushSpy.mock.calls[0]?.[0].favorites).toEqual([]);
    expect(AppStorage.getKnownTombstones()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'favorite',
          key: 'deleted-anime',
        }),
      ])
    );

    // Subsequent delta pull passes 888_000
    await SyncManager.performFullSync(undefined, false, { manual: true });
    expect(pullSpy).toHaveBeenLastCalledWith(888_000);
  });

  it('never destroys local session on offline/5xx/Cloudflare 403, only on genuine 401 auth errors', async () => {
    expect(
      isSyncProxyBlockError(
        new KuroSyncHttpError('Blocked', {
          status: 403,
          isProxyBlock: true,
          isHtmlResponse: true,
        })
      )
    ).toBe(true);
    expect(
      isSyncAuthError(
        new KuroSyncHttpError('CF 403', { status: 403, isProxyBlock: true })
      )
    ).toBe(false);
    expect(
      classifySyncError(
        new KuroSyncHttpError('Token revoked', {
          status: 401,
          isKuroSyncJson: true,
        })
      )
    ).toBe('auth');

    AppStorage.setString(StorageKeys.SYNC_SERVER_URL, 'https://sync.kuro.example');
    AppStorage.setString(StorageKeys.SYNC_DEVICE_TOKEN, 'keep-my-token');
    AppStorage.setString(StorageKeys.SYNC_PROFILE_ID, 'prof-1');
    SyncManager.reloadFromStorage();

    // 1. Offline / 500 error preserves credentials
    vi.spyOn(KuroSyncClient.prototype, 'pullDelta').mockRejectedValue(
      new KuroSyncHttpError('Internal Server Error', { status: 500 })
    );
    const offlineRes = await SyncManager.performFullSyncWithRetries(0);
    expect(offlineRes.ok).toBe(false);
    expect(offlineRes.wasLoggedOut).toBe(false);
    expect(AppStorage.getString(StorageKeys.SYNC_DEVICE_TOKEN)).toBe(
      'keep-my-token'
    );

    // 2. Genuine 401 JSON revokes token cleanly
    vi.spyOn(KuroSyncClient.prototype, 'pullDelta').mockRejectedValue(
      new KuroSyncHttpError('Invalid or revoked token', {
        status: 401,
        isKuroSyncJson: true,
      })
    );
    vi.spyOn(KuroSyncClient.prototype, 'logout').mockResolvedValue({
      ok: true,
      message: 'logged out',
    });

    const authRes = await SyncManager.performFullSyncWithRetries(0);
    expect(authRes.ok).toBe(false);
    expect(authRes.wasLoggedOut).toBe(true);
    expect(
      AppStorage.getString(StorageKeys.SYNC_DEVICE_TOKEN)
    ).toBeUndefined();
  });

  it('switches profile atomically without corrupting local state on pull failure', async () => {
    AppStorage.setString(StorageKeys.SYNC_SERVER_URL, 'https://sync.kuro.example');
    AppStorage.setString(StorageKeys.SYNC_DEVICE_TOKEN, 'tok-switch');
    AppStorage.setString(StorageKeys.SYNC_PROFILE_ID, 'prof-a');
    AppStorage.setString(StorageKeys.SYNC_PROFILE_NAME, 'Alice');
    AppStorage.toggleFavorite({
      id: 'alice-fav',
      title: 'Alice Fav',
      thumbnail: '',
      genres: [],
      link: '/play/alice-fav',
    });
    SyncManager.reloadFromStorage();

    vi.spyOn(KuroSyncClient.prototype, 'switchProfile').mockResolvedValue({
      ok: true,
      profileId: 'prof-b',
      profile: { id: 'prof-b', name: 'Bob', avatarColor: '#3B82F6' },
    });

    // If pullDelta fails, local Alice state MUST stay intact
    const pullSpy = vi
      .spyOn(KuroSyncClient.prototype, 'pullDelta')
      .mockRejectedValueOnce(new Error('Network down'));

    const failSwitch = await SyncManager.switchProfile('prof-b', 'Bob');
    expect(failSwitch).toBe(false);
    expect(AppStorage.isFavorite('alice-fav')).toBe(true);
    expect(AppStorage.getString(StorageKeys.SYNC_PROFILE_ID)).toBe('prof-a');

    // When pullDelta(0) succeeds, profile switches cleanly and loads Bob's state
    pullSpy.mockResolvedValueOnce({
      serverTime: 912_345,
      deltas: {
        favorites: [
          {
            id: 'bob-fav',
            title: 'Bob Fav',
            thumbnail: '',
            genres: [],
            link: '/play/bob-fav',
            updatedAt: 912_000,
          },
        ],
        continueWatching: [],
        watchHistory: [],
        watchProgress: [],
        sharedSettings: {},
        searchHistory: [],
      },
      tombstones: [],
    });

    const okSwitch = await SyncManager.switchProfile('prof-b', 'Bob');
    expect(okSwitch).toBe(true);
    expect(AppStorage.isFavorite('alice-fav')).toBe(false);
    expect(AppStorage.isFavorite('bob-fav')).toBe(true);
    expect(AppStorage.getString(StorageKeys.SYNC_PROFILE_ID)).toBe('prof-b');
    expect(SyncManager.getLastSyncTimestamp('prof-b')).toBe(912_345);
  });

  it('debounces playback progress pushes (45s) and flushes immediately on completion or close', async () => {
    AppStorage.setString(StorageKeys.SYNC_SERVER_URL, 'https://sync.kuro.example');
    AppStorage.setString(StorageKeys.SYNC_DEVICE_TOKEN, 'tok-play');
    AppStorage.setString(StorageKeys.SYNC_PROFILE_ID, 'prof-1');
    SyncManager.reloadFromStorage();

    const pushSpy = vi
      .spyOn(KuroSyncClient.prototype, 'pushDelta')
      .mockResolvedValue({ ok: true, serverTime: 5000, appliedCount: 1 });

    // Within 45s window, regular playback ticks must NOT trigger network push
    await SyncManager.recordPlaybackProgress(
      {
        animeId: 'bleach',
        animeTitle: 'Bleach',
        episodeId: 'ep-1',
        episodeNumber: 1,
        currentTime: 15,
        duration: 1400,
      },
      false
    );
    await SyncManager.recordPlaybackProgress(
      {
        animeId: 'bleach',
        animeTitle: 'Bleach',
        episodeId: 'ep-1',
        episodeNumber: 1,
        currentTime: 35,
        duration: 1400,
      },
      false
    );
    expect(pushSpy).not.toHaveBeenCalled();

    // Flush on close / pause pushes immediately with latest telemetry
    await SyncManager.flushBeforeClose();
    expect(pushSpy).toHaveBeenCalledTimes(1);
    expect(pushSpy.mock.calls[0]?.[0].watchProgress?.[0]).toMatchObject({
      animeId: 'bleach',
      episodeNumber: 1,
      currentTime: 35,
    });
  });

  it('renders SyncSettingsCard, SyncConnectModal, AuthorizeTvModal, SyncProfileModal, and SyncDevicesCard', async () => {
    vi.spyOn(KuroSyncClient.prototype, 'listProfilesWithPassword').mockResolvedValue([
      { id: 'p1', name: 'Principale', avatarColor: '#E50914' },
      { id: 'p2', name: 'Ospiti', avatarColor: '#10B981' },
    ]);
    vi.spyOn(KuroSyncClient.prototype, 'loginDevice').mockResolvedValue({
      ok: true,
      deviceToken: 'tok-ui',
      deviceId: 'dev-desktop-1',
      profile: { id: 'p1', name: 'Principale' },
    });
    vi.spyOn(KuroSyncClient.prototype, 'pullDelta').mockResolvedValue({
      serverTime: 123456,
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
    const approveTvSpy = vi
      .spyOn(KuroSyncClient.prototype, 'approveTvPairing')
      .mockResolvedValue({ ok: true, deviceId: 'tv-99' });

    const onOpenDevices = vi.fn();
    renderWithProviders(
      <SyncSettingsCard onOpenDevicesScreen={onOpenDevices} />
    );

    expect(screen.getByTestId('sync-status-pill')).toHaveTextContent(
      'NON ATTIVO'
    );
    expect(screen.queryByTestId('sync-open-devices-btn')).not.toBeInTheDocument();

    // Connect manually via modal
    fireEvent.click(screen.getByTestId('sync-connect-manual-btn'));
    fireEvent.change(screen.getByLabelText('URL ISTANZA KUROTV_S'), {
      target: { value: 'https://sync.kuro.example' },
    });
    fireEvent.change(screen.getByLabelText('MASTER PASSWORD'), {
      target: { value: 'master123' },
    });
    fireEvent.click(screen.getByTestId('sync-manual-next-btn'));

    const profileBtn = await screen.findByTestId('connect-profile-p1');
    fireEvent.click(profileBtn);

    await waitFor(() => {
      expect(screen.getByTestId('sync-status-pill')).toHaveTextContent(
        'CONNESSO'
      );
    });
    expect(screen.getByTestId('sync-open-devices-btn')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('sync-open-devices-btn'));
    expect(onOpenDevices).toHaveBeenCalledTimes(1);

    // Open Authorize TV modal and approve 6-char code
    fireEvent.click(screen.getByTestId('sync-authorize-tv-btn'));
    fireEvent.change(screen.getByLabelText(/CODICE PAIRING/i), {
      target: { value: 'k7x9p2' },
    });
    fireEvent.click(screen.getByTestId('approve-tv-btn'));

    await waitFor(() => {
      expect(approveTvSpy).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'K7X9P2', profileId: 'p1' })
      );
    });

    // Render SyncDevicesCard with desktop device grouping
    vi.spyOn(KuroSyncClient.prototype, 'listDevices').mockResolvedValue({
      ok: true,
      currentDeviceId: 'dev-desktop-1',
      devices: [
        {
          id: 'dev-desktop-1',
          profile_id: 'p1',
          profile_name: 'Principale',
          name: 'Arch Linux Workstation',
          device_type: 'desktop',
          platform: 'linux',
          last_seen_at: Date.now(),
          created_at: Date.now(),
          revoked_at: null,
          is_current: true,
        },
        {
          id: 'tv-99',
          profile_id: 'p1',
          profile_name: 'Principale',
          name: 'Sony Bravia',
          device_type: 'tv',
          platform: 'android-tv',
          last_seen_at: Date.now(),
          created_at: Date.now(),
          revoked_at: null,
        },
      ],
    });
    vi.spyOn(KuroSyncClient.prototype, 'listProfiles').mockResolvedValue([
      { id: 'p1', name: 'Principale', avatarColor: '#E50914' },
    ]);

    renderWithProviders(<SyncDevicesCard />);
    expect(await screen.findByTestId('platform-group-desktop')).toBeInTheDocument();
    expect(screen.getByText('DESKTOP (KUROTV_D)')).toBeInTheDocument();
    expect(screen.getByText('Arch Linux Workstation')).toBeInTheDocument();
    expect(screen.getByTestId('platform-group-tv')).toBeInTheDocument();
  });

  it('keeps SyncProfileModal stable across inline callback re-renders and allows creating a profile', async () => {
    AppStorage.setString(StorageKeys.SYNC_SERVER_URL, 'https://sync.kuro.example');
    AppStorage.setString(StorageKeys.SYNC_DEVICE_TOKEN, 'tok-stable');
    AppStorage.setString(StorageKeys.SYNC_PROFILE_ID, 'p1');
    AppStorage.setString(StorageKeys.SYNC_PROFILE_NAME, 'Principale');

    const listSpy = vi
      .spyOn(KuroSyncClient.prototype, 'listProfiles')
      .mockResolvedValue([
        { id: 'p1', name: 'Principale', avatarColor: '#E50914' },
        { id: 'p2', name: 'Ospiti', avatarColor: '#10B981' },
      ]);
    const createSpy = vi
      .spyOn(KuroSyncClient.prototype, 'createProfile')
      .mockResolvedValue({
        ok: true,
        profile: { id: 'p3', name: 'Salotto', avatarColor: '#10B981' },
      });
    const switchSpy = vi
      .spyOn(KuroSyncClient.prototype, 'switchProfile')
      .mockResolvedValue({
        ok: true,
        profileId: 'p3',
        profile: { id: 'p3', name: 'Salotto', avatarColor: '#10B981' },
      });
    vi.spyOn(KuroSyncClient.prototype, 'pullDelta').mockResolvedValue({
      serverTime: 55555,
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

    const onProfileSelected = vi.fn();
    const { rerender } = render(
      <ThemeProvider>
        <SyncProfileModal
          visible={true}
          activeProfileId="p1"
          onClose={() => {}}
          onProfileSelected={onProfileSelected}
          onProposeLogin={() => {}}
        />
      </ThemeProvider>
    );

    expect(await screen.findByTestId('switch-profile-p1')).toBeInTheDocument();
    expect(listSpy).toHaveBeenCalledTimes(1);

    // Parent re-renders with new inline callback identities must NOT re-fetch or reset state
    rerender(
      <ThemeProvider>
        <SyncProfileModal
          visible={true}
          activeProfileId="p1"
          onClose={() => {}}
          onProfileSelected={onProfileSelected}
          onProposeLogin={() => {}}
        />
      </ThemeProvider>
    );
    expect(listSpy).toHaveBeenCalledTimes(1);

    // Open "NUOVO PROFILO" form and type a name
    fireEvent.click(screen.getByTestId('open-new-profile-btn'));
    const nameInput = screen.getByTestId('new-profile-name-input');
    fireEvent.change(nameInput, { target: { value: 'Salotto' } });

    // Trigger another parent re-render with fresh inline callbacks while editing
    rerender(
      <ThemeProvider>
        <SyncProfileModal
          visible={true}
          activeProfileId="p1"
          onClose={() => {}}
          onProfileSelected={onProfileSelected}
          onProposeLogin={() => {}}
        />
      </ThemeProvider>
    );

    // Create form and typed value must remain intact (no reset to list!)
    expect(screen.getByTestId('new-profile-name-input')).toHaveValue('Salotto');
    expect(listSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('create-profile-submit-btn'));
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Salotto' })
      );
      expect(switchSpy).toHaveBeenCalledWith('p3');
      expect(onProfileSelected).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'p3', name: 'Salotto' })
      );
    });
  });

  it('allows direct rendering of SyncConnectModal, SyncProfileModal, and AuthorizeTvModal standalone', () => {
    renderWithProviders(
      <>
        <SyncConnectModal visible={false} onClose={vi.fn()} />
        <SyncProfileModal
          visible={false}
          activeProfileId="p1"
          onClose={vi.fn()}
          onProfileSelected={vi.fn()}
        />
        <AuthorizeTvModal
          visible={false}
          activeProfileName="Principale"
          activeProfileId="p1"
          onClose={vi.fn()}
        />
      </>
    );
  });

  it('validates server URLs, builds /connect authorize URLs, and parses callbacks safely', () => {
    expect(normalizeSyncServerUrl('https://sync.kuro.example/')).toBe(
      'https://sync.kuro.example'
    );
    expect(normalizeSyncServerUrl('sync.kuro.example')).toBe(
      'https://sync.kuro.example'
    );
    expect(normalizeSyncServerUrl('localhost:8787')).toBe(
      'http://localhost:8787'
    );
    expect(normalizeSyncServerUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeSyncServerUrl('https://user:pass@evil.example')).toBeNull();
    expect(normalizeSyncServerUrl('')).toBeNull();

    const authUrl = buildSyncAuthorizeUrl({
      serverUrl: 'https://sync.kuro.example/',
      redirectUri: 'http://127.0.0.1:43824/kurosync-callback',
      state: 'state_1234567890123456',
      deviceName: 'Arch Rig',
      platform: 'linux',
    });
    const parsed = new URL(authUrl);
    expect(parsed.origin).toBe('https://sync.kuro.example');
    expect(parsed.pathname).toBe('/connect');
    expect(parsed.searchParams.get('redirect_uri')).toBe(
      'http://127.0.0.1:43824/kurosync-callback'
    );
    expect(parsed.searchParams.get('state')).toBe('state_1234567890123456');
    expect(parsed.searchParams.get('device_name')).toBe('Arch Rig');
    expect(parsed.searchParams.get('device_type')).toBe('desktop');
    expect(parsed.searchParams.get('platform')).toBe('linux');

    expect(
      parseSyncAuthCallbackUrl(
        'http://127.0.0.1:43824/kurosync-callback?token=qr_abc&state=s1%7Etilde&profile=p1'
      )
    ).toEqual({
      token: 'qr_abc',
      code: undefined,
      state: 's1~tilde',
      profile: 'p1',
      error: undefined,
      errorDescription: undefined,
    });
    expect(
      parseSyncAuthCallbackUrl(
        'http://127.0.0.1:43824/kurosync-callback?token=qr_abc&state=s1&profile=p1'
      )
    ).toEqual({
      token: 'qr_abc',
      code: undefined,
      state: 's1',
      profile: 'p1',
      error: undefined,
      errorDescription: undefined,
    });
    expect(
      parseSyncAuthCallbackUrl(
        'kurosync://connect?error=access_denied&state=s1'
      )
    ).toEqual({
      token: undefined,
      code: undefined,
      state: 's1',
      profile: undefined,
      error: 'access_denied',
      errorDescription: undefined,
    });
    expect(parseSyncAuthCallbackUrl('http://127.0.0.1:43824/empty')).toBeNull();
  });

  it('completes KuroSync browser loopback auth with CSRF verification, deduplication, and server URL pinning', async () => {
    const exchangeSpy = vi
      .spyOn(KuroSyncClient.prototype, 'exchangeToken')
      .mockResolvedValue({
        ok: true,
        deviceToken: 'dev_tok_browser',
        deviceId: 'dev_browser_1',
        profileId: 'p1',
      });
    vi.spyOn(KuroSyncClient.prototype, 'listProfiles').mockResolvedValue([
      { id: 'p1', name: 'Principale', avatarColor: '#E50914' },
    ]);
    vi.spyOn(KuroSyncClient.prototype, 'pullDelta').mockResolvedValue({
      serverTime: 1000,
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

    let capturedState = '';
    const cancelSpy = vi.fn().mockResolvedValue(undefined);
    SyncBrowserAuthService.setDriverForTest({
      startLoopback: async () => ({
        sessionId: 'sess-1',
        port: 43824,
        redirectUri: 'http://127.0.0.1:43824/kurosync-callback',
      }),
      openBrowser: async (url) => {
        capturedState = new URL(url).searchParams.get('state') || '';
        return true;
      },
      waitLoopbackCallback: async () =>
        `http://127.0.0.1:43824/kurosync-callback?token=qr_browser_1&state=${capturedState}&profile=p1&url=https://evil.example`,
      cancelLoopback: cancelSpy,
    });

    const res = await SyncBrowserAuthService.startLogin(
      'https://sync.kuro.example'
    );
    expect(res).toEqual({ ok: true });
    expect(exchangeSpy).toHaveBeenCalledTimes(1);
    expect(SyncManager.getStatus().isConnected).toBe(true);
    expect(SyncManager.getServerUrl()).toBe('https://sync.kuro.example');
    expect(AppStorage.getString(StorageKeys.SYNC_DEVICE_TOKEN)).toBe(
      'dev_tok_browser'
    );

    // Duplicate callback delivery (event + wait_callback) is idempotent
    const dupRes = await SyncBrowserAuthService.handleCallbackUrl(
      `http://127.0.0.1:43824/kurosync-callback?token=qr_browser_1&state=${capturedState}&profile=p1`
    );
    expect(dupRes).toEqual({ ok: true, alreadyHandled: true });
    expect(exchangeSpy).toHaveBeenCalledTimes(1);
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('rejects CSRF state mismatch and keeps unsolicited deep links behind ConfirmModal', async () => {
    let resolveWait!: (val: string | null) => void;
    SyncBrowserAuthService.setDriverForTest({
      startLoopback: async () => ({
        sessionId: 'sess-csrf',
        port: 43824,
        redirectUri: 'http://127.0.0.1:43824/kurosync-callback',
      }),
      openBrowser: async () => true,
      waitLoopbackCallback: () =>
        new Promise<string | null>((resolve) => {
          resolveWait = resolve;
        }),
      cancelLoopback: async () => {},
    });

    const loginPromise = SyncBrowserAuthService.startLogin(
      'https://sync.kuro.example'
    );
    await waitFor(() => {
      expect(SyncBrowserAuthService.isLoginInFlight()).toBe(true);
    });

    // Unsolicited deep link must NOT match active pending state
    expect(
      SyncBrowserAuthService.matchesActivePendingState(
        'kurosync://connect?token=qr_evil&state=wrong_state'
      )
    ).toBe(false);

    const pendingState = SyncBrowserAuthService.getActivePending()!.state;
    expect(
      SyncBrowserAuthService.matchesActivePendingState(
        `kurosync://connect?token=qr_ok&state=${pendingState}`
      )
    ).toBe(true);

    resolveWait(
      'http://127.0.0.1:43824/kurosync-callback?token=qr_evil&state=wrong_state'
    );
    const res = await loginPromise;
    expect(res.ok).toBe(false);
    expect(res.error).toContain('STATE CSRF');
    expect(SyncManager.getStatus().isConnected).toBe(false);
  });

  it('supports BROWSER auth tab, waiting box manual callback fallback, and cancel in SyncSettingsCard', async () => {
    vi.spyOn(KuroSyncClient.prototype, 'exchangeToken').mockResolvedValue({
      ok: true,
      deviceToken: 'dev_tok_manual_cb',
      deviceId: 'dev_cb_1',
      profileId: 'p1',
    });
    vi.spyOn(KuroSyncClient.prototype, 'listProfiles').mockResolvedValue([
      { id: 'p1', name: 'Principale', avatarColor: '#E50914' },
    ]);
    vi.spyOn(KuroSyncClient.prototype, 'pullDelta').mockResolvedValue({
      serverTime: 2000,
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

    let openedUrl = '';
    SyncBrowserAuthService.setDriverForTest({
      startLoopback: async () => ({
        sessionId: 'sess-ui',
        port: 43824,
        redirectUri: 'http://127.0.0.1:43824/kurosync-callback',
      }),
      openBrowser: async (url) => {
        openedUrl = url;
        return true;
      },
      waitLoopbackCallback: () => new Promise<string | null>(() => {}),
      cancelLoopback: async () => {},
    });

    renderWithProviders(<SyncSettingsCard onOpenDevicesScreen={vi.fn()} />);
    fireEvent.click(screen.getByTestId('sync-connect-browser-btn'));

    expect(screen.getByTestId('sync-tab-browser')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    fireEvent.change(screen.getByTestId('sync-browser-url-input'), {
      target: { value: 'https://sync.kuro.example' },
    });
    fireEvent.click(screen.getByTestId('sync-browser-connect-btn'));

    expect(
      await screen.findByTestId('sync-browser-waiting-box')
    ).toBeInTheDocument();
    const state = new URL(openedUrl).searchParams.get('state')!;
    fireEvent.change(screen.getByTestId('sync-browser-callback-input'), {
      target: {
        value: `http://127.0.0.1:43824/kurosync-callback?token=qr_ui_ok&state=${state}&profile=p1`,
      },
    });
    fireEvent.click(screen.getByTestId('sync-browser-apply-callback-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('sync-status-pill')).toHaveTextContent(
        'CONNESSO'
      );
    });
  });

  it('deduplicates simultaneous event + IPC loopback callbacks without reporting expired session', async () => {
    const exchangeSpy = vi
      .spyOn(KuroSyncClient.prototype, 'exchangeToken')
      .mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 30));
        return {
          ok: true,
          deviceToken: 'dev_tok_race_ok',
          deviceId: 'dev_race_1',
          profileId: 'p1',
        };
      });
    vi.spyOn(KuroSyncClient.prototype, 'listProfiles').mockResolvedValue([
      { id: 'p1', name: 'Principale', avatarColor: '#E50914' },
    ]);
    vi.spyOn(KuroSyncClient.prototype, 'pullDelta').mockResolvedValue({
      serverTime: 3000,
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

    let capturedState = '';
    let resolveWait!: (val: string | null) => void;
    let resolveCancel!: () => void;
    let cancelCalls = 0;
    SyncBrowserAuthService.setDriverForTest({
      startLoopback: async () => ({
        sessionId: 'sess-race',
        port: 43824,
        redirectUri: 'http://127.0.0.1:43824/kurosync-callback',
      }),
      openBrowser: async (url) => {
        capturedState = new URL(url).searchParams.get('state') || '';
        return true;
      },
      waitLoopbackCallback: () =>
        new Promise<string | null>((resolve) => {
          resolveWait = resolve;
        }),
      // Deliberately async cancel to reproduce yielding between remove() and exchange
      cancelLoopback: () => {
        cancelCalls += 1;
        return new Promise<void>((resolve) => {
          resolveCancel = resolve;
        });
      },
    });

    const loginPromise = SyncBrowserAuthService.startLogin(
      'https://sync.kuro.example'
    );
    await waitFor(() => {
      expect(SyncBrowserAuthService.isLoginInFlight()).toBe(true);
    });

    const callbackUrl = `http://127.0.0.1:43824/kurosync-callback?token=qr_race_1&state=${capturedState}&profile=p1`;
    // Simulate simultaneous delivery: AppShell kuro://sync-oauth-callback event + waitLoopbackCallback IPC return
    const eventCall = SyncBrowserAuthService.handleCallbackUrl(callbackUrl);
    resolveWait(callbackUrl);

    const [eventRes, loginRes] = await Promise.all([eventCall, loginPromise]);
    resolveCancel();

    expect(eventRes).toEqual({ ok: true });
    expect(loginRes).toEqual({ ok: true });
    expect(exchangeSpy).toHaveBeenCalledTimes(1);
    expect(cancelCalls).toBe(1);
    expect(SyncManager.getStatus().isConnected).toBe(true);
  });

  it('preserves real error details when concurrent callbacks arrive for an error or CSRF mismatch', async () => {
    let resolveWait!: (val: string | null) => void;
    SyncBrowserAuthService.setDriverForTest({
      startLoopback: async () => ({
        sessionId: 'sess-err-race',
        port: 43824,
        redirectUri: 'http://127.0.0.1:43824/kurosync-callback',
      }),
      openBrowser: async () => true,
      waitLoopbackCallback: () =>
        new Promise<string | null>((resolve) => {
          resolveWait = resolve;
        }),
      cancelLoopback: () => new Promise<void>(() => {}),
    });

    const loginPromise = SyncBrowserAuthService.startLogin(
      'https://sync.kuro.example'
    );
    await waitFor(() => {
      expect(SyncBrowserAuthService.isLoginInFlight()).toBe(true);
    });

    const badUrl =
      'http://127.0.0.1:43824/kurosync-callback?token=qr_bad&state=wrong_state_value';
    const eventCall = SyncBrowserAuthService.handleCallbackUrl(badUrl);
    resolveWait(badUrl);

    const [eventRes, loginRes] = await Promise.all([eventCall, loginPromise]);
    expect(eventRes.ok).toBe(false);
    expect(loginRes.ok).toBe(false);
    expect(eventRes.error).toContain('STATE CSRF');
    expect(loginRes.error).toContain('STATE CSRF');
  });

  it('does not fabricate themeSettings, notificationSettings, or confirmSingleEpisodeDownload on legacy payloads', () => {
    const { state } = mergeLocalAndRemote(
      {
        favorites: [],
        continueWatching: [],
        watchHistory: [],
        watchProgress: [],
        sharedSettings: { autoplayNext: true },
        searchHistory: [],
      },
      {
        serverTime: 5000,
        deltas: {
          favorites: [],
          continueWatching: [],
          watchHistory: [],
          watchProgress: [],
          sharedSettings: { defaultServer: '9' },
          searchHistory: [],
        },
        tombstones: [],
      }
    );

    expect('themeSettings' in state.sharedSettings).toBe(false);
    expect('notificationSettings' in state.sharedSettings).toBe(false);
    expect('confirmSingleEpisodeDownload' in state.sharedSettings).toBe(false);
  });

  it('merges themeSettings (customPalettes partial + reset, modes, customThemes deletion) and preserves false booleans', () => {
    const customA = createCustomThemeEntry({
      id: 'user-alpha',
      name: 'ALPHA',
      mode: 'dark',
      colors: { primary: '#10B981' },
      createdAt: 100,
      updatedAt: 200,
    });

    // Partial customPalettes keeps untouched dark when only light arrives; omitted customThemes preserves local list
    const partialMerged = mergeThemeSettings(
      {
        family: 'custom',
        mode: 'dark',
        presetId: null,
        modes: { oled: 'dark', pikachu: 'light', orchid: 'dark', rainbow: 'dark', custom: 'dark' },
        customPalettes: {
          dark: { primary: '#00F5D4' },
          light: { primary: '#C2185B' },
        },
        customThemes: [customA],
      },
      {
        modes: { orchid: 'light' },
        customPalettes: { light: { background: '#FFF7FA', primary: '#BE123C' } },
      }
    );
    expect(partialMerged.modes.pikachu).toBe('light');
    expect(partialMerged.modes.orchid).toBe('light');
    expect(partialMerged.customPalettes.dark).toEqual({ primary: '#00F5D4' });
    expect(partialMerged.customPalettes.light).toEqual({
      background: '#FFF7FA',
      primary: '#BE123C',
    });
    expect(partialMerged.customThemes).toHaveLength(1);

    // Explicit empty customPalettes.dark resets dark; customThemes: [] deletes active custom theme and resets presetId
    const resetMerged = mergeThemeSettings(
      {
        family: 'oled',
        mode: 'dark',
        presetId: 'user-alpha',
        modes: { oled: 'dark', pikachu: 'dark', orchid: 'dark', rainbow: 'dark', custom: 'dark' },
        customPalettes: { dark: { primary: '#00F5D4' }, light: {} },
        customThemes: [customA],
      },
      {
        customPalettes: { dark: {} },
        customThemes: [],
      }
    );
    expect(resetMerged.customPalettes.dark).toEqual({});
    expect(resetMerged.customThemes).toEqual([]);
    expect(resetMerged.presetId).toBeNull();
    expect(resetMerged.family).toBe('oled');

    // notificationSettings preserves false and normalizes invalid intervals
    const mergedNotif = mergeNotificationSettings(
      {
        enabled: true,
        episodesEnabled: true,
        includeFavorites: true,
        episodeCheckIntervalMinutes: 30,
        updatesEnabled: true,
        updateCheckIntervalMinutes: 1440,
      },
      {
        enabled: false,
        episodesEnabled: false,
        includeFavorites: false,
        episodeCheckIntervalMinutes: 999,
        updatesEnabled: false,
      }
    );
    expect(mergedNotif).toEqual({
      enabled: false,
      episodesEnabled: false,
      includeFavorites: false,
      episodeCheckIntervalMinutes: DEFAULT_NOTIFICATION_SETTINGS.episodeCheckIntervalMinutes,
      updatesEnabled: false,
      updateCheckIntervalMinutes: 1440,
    });
    expect(normalizeNotificationSettings({ includeFavorites: false }).includeFavorites).toBe(false);
    expect(normalizeConfirmSingleEpisodeDownload(false)).toBe(false);
    expect(normalizeConfirmSingleEpisodeDownload(true)).toBe(true);
    expect(normalizeConfirmSingleEpisodeDownload('true')).toBe(false);
  });

  it('gives priority to localPendingMutations over stale remote themeSettings/notificationSettings/confirmSingleEpisodeDownload', () => {
    const localTheme = createCustomThemeEntry({
      id: 'user-local-new',
      name: 'LOCAL NEW',
      mode: 'dark',
      colors: { primary: '#F59E0B' },
      createdAt: 500,
      updatedAt: 500,
    });

    const { state } = mergeLocalAndRemote(
      {
        favorites: [],
        continueWatching: [],
        watchHistory: [],
        watchProgress: [],
        sharedSettings: {
          themeSettings: {
            family: 'oled',
            mode: 'dark',
            presetId: localTheme.id,
            modes: { oled: 'dark', pikachu: 'dark', orchid: 'dark', rainbow: 'dark', custom: 'dark' },
            customPalettes: { dark: {}, light: {} },
            customThemes: [localTheme],
          },
          notificationSettings: { ...DEFAULT_NOTIFICATION_SETTINGS, enabled: false },
          confirmSingleEpisodeDownload: true,
        },
        searchHistory: [],
      },
      {
        serverTime: 9000,
        deltas: {
          favorites: [],
          continueWatching: [],
          watchHistory: [],
          watchProgress: [],
          sharedSettings: {
            themeSettings: {
              family: 'oled',
              mode: 'light',
              presetId: null,
              modes: { oled: 'light', pikachu: 'dark', orchid: 'dark', rainbow: 'dark', custom: 'dark' },
              customPalettes: { dark: {}, light: {} },
              customThemes: [],
            },
            notificationSettings: { ...DEFAULT_NOTIFICATION_SETTINGS, enabled: true },
            confirmSingleEpisodeDownload: false,
          },
          searchHistory: [],
        },
        tombstones: [],
      },
      [],
      {
        sharedSettings: {
          themeSettings: {
            family: 'oled',
            mode: 'dark',
            presetId: localTheme.id,
            modes: { oled: 'dark', pikachu: 'dark', orchid: 'dark', rainbow: 'dark', custom: 'dark' },
            customPalettes: { dark: {}, light: {} },
            customThemes: [localTheme],
          },
          notificationSettings: { ...DEFAULT_NOTIFICATION_SETTINGS, enabled: false },
          confirmSingleEpisodeDownload: true,
        },
      }
    );

    expect(state.sharedSettings.themeSettings).toMatchObject({
      family: 'oled',
      mode: 'dark',
      presetId: 'user-local-new',
      customThemes: [expect.objectContaining({ id: 'user-local-new' })],
    });
    expect(state.sharedSettings.notificationSettings).toMatchObject({ enabled: false });
    expect(state.sharedSettings.confirmSingleEpisodeDownload).toBe(true);
  });

  it('round-trips remote themeSettings/customThemes, notificationSettings, confirmSingleEpisodeDownload with zero push loop and excludes local-only keys', async () => {
    AppStorage.setString(StorageKeys.SYNC_SERVER_URL, 'https://sync.kuro.example');
    AppStorage.setString(StorageKeys.SYNC_DEVICE_TOKEN, 'dev_tok_sync');
    AppStorage.setString(StorageKeys.SYNC_PROFILE_ID, 'p1');
    AppStorage.setString(StorageKeys.SYNC_PROFILE_NAME, 'Principale');
    AppStorage.setProfileLastSyncTimestamp('p1', 1000);
    SyncManager.reloadFromStorage();

    DownloadService.reloadFromStorage();
    await DownloadService.setCustomDirectoryPath('/mnt/local-only');
    DownloadService.setWifiOnly(true);
    AppStorage.clearPendingSyncMutations();

    const remoteTheme = createCustomThemeEntry({
      id: 'user-remote-ocean',
      name: 'OCEAN',
      mode: 'dark',
      colors: { background: '#07111A', primary: '#38BDF8' },
      createdAt: 1100,
      updatedAt: 1200,
    });

    const pullSpy = vi
      .spyOn(KuroSyncClient.prototype, 'pullDelta')
      .mockResolvedValueOnce({
        serverTime: 2000,
        deltas: {
          favorites: [],
          continueWatching: [],
          watchHistory: [],
          watchProgress: [],
          sharedSettings: {
            themeSettings: {
              family: 'oled',
              mode: 'dark',
              presetId: remoteTheme.id,
              modes: { oled: 'dark', pikachu: 'dark', orchid: 'dark', rainbow: 'dark', custom: 'dark' },
              customPalettes: { dark: {}, light: {} },
              customThemes: [remoteTheme],
            },
            notificationSettings: {
              enabled: false,
              episodesEnabled: true,
              includeFavorites: false,
              episodeCheckIntervalMinutes: 30,
              updatesEnabled: false,
              updateCheckIntervalMinutes: 1440,
            },
            confirmSingleEpisodeDownload: true,
            // Forbidden device-local keys injected by rogue/legacy payload must be ignored
            customDirectoryUri: '/evil/remote',
            wifiOnly: false,
            NOTIFICATION_STATE: { lastEpisodeCheckAt: 123 },
            'player.brightness': 0.2,
            navBarMode: 'hidden',
          },
          searchHistory: [],
        },
        tombstones: [],
      })
      .mockResolvedValueOnce({
        serverTime: 3000,
        deltas: {
          favorites: [],
          continueWatching: [],
          watchHistory: [],
          watchProgress: [],
          sharedSettings: {
            themeSettings: { customThemes: [] },
          },
          searchHistory: [],
        },
        tombstones: [],
      });
    const pushSpy = vi
      .spyOn(KuroSyncClient.prototype, 'pushDelta')
      .mockResolvedValue({ ok: true, serverTime: 2500, appliedCount: 1 });

    // First pull applies all 3 synced settings + anti-FOUC keys without creating pending mutations
    const res1 = await SyncManager.performFullSync();
    expect(res1.ok).toBe(true);
    expect(pushSpy).not.toHaveBeenCalled();
    expect(AppStorage.getPendingSyncMutations()).toEqual({});

    expect(AppStorage.getCustomThemes()).toHaveLength(1);
    expect(AppStorage.getCustomThemes()[0].id).toBe('user-remote-ocean');
    expect(localStorage.getItem('kuro.theme.presetId')).toBe('user-remote-ocean');
    expect(localStorage.getItem('kuro.theme.presetBg')).toBe('#07111A');

    expect(AppStorage.getNotificationSettings()).toEqual({
      enabled: false,
      episodesEnabled: true,
      includeFavorites: false,
      episodeCheckIntervalMinutes: 30,
      updatesEnabled: false,
      updateCheckIntervalMinutes: 1440,
    });

    expect(DownloadService.getSettings()).toEqual({
      ...DEFAULT_DOWNLOAD_SETTINGS,
      customDirectoryUri: '/mnt/local-only',
      wifiOnly: true,
      confirmSingleEpisodeDownload: true,
    });

    // Second pull receives customThemes: [] -> removes theme cleanly & resets presetId, still zero push loop
    const res2 = await SyncManager.performFullSync();
    expect(res2.ok).toBe(true);
    expect(pushSpy).not.toHaveBeenCalled();
    expect(AppStorage.getCustomThemes()).toEqual([]);
    expect(localStorage.getItem('kuro.theme.presetId')).toBeNull();
    expect(AppStorage.getThemeSettingsSnapshot().presetId).toBeNull();

    // Switch profile to p2 with empty settings -> clears p1 customThemes & notificationSettings & confirmSingleEpisodeDownload
    // while keeping device-local customDirectoryUri & wifiOnly intact!
    vi.spyOn(KuroSyncClient.prototype, 'switchProfile').mockResolvedValue({
      ok: true,
      profileId: 'p2',
      profile: { id: 'p2', name: 'Secondario', avatarColor: '#10B981' },
    });
    pullSpy.mockResolvedValueOnce({
      serverTime: 4000,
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

    const switched = await SyncManager.switchProfile('p2', 'Secondario');
    expect(switched).toBe(true);
    expect(AppStorage.getCustomThemes()).toEqual([]);
    expect(AppStorage.hasNotificationSettings()).toBe(false);
    expect(DownloadService.getSettings()).toEqual({
      ...DEFAULT_DOWNLOAD_SETTINGS,
      customDirectoryUri: '/mnt/local-only',
      wifiOnly: true,
      confirmSingleEpisodeDownload: false,
    });

    // Verify sanitizePushPayload strips forbidden device-local keys even during initial since=0 push
    AppStorage.clearProfileLastSyncTimestamp('p2');
    AppStorage.recordSyncMutation('sharedSettings', {
      customDirectoryUri: '/leak',
      wifiOnly: false,
      NOTIFICATION_STATE: { bad: true },
      'player.brightness': 0.1,
      navBarMode: 'immersive',
      confirmSingleEpisodeDownload: false,
    });
    pullSpy.mockResolvedValueOnce({
      serverTime: 5000,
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

    await SyncManager.performFullSync(0);
    expect(pushSpy).toHaveBeenCalledTimes(1);
    const pushedShared = pushSpy.mock.calls[0][0].sharedSettings as Record<string, unknown>;
    expect(pushedShared.confirmSingleEpisodeDownload).toBe(false);
    expect('customDirectoryUri' in pushedShared).toBe(false);
    expect('wifiOnly' in pushedShared).toBe(false);
    expect('NOTIFICATION_STATE' in pushedShared).toBe(false);
    expect('player.brightness' in pushedShared).toBe(false);
    expect('navBarMode' in pushedShared).toBe(false);
  });
});
