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
});
