import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AnimeDetailView,
  DownloadOptionsSheet,
  DownloadSettingsCard,
  DownloadsView,
} from '@/components';
import { RouterProvider } from '@/router';
import {
  DownloadService,
  formatBytes,
  sanitizeFileName,
  type DownloadTransport,
} from '@/services/downloads';
import { resolvePlayableLocalPath } from '@/services/player';
import { AnimeWorldScraper } from '@/services/scraper';
import { desktopStorageAdapter } from '@/services/storage';
import { ThemeProvider } from '@/theme';
import type { AnimeDetail, Episode } from '@/types';

function makeEpisodes(count: number): Episode[] {
  return Array.from({ length: count }, (_, idx) => {
    const num = idx + 1;
    return {
      id: `ep-${num}`,
      number: num,
      title: `Episodio ${num}`,
      dataId: `data-${num}`,
      servers: [
        { id: '9', name: 'Server 9', dataId: `s9-${num}` },
        { id: '4', name: 'MP4 Alt', dataId: `s4-${num}` },
      ],
    };
  });
}

function makeDetail(count = 6): AnimeDetail {
  return {
    id: 'frieren',
    title: 'Frieren',
    thumbnail: 'https://cdn.example.com/frieren.jpg',
    genres: ['Fantasy'],
    link: '/play/frieren',
    episodes: makeEpisodes(count),
    servers: [{ id: '9', name: 'Server 9', episodes: makeEpisodes(count) }],
  };
}

function createMockTransport(overrides?: Partial<DownloadTransport>): DownloadTransport {
  return {
    startTransfer: vi.fn(async (req, onProgress) => {
      onProgress(16384, 32768, 50);
      onProgress(32768, 32768, 100);
      return {
        id: req.id,
        status: 'completed' as const,
        filePath: `/downloads/${req.animeId}/ep_${req.episodeNumber}.mp4`,
        downloadedBytes: 32768,
        totalBytes: 32768,
      };
    }),
    interruptTransfer: vi.fn(async () => true),
    checkLocalFile: vi.fn(async () => ({ exists: true, sizeBytes: 32768 })),
    deleteEpisodeFile: vi.fn(async () => {}),
    deleteAnimeDir: vi.fn(async () => {}),
    clearAllFiles: vi.fn(async () => {}),
    registerCustomDir: vi.fn(async (p) => p),
    getDefaultDir: vi.fn(async () => '/app_data/downloads'),
    getStorageStats: vi.fn(async () => ({
      appDownloadsBytes: 65536,
      freeDiskBytes: 1024 * 1024 * 1024,
      activeDirectory: '/app_data/downloads',
      defaultDirectory: '/app_data/downloads',
    })),
    ...overrides,
  };
}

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

