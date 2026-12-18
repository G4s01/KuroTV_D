import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { CURRENT_CHANGELOG } from '@/constants/changelog';
import {
  AppStorage,
  StorageKeys,
  desktopStorageAdapter,
  flushStorageBridge,
  initStorageBridge,
  syncCaughtUpWithHomeList,
  syncCaughtUpWithRemote,
} from '@/services/storage';
import {
  getDeviceMetadata,
  getDeviceName,
  initDeviceMetadata,
  resetDeviceMetadataCacheForTesting,
} from '@/services/sync/device-info';
import type { AnimeDetail, AnimeItem } from '@/types';

const SAMPLE_ANIME: AnimeItem = {
  id: 'frieren-beyond-journeys-end',
  title: 'Sousou no Frieren',
  link: 'https://www.animeworld.ac/play/frieren-beyond-journeys-end',
  thumbnail: 'https://img.example.com/frieren.jpg',
  genres: ['Fantasy', 'Adventure'],
  badge: 'Ep 12',
  status: 'Ongoing',
};

beforeEach(() => {
  localStorage.clear();
  desktopStorageAdapter.resetForTesting();
  resetDeviceMetadataCacheForTesting();
});

describe('Phase 2 — Storage Bridge & Persistence', () => {
  it('hydrates from persisted snapshot and performs sync read/write with flush', async () => {
    await initStorageBridge();
    AppStorage.setString('test.key', 'hello');
    AppStorage.setNumber('test.num', 42);
    AppStorage.setBoolean('test.bool', true);
    await flushStorageBridge();

    // Simulate app restart by clearing in-memory cache without touching localStorage
    desktopStorageAdapter.resetForTesting();
    await initStorageBridge();

    expect(AppStorage.getString('test.key')).toBe('hello');
    expect(AppStorage.getNumber('test.num')).toBe(42);
    expect(AppStorage.getBoolean('test.bool')).toBe(true);
  });
});

