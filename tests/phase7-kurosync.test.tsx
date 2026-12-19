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
  AppStorage,
  StorageKeys,
  desktopStorageAdapter,
} from '@/services/storage';
import {
  KuroSyncClient,
  KuroSyncHttpError,
  SyncManager,
  classifySyncError,
  isSyncAuthError,
  isSyncProxyBlockError,
  mergeLocalAndRemote,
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
});