describe('Phase 6: Offline Download Manager FIFO & Scaricati UI', () => {
  beforeEach(() => {
    localStorage.clear();
    desktopStorageAdapter.clearAll();
    DownloadService.setTransportForTesting(null);
    DownloadService.reloadFromStorage();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    DownloadService.setTransportForTesting(null);
    vi.restoreAllMocks();
  });

  it('sanitizes filenames against traversal and formats byte sizes', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('____etc_passwd');
    expect(sanitizeFileName('..')).toBe('unknown');
    expect(sanitizeFileName('...')).toBe('unknown');
    expect(sanitizeFileName('my:anime/slug?1')).toBe('my_anime_slug_1');

    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('processes FIFO queue sequentially and falls back from HLS (.m3u8) to MP4 server', async () => {
    const activeConcurrency: number[] = [];
    let currentRunning = 0;

    const mockTransport = createMockTransport({
      startTransfer: vi.fn(async (req, onProgress) => {
        currentRunning++;
        activeConcurrency.push(currentRunning);
        await new Promise((r) => setTimeout(r, 15));
        onProgress(32768, 32768, 100);
        currentRunning--;
        return {
          id: req.id,
          status: 'completed' as const,
          filePath: `/app_data/downloads/${req.animeId}/ep_${req.episodeNumber}.mp4`,
          downloadedBytes: 32768,
          totalBytes: 32768,
        };
      }),
    });
    DownloadService.setTransportForTesting(mockTransport);

    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(makeDetail(3));
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockImplementation(
      async (_ep, serverId) => {
        if (serverId === '9') {
          return {
            url: 'https://cdn.example.com/master.m3u8',
            format: 'hls' as const,
            serverId: '9',
            serverName: 'Server 9',
            headers: {} as Record<string, string>,
          };
        }
        return {
          url: 'https://cdn.example.com/fallback.mp4',
          format: 'mp4' as const,
          serverId: '4',
          serverName: 'MP4 Alt',
          headers: { Referer: 'https://animeworld.ac/' } as Record<string, string>,
        };
      }
    );

    const queued = await DownloadService.startBatchDownload(
      { id: 'frieren', title: 'Frieren', thumbnail: 'thumb.jpg' },
      makeEpisodes(2),
      '9'
    );
    expect(queued).toBe(2);

    await waitFor(
      () => {
        expect(DownloadService.getEpisodeDownloadStatus('frieren', 1)).toBe(
          'completed'
        );
        expect(DownloadService.getEpisodeDownloadStatus('frieren', 2)).toBe(
          'completed'
        );
      },
      { timeout: 2500 }
    );

    // FIFO invariant: max 1 active transfer at a time
    expect(Math.max(...activeConcurrency)).toBe(1);
    expect(mockTransport.startTransfer).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://cdn.example.com/fallback.mp4',
      }),
      expect.any(Function)
    );

    // Player LocalEpisodeResolver resolves completed local file
    const resolvedPath = await resolvePlayableLocalPath('frieren', 1);
    expect(resolvedPath).toBe('/app_data/downloads/frieren/ep_1.mp4');
  });

  it('supports DownloadOptionsSheet menu, multi-batch and custom range selection', async () => {
    const onDownloadAll = vi.fn();
    const onDownloadBatches = vi.fn();
    const onDownloadRange = vi.fn();
    const episodes = makeEpisodes(6);
    const batches = [
      { id: 'b1', label: '1-3', start: 1, end: 3 },
      { id: 'b2', label: '4-6', start: 4, end: 6 },
    ];

    const { rerender } = renderWithProviders(
      <DownloadOptionsSheet
        isVisible={true}
        onClose={vi.fn()}
        episodes={episodes}
        batches={batches}
        currentBatchId="b1"
        onDownloadAll={onDownloadAll}
        onDownloadBatches={onDownloadBatches}
        onDownloadRange={onDownloadRange}
      />
    );

    // Test Batch mode
    fireEvent.click(screen.getByTestId('dl-option-batch'));
    fireEvent.click(screen.getByRole('button', { name: /4-6/i }));
    fireEvent.click(screen.getByTestId('dl-confirm-batch'));
    expect(onDownloadBatches).toHaveBeenCalledWith(batches);

    const buildSheet = (visible: boolean) => (
      <QueryClientProvider client={new QueryClient()}>
        <ThemeProvider>
          <RouterProvider>
            <DownloadOptionsSheet
              isVisible={visible}
              onClose={vi.fn()}
              episodes={episodes}
              batches={batches}
              currentBatchId="b1"
              onDownloadAll={onDownloadAll}
              onDownloadBatches={onDownloadBatches}
              onDownloadRange={onDownloadRange}
            />
          </RouterProvider>
        </ThemeProvider>
      </QueryClientProvider>
    );

    // Re-open modal to test Range mode
    rerender(buildSheet(false));
    rerender(buildSheet(true));

    fireEvent.click(screen.getByTestId('dl-option-range'));
    fireEvent.change(screen.getByLabelText('DA EPISODIO'), {
      target: { value: '2' },
    });
    fireEvent.change(screen.getByLabelText('A EPISODIO'), {
      target: { value: '4' },
    });
    fireEvent.click(screen.getByTestId('dl-confirm-range'));
    expect(onDownloadRange).toHaveBeenCalledWith(2, 4);
  });

  it('renders DownloadsView saved & active groups with ConfirmModal group cancellation', async () => {
    const mockTransport = createMockTransport();
    DownloadService.setTransportForTesting(mockTransport);

    // Seed 1 completed download + 2 paused/queued downloads in storage catalog
    desktopStorageAdapter.set(
      'kuro_downloads_catalog',
      JSON.stringify([
        {
          id: 'frieren-ep-1',
          animeId: 'frieren',
          animeTitle: 'Frieren',
          animeThumbnail: 'thumb.jpg',
          episodeNumber: 1,
          episodeTitle: 'Episodio 1',
          fileUri: '/app_data/downloads/frieren/ep_1.mp4',
          remoteUrl: 'https://cdn.example.com/1.mp4',
          format: 'mp4',
          totalBytes: 65536,
          downloadedBytes: 65536,
          progress: 100,
          status: 'completed',
          createdAt: 1000,
          completedAt: 2000,
        },
        {
          id: 'solo-leveling-ep-1',
          animeId: 'solo-leveling',
          animeTitle: 'Solo Leveling',
          animeThumbnail: 'solo.jpg',
          episodeNumber: 1,
          episodeTitle: 'Episodio 1',
          fileUri: '/app_data/downloads/solo-leveling/ep_1.mp4',
          remoteUrl: 'https://cdn.example.com/s1.mp4',
          format: 'mp4',
          totalBytes: 50000,
          downloadedBytes: 25000,
          progress: 50,
          status: 'paused',
          createdAt: 3000,
        },
      ])
    );
    DownloadService.reloadFromStorage();

    renderWithProviders(<DownloadsView onBack={vi.fn()} />);

    expect(await screen.findByTestId('downloads-storage-bar')).toBeInTheDocument();
    expect(screen.getByTestId('downloaded-group-frieren')).toBeInTheDocument();
    expect(screen.getByTestId('active-group-solo-leveling')).toBeInTheDocument();

    // Open episodes sheet for Frieren
    fireEvent.click(screen.getByTestId('downloaded-group-frieren'));
    expect(await screen.findByText(/EP\. 1 • 64\.0 KB/i)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('CHIUDI EPISODI SALVATI'));

    // Cancel active group requires ConfirmModal confirmation
    fireEvent.click(screen.getByTestId('cancel-group-solo-leveling'));
    expect(await screen.findByText('ANNULLA DOWNLOAD SERIE')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ANNULLA DOWNLOAD' }));

    await waitFor(() => {
      expect(
        screen.queryByTestId('active-group-solo-leveling')
      ).not.toBeInTheDocument();
    });
    // Completed episode must remain untouched
    expect(DownloadService.isEpisodeDownloaded('frieren', 1)).toBe(true);
  });

  it('wires DownloadSettingsCard custom path & AnimeDetailView SCARICA flow cleanly', async () => {
    const mockTransport = createMockTransport();
    DownloadService.setTransportForTesting(mockTransport);
    await DownloadService.setCustomDirectoryPath('/mnt/ssd/AnimeDownloads');

    const onOpenDownloads = vi.fn();
    renderWithProviders(
      <DownloadSettingsCard onOpenDownloadsScreen={onOpenDownloads} />
    );

    expect(screen.getByText('/mnt/ssd/AnimeDownloads')).toBeInTheDocument();
    expect(screen.getByText('CARTELLA PERSONALIZZATA')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('settings-open-downloads-btn'));
    expect(onOpenDownloads).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('settings-reset-download-dir'));
    await waitFor(() => {
      expect(screen.getByText('CARTELLA PREDEFINITA APP')).toBeInTheDocument();
    });

    // AnimeDetailView integrates SCARICA button -> DownloadOptionsSheet -> DownloadService
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(makeDetail(4));
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockResolvedValue({
      url: 'https://cdn.example.com/ep.mp4',
      format: 'mp4',
      serverId: '9',
      serverName: 'Server 9',
      headers: {},
    });
    renderWithProviders(
      <AnimeDetailView
        animeId="frieren"
        onBack={vi.fn()}
        onPlayEpisode={vi.fn()}
        onSelectAnime={vi.fn()}
      />
    );

    const seriesDlBtn = await screen.findByTestId('anime-series-download-btn');
    fireEvent.click(seriesDlBtn);
    fireEvent.click(await screen.findByTestId('dl-option-all'));

    await waitFor(() => {
      expect(DownloadService.getEpisodeDownloadStatus('frieren', 1)).toBe(
        'completed'
      );
    });
  });

  it('toggles confirmSingleEpisodeDownload and gates single-episode download behind ConfirmModal', async () => {
    const mockTransport = createMockTransport();
    DownloadService.setTransportForTesting(mockTransport);
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(makeDetail(4));
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockResolvedValue({
      url: 'https://cdn.example.com/ep.mp4',
      format: 'mp4',
      serverId: '9',
      serverName: 'Server 9',
      headers: {},
    });

    // Switch defaults to false and persists changes
    expect(DownloadService.getSettings().confirmSingleEpisodeDownload).toBe(false);
    renderWithProviders(<DownloadSettingsCard onOpenDownloadsScreen={vi.fn()} />);

    const toggle = screen.getByTestId('settings-confirm-single-download-toggle');
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(DownloadService.getSettings().confirmSingleEpisodeDownload).toBe(true);

    // Reload from storage to verify persistence
    DownloadService.reloadFromStorage();
    expect(DownloadService.getSettings().confirmSingleEpisodeDownload).toBe(true);

    renderWithProviders(
      <AnimeDetailView
        animeId="frieren"
        onBack={vi.fn()}
        onPlayEpisode={vi.fn()}
        onSelectAnime={vi.fn()}
      />
    );

    const ep1DlBtn = await screen.findByRole('button', {
      name: 'SCARICA EPISODIO 1',
    });

    // First click opens ConfirmModal; cancelling must NOT start download
    fireEvent.click(ep1DlBtn);
    const cancelDialog = await screen.findByRole('dialog', {
      name: 'CONFERMA DOWNLOAD',
    });
    expect(DownloadService.getEpisodeDownloadStatus('frieren', 1)).toBe('none');
    fireEvent.click(within(cancelDialog).getByRole('button', { name: 'ANNULLA' }));
    expect(DownloadService.getEpisodeDownloadStatus('frieren', 1)).toBe('none');

    // Second click + confirm starts the download
    fireEvent.click(ep1DlBtn);
    const confirmDialog = await screen.findByRole('dialog', {
      name: 'CONFERMA DOWNLOAD',
    });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'SCARICA' }));
    await waitFor(() => {
      expect(DownloadService.getEpisodeDownloadStatus('frieren', 1)).toBe(
        'completed'
      );
    });

    // Turning switch off starts episode 2 download immediately without modal
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    const ep2DlBtn = await screen.findByRole('button', {
      name: 'SCARICA EPISODIO 2',
    });
    fireEvent.click(ep2DlBtn);
    expect(
      screen.queryByRole('dialog', { name: 'CONFERMA DOWNLOAD' })
    ).not.toBeInTheDocument();
    await waitFor(() => {
      expect(DownloadService.getEpisodeDownloadStatus('frieren', 2)).toBe(
        'completed'
      );
    });
  });

  it('probes queued episode sizes sequentially with shared detail cache, cap, and circuit breaker without mutating remoteUrl', async () => {
    const activeProbeConcurrency: number[] = [];
    let currentProbing = 0;

    const probeFileSize = vi.fn(async (url: string) => {
      currentProbing += 1;
      activeProbeConcurrency.push(currentProbing);
      await new Promise((r) => setTimeout(r, 10));
      currentProbing -= 1;
      if (url.includes('ep-1')) return 100 * 1024 * 1024;
      if (url.includes('ep-2')) return 200 * 1024 * 1024;
      return null;
    });

    const mockTransport = createMockTransport({ probeFileSize });
    DownloadService.setTransportForTesting(mockTransport);

    const detailSpy = vi
      .spyOn(AnimeWorldScraper, 'getAnimeDetail')
      .mockResolvedValue(makeDetail(4));
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockImplementation(
      async (ep) => ({
        url: `https://cdn.example.com/ep-${ep.number}.mp4`,
        format: 'mp4',
        serverId: '9',
        serverName: 'Server 9',
        headers: { Referer: 'https://animeworld.ac/' },
      })
    );

    desktopStorageAdapter.set(
      'kuro_downloads_catalog',
      JSON.stringify([
        {
          id: 'frieren-ep-1',
          animeId: 'frieren',
          animeTitle: 'Frieren',
          animeThumbnail: 'thumb.jpg',
          episodeNumber: 1,
          episodeTitle: 'Episodio 1',
          fileUri: '/app_data/downloads/frieren/ep_1.mp4',
          remoteUrl: '',
          format: 'mp4',
          totalBytes: 0,
          downloadedBytes: 0,
          progress: 0,
          status: 'queued',
          createdAt: 1000,
        },
        {
          id: 'frieren-ep-2',
          animeId: 'frieren',
          animeTitle: 'Frieren',
          animeThumbnail: 'thumb.jpg',
          episodeNumber: 2,
          episodeTitle: 'Episodio 2',
          fileUri: '/app_data/downloads/frieren/ep_2.mp4',
          remoteUrl: '',
          format: 'mp4',
          totalBytes: 0,
          downloadedBytes: 0,
          progress: 0,
          status: 'queued',
          createdAt: 2000,
        },
        {
          id: 'frieren-ep-3',
          animeId: 'frieren',
          animeTitle: 'Frieren',
          animeThumbnail: 'thumb.jpg',
          episodeNumber: 3,
          episodeTitle: 'Episodio 3',
          fileUri: '/app_data/downloads/frieren/ep_3.mp4',
          remoteUrl: '',
          format: 'mp4',
          totalBytes: 0,
          downloadedBytes: 0,
          progress: 0,
          status: 'queued',
          createdAt: 3000,
        },
      ])
    );
    DownloadService.reloadFromStorage();

    await DownloadService.probeQueuedSizes({ maxItems: 2, delayMs: 0 });

    // Sequential invariant + shared getAnimeDetail call + maxItems cap respected
    expect(Math.max(...activeProbeConcurrency)).toBe(1);
    expect(detailSpy).toHaveBeenCalledTimes(1);
    expect(probeFileSize).toHaveBeenCalledTimes(2);

    const ep1 = DownloadService.getDownloadItem('frieren-ep-1');
    const ep2 = DownloadService.getDownloadItem('frieren-ep-2');
    const ep3 = DownloadService.getDownloadItem('frieren-ep-3');
    expect(ep1?.totalBytes).toBe(100 * 1024 * 1024);
    expect(ep1?.sizeProbeStatus).toBe('known');
    expect(ep1?.remoteUrl).toBe(''); // Never persist transient CDN URLs
    expect(ep2?.totalBytes).toBe(200 * 1024 * 1024);
    expect(ep2?.sizeProbeStatus).toBe('known');
    expect(ep3?.totalBytes).toBe(0);
    expect(ep3?.sizeProbeStatus).toBe('idle');

    // UI displays clean queued labels + series total summary
    renderWithProviders(<DownloadsView onBack={vi.fn()} />);
    expect(await screen.findByText('PESO: 100.0 MB')).toBeInTheDocument();
    expect(screen.getByText('PESO: 200.0 MB')).toBeInTheDocument();
    expect(screen.getByText(/300\.0 MB \(2\/3\)/i)).toBeInTheDocument();
  });

  it('opens circuit breaker after consecutive probe errors without blocking real downloads', async () => {
    const probeFileSize = vi.fn(async () => {
      throw new Error('HTTP 429');
    });
    const mockTransport = createMockTransport({ probeFileSize });
    DownloadService.setTransportForTesting(mockTransport);

    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(makeDetail(3));
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockImplementation(
      async (ep) => ({
        url: `https://cdn.example.com/ep-${ep.number}.mp4`,
        format: 'mp4',
        serverId: '9',
        serverName: 'Server 9',
        headers: {},
      })
    );

    desktopStorageAdapter.set(
      'kuro_downloads_catalog',
      JSON.stringify([1, 2, 3].map((n) => ({
        id: `frieren-ep-${n}`,
        animeId: 'frieren',
        animeTitle: 'Frieren',
        animeThumbnail: 'thumb.jpg',
        episodeNumber: n,
        episodeTitle: `Episodio ${n}`,
        fileUri: `/app_data/downloads/frieren/ep_${n}.mp4`,
        remoteUrl: '',
        format: 'mp4',
        totalBytes: 0,
        downloadedBytes: 0,
        progress: 0,
        status: 'queued',
        createdAt: n * 1000,
      })))
    );
    DownloadService.reloadFromStorage();

    await DownloadService.probeQueuedSizes({ maxItems: 3, delayMs: 0 });
    expect(probeFileSize).toHaveBeenCalledTimes(2);
    expect(DownloadService.getDownloadItem('frieren-ep-1')?.sizeProbeStatus).toBe('unavailable');
    expect(DownloadService.getDownloadItem('frieren-ep-2')?.sizeProbeStatus).toBe('unavailable');
    expect(DownloadService.getDownloadItem('frieren-ep-3')?.sizeProbeStatus).toBe('idle');
  });

  it('displays live download speed while downloading and clears it when done', async () => {
    const deferred: { resolve: (() => void) | null } = { resolve: null };
    const mockTransport = createMockTransport({
      startTransfer: vi.fn(async (req, onProgress) => {
        onProgress(5 * 1024 * 1024, 100 * 1024 * 1024, 5, 3.5 * 1024 * 1024);
        await new Promise<void>((resolve) => {
          deferred.resolve = resolve;
        });
        return {
          id: req.id,
          status: 'completed' as const,
          filePath: `/downloads/${req.animeId}/ep_${req.episodeNumber}.mp4`,
          downloadedBytes: 100 * 1024 * 1024,
          totalBytes: 100 * 1024 * 1024,
        };
      }),
    });
    DownloadService.setTransportForTesting(mockTransport);

    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(makeDetail(1));
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockResolvedValue({
      url: 'https://cdn.example.com/ep-1.mp4',
      format: 'mp4',
      serverId: '9',
      serverName: 'Server 9',
      headers: {},
    });

    renderWithProviders(<DownloadsView onBack={vi.fn()} />);
    await DownloadService.startDownload(
      { id: 'frieren', title: 'Frieren', thumbnail: 'thumb.jpg' },
      makeEpisodes(1)[0],
      '9'
    );

    expect(await screen.findByText(/3\.5 MB\/s/i)).toBeInTheDocument();
    expect(DownloadService.getDownloadItem('frieren-ep-1')?.speedBytesPerSec).toBe(
      3.5 * 1024 * 1024
    );

    deferred.resolve?.();
    await waitFor(() => {
      expect(DownloadService.getEpisodeDownloadStatus('frieren', 1)).toBe(
        'completed'
      );
    });
    expect(DownloadService.getDownloadItem('frieren-ep-1')?.speedBytesPerSec).toBe(0);
  });

  it('hydrates persisted settings, queue, completed, and in-progress items after storage bridge init', async () => {
    const mockTransport = createMockTransport();
    DownloadService.setTransportForTesting(mockTransport);

    // Seed browser snapshot to simulate disk storage loaded by initStorageBridge()
    localStorage.setItem(
      'kuro.kv.snapshot',
      JSON.stringify({
        kuro_download_settings: JSON.stringify({
          customDirectoryUri: '/mnt/custom/anime',
          wifiOnly: false,
          confirmSingleEpisodeDownload: true,
        }),
        kuro_downloads_catalog: JSON.stringify([
          {
            id: 'frieren-ep-1',
            animeId: 'frieren',
            animeTitle: 'Frieren',
            animeThumbnail: 'thumb.jpg',
            episodeNumber: 1,
            episodeTitle: 'Episodio 1',
            fileUri: '/mnt/custom/anime/frieren/ep_1.mp4',
            remoteUrl: '',
            format: 'mp4',
            totalBytes: 100000,
            downloadedBytes: 100000,
            progress: 100,
            status: 'completed',
            createdAt: 1000,
            completedAt: 2000,
          },
          {
            id: 'frieren-ep-2',
            animeId: 'frieren',
            animeTitle: 'Frieren',
            animeThumbnail: 'thumb.jpg',
            episodeNumber: 2,
            episodeTitle: 'Episodio 2',
            fileUri: '/mnt/custom/anime/frieren/ep_2.mp4',
            remoteUrl: '',
            format: 'mp4',
            totalBytes: 100000,
            downloadedBytes: 42000,
            progress: 42,
            status: 'downloading',
            createdAt: 2000,
          },
          {
            id: 'frieren-ep-3',
            animeId: 'frieren',
            animeTitle: 'Frieren',
            animeThumbnail: 'thumb.jpg',
            episodeNumber: 3,
            episodeTitle: 'Episodio 3',
            fileUri: '/mnt/custom/anime/frieren/ep_3.mp4',
            remoteUrl: '',
            format: 'mp4',
            totalBytes: 0,
            downloadedBytes: 0,
            progress: 0,
            status: 'queued',
            createdAt: 3000,
          },
        ]),
      })
    );

    // Simulate startup before hydrate() completes: in-memory adapter is empty
    desktopStorageAdapter.resetForTesting();
    DownloadService.reloadFromStorage();
    expect(DownloadService.getAllDownloads()).toHaveLength(0);
    expect(DownloadService.getSettings().customDirectoryUri).toBeNull();

    // Now run the exact bootstrap sequence: hydrate() -> hydrateFromStorage()
    await desktopStorageAdapter.hydrate();
    await DownloadService.hydrateFromStorage();

    expect(DownloadService.getSettings().customDirectoryUri).toBe('/mnt/custom/anime');
    expect(DownloadService.getSettings().confirmSingleEpisodeDownload).toBe(true);
    expect(mockTransport.registerCustomDir).toHaveBeenCalledWith('/mnt/custom/anime');

    expect(DownloadService.getEpisodeDownloadStatus('frieren', 1)).toBe('completed');
    const ep2 = DownloadService.getDownloadItem('frieren-ep-2');
    expect(ep2?.status).toBe('paused');
    expect(ep2?.downloadedBytes).toBe(42000);
    expect(ep2?.progress).toBe(42);
    expect(DownloadService.getEpisodeDownloadStatus('frieren', 3)).toBe('queued');
  });

  it('pauses active download on app close preserving progress, .part file, and queue without starting next item', async () => {
    const transferControl: { release: (() => void) | null } = { release: null };
    const transferStarted = new Promise<void>((resolve) => {
      const mockTransport = createMockTransport({
        startTransfer: vi.fn(async (req, onProgress) => {
          onProgress(50000, 200000, 25, 2 * 1024 * 1024);
          resolve();
          await new Promise<void>((r) => {
            transferControl.release = r;
          });
          return {
            id: req.id,
            status: 'paused' as const,
            filePath: `/downloads/${req.animeId}/ep_${req.episodeNumber}.mp4`,
            downloadedBytes: 50000,
            totalBytes: 200000,
          };
        }),
      });
      DownloadService.setTransportForTesting(mockTransport);
    });

    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(makeDetail(2));
    const resolveSpy = vi
      .spyOn(AnimeWorldScraper, 'resolveEpisodeVideo')
      .mockResolvedValue({
        url: 'https://cdn.example.com/signed-token-1.mp4',
        format: 'mp4',
        serverId: '9',
        serverName: 'Server 9',
        headers: { Referer: 'https://animeworld.ac/' },
      });

    await DownloadService.startBatchDownload(
      { id: 'frieren', title: 'Frieren', thumbnail: 'thumb.jpg' },
      makeEpisodes(2),
      '9'
    );
    await transferStarted;

    // Close app while ep 1 is at 25% and ep 2 is queued
    const interruptSpy = vi.spyOn(
      (DownloadService as unknown as { transport: DownloadTransport }).transport,
      'interruptTransfer'
    );
    const closePromise = DownloadService.pauseForAppClose();
    transferControl.release?.();
    await closePromise;

    // Must preserve .part file (deletePartial = false)
    expect(interruptSpy).toHaveBeenCalledWith('frieren-ep-1', false);
    // Transient signed URL must NOT be persisted on the item
    const persisted = JSON.parse(
      desktopStorageAdapter.getString('kuro_downloads_catalog') || '[]'
    ) as Array<{ id: string; status: string; downloadedBytes: number; progress: number; remoteUrl: string }>;
    const p1 = persisted.find((i) => i.id === 'frieren-ep-1');
    const p2 = persisted.find((i) => i.id === 'frieren-ep-2');
    expect(p1?.status).toBe('paused');
    expect(p1?.downloadedBytes).toBe(50000);
    expect(p1?.progress).toBe(25);
    expect(p1?.remoteUrl).toBe('');
    expect(p2?.status).toBe('queued');

    // Ep 2 must NOT have started downloading during shutdown
    expect(resolveSpy).toHaveBeenCalledTimes(1);
    expect(DownloadService.getEpisodeDownloadStatus('frieren', 2)).toBe('queued');
  });

  it('records sync mutation on local confirmSingleEpisodeDownload toggle and isolates remote apply from local dir/wifiOnly', async () => {
    await DownloadService.setCustomDirectoryPath('/mnt/my-anime');
    DownloadService.setWifiOnly(true);
    desktopStorageAdapter.remove('sync.pending_mutations');

    DownloadService.setConfirmSingleEpisodeDownload(true);
    expect(DownloadService.getSettings().confirmSingleEpisodeDownload).toBe(true);
    expect(
      JSON.parse(desktopStorageAdapter.getString('sync.pending_mutations') || '{}')
        .sharedSettings
    ).toEqual({ confirmSingleEpisodeDownload: true });

    DownloadService.setConfirmSingleEpisodeDownload(false);
    expect(
      JSON.parse(desktopStorageAdapter.getString('sync.pending_mutations') || '{}')
        .sharedSettings
    ).toEqual({ confirmSingleEpisodeDownload: false });

    // Clear pending mutations, then apply remote update -> must NOT record mutation or touch dir/wifiOnly
    desktopStorageAdapter.remove('sync.pending_mutations');
    DownloadService.applyRemoteSettings({ confirmSingleEpisodeDownload: true });
    expect(DownloadService.getSettings()).toMatchObject({
      customDirectoryUri: '/mnt/my-anime',
      wifiOnly: true,
      confirmSingleEpisodeDownload: true,
    });
    expect(desktopStorageAdapter.getString('sync.pending_mutations')).toBeUndefined();
  });
});