describe('Phase 2 — Favorites, Watch Progress, Continue Watching & Tombstones', () => {
  it('toggles favorites and records sync mutations + tombstones cleanly', () => {
    expect(AppStorage.toggleFavorite(SAMPLE_ANIME)).toBe(true);
    expect(AppStorage.isFavorite(SAMPLE_ANIME.id)).toBe(true);
    expect(AppStorage.getPendingSyncMutations().favorites).toHaveLength(1);

    expect(AppStorage.toggleFavorite(SAMPLE_ANIME)).toBe(false);
    expect(AppStorage.isFavorite(SAMPLE_ANIME.id)).toBe(false);
    expect(AppStorage.getPendingSyncMutations().favorites).toEqual([]);
    expect(AppStorage.getPendingSyncDeletions()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'favorite', key: SAMPLE_ANIME.id }),
      ])
    );

    AppStorage.toggleFavorite({ ...SAMPLE_ANIME, id: 'a1' });
    AppStorage.toggleFavorite({ ...SAMPLE_ANIME, id: 'a2' });
    const removed = AppStorage.removeFavorites(['a1', 'a2']);
    expect(removed).toBe(2);
    expect(AppStorage.getFavorites()).toHaveLength(0);
  });

  it('tracks watch progress completion, nextEpisode advancement, caughtUp status, and MAL highwater', () => {
    // 92% watched with next episode -> completes Ep 1, advances Continue Watching to Ep 2
    const p1 = AppStorage.saveWatchProgress({
      animeId: SAMPLE_ANIME.id,
      animeTitle: SAMPLE_ANIME.title,
      thumbnail: SAMPLE_ANIME.thumbnail,
      episodeId: 'ep-1',
      episodeNumber: 1,
      totalEpisodes: '28',
      currentTime: 1320,
      duration: 1430,
      nextEpisode: { id: 'ep-2', number: 2, dataId: 'd2' },
    });

    expect(p1?.isCompleted).toBe(true);
    expect(AppStorage.getMalWatchedHighwaterForAnime(SAMPLE_ANIME.id)).toBe(1);

    const cwAfterEp1 = AppStorage.getContinueWatching();
    expect(cwAfterEp1).toHaveLength(1);
    expect(cwAfterEp1[0].episodeNumber).toBe(2);
    expect(cwAfterEp1[0].isCaughtUp).toBe(false);

    // Ongoing series finished last available episode -> marked isCaughtUp: true
    AppStorage.saveWatchProgress({
      animeId: SAMPLE_ANIME.id,
      animeTitle: SAMPLE_ANIME.title,
      thumbnail: SAMPLE_ANIME.thumbnail,
      episodeId: 'ep-12',
      episodeNumber: 12,
      totalEpisodes: '?',
      isOngoing: true,
      currentTime: 1400,
      duration: 1420,
    });

    const cwCaughtUp = AppStorage.getContinueWatching();
    expect(cwCaughtUp[0].episodeNumber).toBe(12);
    expect(cwCaughtUp[0].isCaughtUp).toBe(true);
    expect(AppStorage.getMalWatchedHighwaterForAnime(SAMPLE_ANIME.id)).toBe(12);

    // Deleting history for ep 12 while ep 12 is active in ContinueWatching protects watchProgress
    AppStorage.removeWatchHistoryItem(SAMPLE_ANIME.id, 'ep-12', 12);
    expect(
      AppStorage.getWatchHistory().some(
        (h) => h.animeId === SAMPLE_ANIME.id && h.episodeNumber === 12
      )
    ).toBe(false);
    expect(AppStorage.getWatchProgress(SAMPLE_ANIME.id, 12)).toBeDefined();

    // Concluded series removes ContinueWatching sync item with tombstone
    AppStorage.saveWatchProgress({
      animeId: 'concluded-show',
      animeTitle: 'Cowboy Bebop',
      thumbnail: '',
      episodeId: 'ep-26',
      episodeNumber: 26,
      totalEpisodes: '26',
      isOngoing: false,
      currentTime: 1400,
      duration: 1420,
    });
    expect(AppStorage.getPendingSyncDeletions()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'continue_watching', key: 'concluded-show' }),
      ])
    );
  });

  it('disables Watch History recording when retention is -1 (OFF)', () => {
    AppStorage.setHistoryRetentionDays(-1);
    expect(AppStorage.isHistoryEnabled()).toBe(false);

    AppStorage.saveWatchProgress({
      animeId: SAMPLE_ANIME.id,
      animeTitle: SAMPLE_ANIME.title,
      thumbnail: '',
      episodeId: 'ep-1',
      episodeNumber: 1,
      currentTime: 300,
      duration: 1400,
    });

    expect(AppStorage.getWatchHistory()).toHaveLength(0);
    expect(AppStorage.getWatchProgress(SAMPLE_ANIME.id, 1)).toBeDefined();
  });

  it('prunes expired watch progress items when retentionDays exceeded', () => {
    const oldTs = Date.now() - 10 * 24 * 60 * 60 * 1000;
    AppStorage.setObject(`${StorageKeys.WATCH_PROGRESS_PREFIX}old-anime.1`, {
      animeId: 'old-anime',
      animeTitle: 'Old Anime',
      thumbnail: '',
      episodeId: 'ep-1',
      episodeNumber: 1,
      currentTime: 1380,
      duration: 1400,
      percentage: 99,
      isCompleted: true,
      updatedAt: oldTs,
    });
    AppStorage.setObject(`${StorageKeys.WATCH_PROGRESS_PREFIX}fresh-anime.1`, {
      animeId: 'fresh-anime',
      animeTitle: 'Fresh Anime',
      thumbnail: '',
      episodeId: 'ep-1',
      episodeNumber: 1,
      currentTime: 100,
      duration: 1400,
      percentage: 7,
      isCompleted: false,
      updatedAt: Date.now(),
    });

    const pruned = AppStorage.pruneOldProgress(200, 7);
    expect(pruned).toBe(1);
    expect(AppStorage.getWatchProgress('old-anime', 1)).toBeUndefined();
    expect(AppStorage.getWatchProgress('fresh-anime', 1)).toBeDefined();
  });

  it('deduplicates progressive search prefixes and records prefix tombstones', () => {
    AppStorage.addSearchHistory('Frie');
    AppStorage.addSearchHistory('Frieren');

    const history = AppStorage.getSearchHistory();
    expect(history).toHaveLength(1);
    expect(history[0].query).toBe('Frieren');
    expect(AppStorage.getPendingSyncDeletions()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'search_history', key: 'Frie' }),
      ])
    );
  });

  it('enforces tombstone dominance over stale mutations and prunes pending mutations', () => {
    const now = Date.now();
    AppStorage.recordKnownTombstones([{ type: 'favorite', key: 'stale-fav', deletedAt: now }]);

    // Stale mutation <= deletedAt is suppressed immediately
    AppStorage.recordSyncMutation('favorites', {
      id: 'stale-fav',
      title: 'Stale',
      url: 'https://example.com',
      thumbnail: '',
      updatedAt: now - 1000,
    });
    expect(AppStorage.getPendingSyncMutations().favorites).toBeUndefined();

    // Newer mutation > deletedAt is accepted and removes matching tombstone
    AppStorage.recordSyncMutation('favorites', {
      id: 'stale-fav',
      title: 'Re-added',
      url: 'https://example.com',
      thumbnail: '',
      updatedAt: now + 5000,
    });
    expect(AppStorage.getPendingSyncMutations().favorites).toHaveLength(1);

    // Explicit pruning against remote tombstones removes older queued mutations
    AppStorage.recordSyncMutation('favorites', {
      id: 'to-prune',
      title: 'Old Queued',
      url: 'https://example.com',
      thumbnail: '',
      updatedAt: now + 1000,
    });
    AppStorage.prunePendingMutationsAgainstTombstones([
      { type: 'favorite', key: 'to-prune', deletedAt: now + 10_000 },
    ]);
    const remaining = AppStorage.getPendingSyncMutations().favorites ?? [];
    expect(remaining.some((f: any) => f.id === 'to-prune')).toBe(false);
  });

  it('isolates MAL auth and highwater storage across local and sync profile scopes', () => {
    AppStorage.recordMalWatchedHighwater('anime-1', 5);
    expect(AppStorage.getMalWatchedHighwaterForAnime('anime-1')).toBe(5);

    // Switch active KuroSync credentials + profile scope
    AppStorage.setString(StorageKeys.SYNC_SERVER_URL, 'https://sync.example.com');
    AppStorage.setString(StorageKeys.SYNC_DEVICE_TOKEN, 'dev-token');
    AppStorage.setString(StorageKeys.SYNC_PROFILE_ID, 'profile-abc');

    expect(AppStorage.getActiveMalScopeId()).toContain('profile-abc');
    expect(AppStorage.getMalWatchedHighwaterForAnime('anime-1')).toBe(0);
    AppStorage.recordMalWatchedHighwater('anime-1', 12);
    expect(AppStorage.getMalWatchedHighwaterForAnime('anime-1')).toBe(12);

    // Clearing profile switches back to local scope preserving original highwater
    AppStorage.remove(StorageKeys.SYNC_DEVICE_TOKEN);
    expect(AppStorage.getActiveMalScopeId()).toBe('local');
    expect(AppStorage.getMalWatchedHighwaterForAnime('anime-1')).toBe(5);
  });
});

describe('Phase 2 — Continue Watching Passive & Remote Sync', () => {
  it('advances caught-up series from Home list and cleans up concluded series on remote check', async () => {
    AppStorage.saveWatchProgress({
      animeId: 'ongoing-1',
      animeTitle: 'Ongoing Show',
      thumbnail: '',
      episodeId: 'ep-5',
      episodeNumber: 5,
      totalEpisodes: '?',
      isOngoing: true,
      currentTime: 1400,
      duration: 1420,
    });

    const mockFetcher = vi.fn(async (animeId: string): Promise<AnimeDetail | null> => {
      if (animeId === 'ongoing-1') {
        return {
          id: 'ongoing-1',
          title: 'Ongoing Show',
          link: 'https://www.animeworld.ac/play/ongoing-1',
          thumbnail: '',
          genres: ['Action'],
          synopsis: '',
          totalEpisodes: '?',
          status: 'In corso',
          episodes: [
            { id: 'ep-5', number: 5, title: 'Ep 5', videoUrl: 'https://ex/5' },
            { id: 'ep-6', number: 6, title: 'Ep 6', videoUrl: 'https://ex/6', dataId: 'd6' },
          ],
          servers: [],
          related: [],
          similar: [],
        };
      }
      return {
        id: 'finished-1',
        title: 'Finished Show',
        link: 'https://www.animeworld.ac/play/finished-1',
        thumbnail: '',
        genres: ['Drama'],
        synopsis: '',
        totalEpisodes: '12',
        status: 'Finito',
        episodes: [{ id: 'ep-12', number: 12, title: 'Ep 12', videoUrl: 'https://ex/12' }],
        servers: [],
        related: [],
        similar: [],
      };
    });

    const homeUpdated = await syncCaughtUpWithHomeList(
      [
        {
          id: 'ongoing-1',
          title: 'Ongoing Show',
          link: 'https://www.animeworld.ac/play/ongoing-1',
          thumbnail: '',
          genres: ['Action'],
          badge: 'Ep 6',
        },
      ],
      mockFetcher
    );
    expect(homeUpdated).toBe(true);
    const afterHome = AppStorage.getContinueWatching().find((c) => c.animeId === 'ongoing-1');
    expect(afterHome?.episodeNumber).toBe(6);
    expect(afterHome?.isCaughtUp).toBe(false);

    // Add a caught-up item that has now concluded -> remote sync should remove it
    AppStorage.saveWatchProgress({
      animeId: 'finished-1',
      animeTitle: 'Finished Show',
      thumbnail: '',
      episodeId: 'ep-12',
      episodeNumber: 12,
      totalEpisodes: '?',
      isOngoing: true,
      currentTime: 1400,
      duration: 1420,
    });

    const remoteUpdated = await syncCaughtUpWithRemote(true, mockFetcher);
    expect(remoteUpdated).toBe(true);
    expect(
      AppStorage.getContinueWatching().some((c) => c.animeId === 'finished-1')
    ).toBe(false);
  });
});

describe('Phase 2 — Desktop Device Metadata & AppStorage UI Integration', () => {
  it('always reports deviceType: desktop and non-generic deviceName', async () => {
    const meta = await initDeviceMetadata();
    expect(meta.deviceType).toBe('desktop');
    expect(meta.deviceName.length).toBeGreaterThan(2);
    expect(['localhost', 'desktop', 'pc']).not.toContain(meta.deviceName.toLowerCase());
    expect(getDeviceMetadata().deviceType).toBe('desktop');
    expect(getDeviceName()).toBe(meta.deviceName);
  });

  it('persists theme and history retention via AppStorage inside AppShell', async () => {
    render(React.createElement(App));
    await waitFor(() =>
      expect(screen.getByText(`V${CURRENT_CHANGELOG.version}`)).toBeInTheDocument()
    );

    fireEvent.click(screen.getByLabelText('IMPOSTAZIONI'));
    fireEvent.click(screen.getByTestId('settings-row-appearance'));
    expect(screen.getByText('TEMA OLED & PALETTE DINAMICA')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('TEMA PIKACHU'));
    expect(AppStorage.getThemeFamily()).toBe('pikachu');

    // Return to Hub and open History subpage to set retention to OFF (-1)
    fireEvent.click(screen.getByTestId('settings-back-btn'));
    fireEvent.click(screen.getByTestId('settings-row-history'));
    expect(screen.getByLabelText('CRONOLOGIA')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'RITENZIONE CRONOLOGIA EPISODI OFF' }));
    expect(AppStorage.getHistoryRetentionDays()).toBe(-1);
    expect(AppStorage.isHistoryEnabled()).toBe(false);
    expect(screen.queryByLabelText('CRONOLOGIA')).not.toBeInTheDocument();
  });
});
