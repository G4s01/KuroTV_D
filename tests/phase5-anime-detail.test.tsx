import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AnimeDetailView,
  AppShell,
  findEpisodeByDeepLinkToken,
  registerAnimeDetailDownloadAdapter,
  registerAnimeDetailMalSlot,
  resolveAnimePlayTarget,
} from '@/components';
import { DownloadService } from '@/services/downloads';
import { RouterProvider } from '@/router';
import { AnimeWorldScraper } from '@/services/scraper';
import { AppStorage, desktopStorageAdapter } from '@/services/storage';
import {
  buildAnimeShareUrl,
  isAnimeWorldDeepLink,
  parseAnimeWorldDeepLink,
  parseCustomAppDeepLink,
} from '@/services/sync/deep-link';
import { ThemeProvider } from '@/theme';
import type { AnimeDetail, Episode } from '@/types';

function makeEpisodes(count: number): Episode[] {
  return Array.from({ length: count }, (_, idx) => {
    const num = idx + 1;
    return {
      id: `ep-tok-${num}`,
      number: num,
      title: `Episodio ${num}`,
      dataId: `data-${num}`,
      referer: `/play/solo-leveling/ep-tok-${num}`,
    };
  });
}

function makeDetail(episodeCount = 12): AnimeDetail {
  return {
    id: 'solo-leveling',
    title: 'Solo Leveling',
    japaneseTitle: 'Ore dake Level Up na Ken',
    thumbnail: 'https://cdn.example.com/solo.jpg',
    banner: 'https://cdn.example.com/solo-banner.jpg',
    synopsis:
      'In un mondo invaso da portali dimensionali e creature letali, il cacciatore piu debole di sempre riceve un sistema misterioso che gli permette di salire di livello senza limiti. '.repeat(
        3
      ),
    subOrDub: 'SUB ITA',
    state: 'CONCLUSO',
    score: 8.75,
    duration: '24 MIN',
    studio: 'A-1 Pictures',
    totalEpisodes: episodeCount,
    genres: ['Azione', 'Fantasy'],
    link: '/play/solo-leveling',
    malId: 52299,
    anilistId: 151807,
    trailerUrl: 'https://www.youtube.com/watch?v=example',
    episodes: makeEpisodes(episodeCount),
    servers: [
      { id: '9', name: 'Server 9', episodes: makeEpisodes(episodeCount) },
      { id: '4', name: 'StreamTape', episodes: makeEpisodes(episodeCount) },
    ],
    related: [
      {
        id: 'solo-leveling-s2',
        title: 'Solo Leveling S2',
        thumbnail: 'https://cdn.example.com/solo2.jpg',
        genres: ['Azione'],
        link: '/play/solo-leveling-s2',
      },
    ],
    similar: [
      {
        id: 'tower-of-god',
        title: 'Tower of God',
        thumbnail: 'https://cdn.example.com/tog.jpg',
        genres: ['Fantasy'],
        link: '/play/tower-of-god',
      },
    ],
  };
}

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0 },
    },
  });

  const wrap = (node: React.ReactElement) => (
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <RouterProvider>{node}</RouterProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );

  const result = render(wrap(ui));
  return {
    ...result,
    rerenderWithProviders: (nextUi: React.ReactElement) =>
      result.rerender(wrap(nextUi)),
  };
}

describe('Phase 5: Anime Detail Master-Detail, Episodes & Deep Links', () => {
  beforeEach(() => {
    localStorage.clear();
    desktopStorageAdapter.clearAll();
    Object.defineProperty(window, 'innerWidth', {
      value: 1280,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(window, 'innerHeight', {
      value: 800,
      writable: true,
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses AnimeWorld deep links and custom KuroSync URIs safely', () => {
    expect(
      isAnimeWorldDeepLink('https://www.animeworld.ac/play/solo-leveling/abc123')
    ).toBe(true);
    expect(
      isAnimeWorldDeepLink('https://evil.example.com/play/solo-leveling/abc123')
    ).toBe(false);

    expect(
      parseAnimeWorldDeepLink(
        'https://www.animeworld.so/play/frieren-beyond/tok-99'
      )
    ).toEqual({
      animeId: 'frieren-beyond',
      episodeToken: 'tok-99',
      host: 'www.animeworld.so',
    });

    expect(
      parseAnimeWorldDeepLink('https://www.animeworld.ac/filter?genre=1')
    ).toBeNull();

    expect(
      parseCustomAppDeepLink(
        'kurosync://pair?server=https://sync.kuro.example/api&code=123456'
      )
    ).toMatchObject({
      kind: 'sync_action',
      scheme: 'kurosync',
      action: 'pair',
      targetHost: 'sync.kuro.example',
    });
  });

  it('resolves deep-link episode tokens and next/resume play targets', () => {
    const episodes = makeEpisodes(5);

    expect(findEpisodeByDeepLinkToken(episodes, 'ep-tok-3')?.number).toBe(3);
    expect(findEpisodeByDeepLinkToken(episodes, 'EP-TOK-4')?.number).toBe(4);
    expect(findEpisodeByDeepLinkToken(episodes, 'ep-5')?.number).toBe(5);
    expect(findEpisodeByDeepLinkToken(episodes, 'missing')).toBeUndefined();

    // Unwatched -> ep 1 from 0s
    expect(resolveAnimePlayTarget(episodes, [], null)).toEqual({
      episode: episodes[0],
      resumePosition: 0,
      hasStartedWatching: false,
    });

    // Mid-episode -> resume same episode
    expect(
      resolveAnimePlayTarget(
        episodes,
        [],
        {
          animeId: 'solo-leveling',
          animeTitle: 'Solo Leveling',
          thumbnail: 'https://cdn.example.com/solo.jpg',
          episodeNumber: 2,
          episodeId: 'ep-tok-2',
          currentTime: 420,
          duration: 1400,
          percentage: 30,
          isCompleted: false,
          updatedAt: Date.now(),
        }
      )
    ).toEqual({
      episode: episodes[1],
      resumePosition: 420,
      hasStartedWatching: true,
    });

    // >=90% watched -> advance to ep 3
    expect(
      resolveAnimePlayTarget(
        episodes,
        [],
        {
          animeId: 'solo-leveling',
          animeTitle: 'Solo Leveling',
          thumbnail: 'https://cdn.example.com/solo.jpg',
          episodeNumber: 2,
          episodeId: 'ep-tok-2',
          currentTime: 1320,
          duration: 1400,
          percentage: 94,
          isCompleted: true,
          updatedAt: Date.now(),
        }
      )
    ).toEqual({
      episode: episodes[2],
      resumePosition: 0,
      hasStartedWatching: false,
    });
  });

  it('switches cleanly between Master-Detail (1280px) and Single-Column (760px)', async () => {
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(
      makeDetail(12)
    );

    const { rerenderWithProviders } = renderWithProviders(
      <AnimeDetailView
        animeId="solo-leveling"
        onBack={vi.fn()}
        onPlayEpisode={vi.fn()}
        onSelectAnime={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('anime-detail-screen')).toBeInTheDocument();
    });

    expect(
      document.querySelector('[data-layout="master-detail"]')
    ).toBeInTheDocument();

    Object.defineProperty(window, 'innerWidth', {
      value: 760,
      writable: true,
      configurable: true,
    });
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });

    rerenderWithProviders(
      <AnimeDetailView
        animeId="solo-leveling"
        onBack={vi.fn()}
        onPlayEpisode={vi.fn()}
        onSelectAnime={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(
        document.querySelector('[data-layout="single-column"]')
      ).toBeInTheDocument();
    });
  });

  it('removes related/similar sections, moves genres into the info table in place of tipo, moves external links below play row, and splits master-detail panes', async () => {
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(
      makeDetail(12)
    );
    const windowOpenSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    registerAnimeDetailMalSlot(() => (
      <div data-testid="mal-status-pill">MAL: IN CORSO</div>
    ));

    try {
      renderWithProviders(
        <AnimeDetailView
          animeId="solo-leveling"
          onBack={vi.fn()}
          onPlayEpisode={vi.fn()}
          onSelectAnime={vi.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getByTestId('anime-detail-screen')).toBeInTheDocument();
      });

      // Related and similar sections removed
      expect(screen.queryByText('CORRELATI')).not.toBeInTheDocument();
      expect(screen.queryByText('ANIME SIMILI')).not.toBeInTheDocument();
      expect(screen.queryByText('Solo Leveling S2')).not.toBeInTheDocument();
      expect(screen.queryByText('Tower of God')).not.toBeInTheDocument();

      // Genres live inside the info table replacing TIPO
      const infoTable = screen.getByTestId('anime-info-table');
      expect(infoTable).toHaveTextContent('GENERI');
      expect(infoTable).toHaveTextContent('AZIONE, FANTASY');
      expect(infoTable).not.toHaveTextContent('TIPO');
      expect(screen.queryByRole('heading', { name: 'GENERI' })).not.toBeInTheDocument();

      // Split panes exist in master-detail mode
      const masterPane = screen.getByTestId('anime-master-pane');
      const detailPane = screen.getByTestId('anime-detail-pane');
      expect(masterPane).toContainElement(infoTable);
      expect(detailPane).toContainElement(screen.getByText('PUNTATE (12)'));

      // MAL status slot sits in master pane directly below header card and above info table
      const malSlot = screen.getByTestId('mal-status-pill');
      expect(masterPane).toContainElement(malSlot);
      expect(malSlot.nextElementSibling).toBe(infoTable);
      expect(malSlot.previousElementSibling).toContainElement(
        screen.getByTestId('anime-external-links-row')
      );

      // Favorite & share icon buttons live inside the header cover card
      const headerCard = malSlot.previousElementSibling;
      expect(headerCard).toContainElement(screen.getByTestId('anime-favorite-btn'));
      expect(headerCard).toContainElement(screen.getByTestId('anime-share-btn'));

      // SCARICA button lives inside the episodes card header
      const episodesHeading = screen.getByText('PUNTATE (12)');
      const controlsBar = episodesHeading.parentElement;
      expect(controlsBar).toContainElement(
        screen.getByTestId('anime-series-download-btn')
      );

      // Server selector removed from detail view
      expect(screen.queryByTestId('anime-server-btn')).not.toBeInTheDocument();

      // External links sit directly below the Play row, not inside the info table
      const playRow = screen.getByTestId('anime-play-primary').parentElement;
      const linksRow = screen.getByTestId('anime-external-links-row');
      expect(playRow?.nextElementSibling).toBe(linksRow);
      expect(infoTable).not.toContainElement(linksRow);

      // Clicking external links opens their URLs
      fireEvent.click(screen.getByTestId('anime-link-trailer'));
      fireEvent.click(screen.getByTestId('anime-link-mal'));
      fireEvent.click(screen.getByTestId('anime-link-anilist'));

      expect(windowOpenSpy).toHaveBeenCalledWith(
        'https://www.youtube.com/watch?v=example',
        '_blank',
        'noopener,noreferrer'
      );
      expect(windowOpenSpy).toHaveBeenCalledWith(
        'https://myanimelist.net/anime/52299',
        '_blank',
        'noopener,noreferrer'
      );
      expect(windowOpenSpy).toHaveBeenCalledWith(
        'https://anilist.co/anime/151807',
        '_blank',
        'noopener,noreferrer'
      );
    } finally {
      registerAnimeDetailMalSlot(null);
    }
  });

  it('supports favorites, clipboard share, list view and large (>500) batch slicing', async () => {
    const detail = makeDetail(520);
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(detail);
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const onPlayEpisode = vi.fn();

    renderWithProviders(
      <AnimeDetailView
        animeId="solo-leveling"
        onBack={vi.fn()}
        onPlayEpisode={onPlayEpisode}
        onSelectAnime={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('PUNTATE (520)')).toBeInTheDocument();
    });

    // Server selector removed from detail screen
    expect(screen.queryByTestId('anime-server-btn')).not.toBeInTheDocument();

    // Favorite toggle (icon-only corner button)
    const favBtn = screen.getByTestId('anime-favorite-btn');
    fireEvent.click(favBtn);
    expect(AppStorage.isFavorite('solo-leveling')).toBe(true);
    expect(favBtn).toHaveAttribute('aria-pressed', 'true');
    expect(favBtn).toHaveAttribute('aria-label', 'RIMUOVI DAI PREFERITI');

    // Share link (icon-only corner button)
    fireEvent.click(screen.getByTestId('anime-share-btn'));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(
        buildAnimeShareUrl('solo-leveling')
      );
    });

    // Batch slicing for >500 episodes -> batch size 50 (first is 1-50, second 51-100)
    const batchBtn = screen.getByTestId('anime-batch-button');
    expect(batchBtn).toHaveTextContent('1-50');
    fireEvent.click(batchBtn);
    const secondBatchBtn = await screen.findByRole('button', { name: '51-100' });
    fireEvent.click(secondBatchBtn);
    expect(screen.getByTestId('episode-item-51')).toBeInTheDocument();

    // Switch to list view & play episode 52
    fireEvent.click(screen.getByLabelText('VISTA A LISTA'));
    const ep52 = screen.getByTestId('episode-item-52');
    fireEvent.click(ep52);
    expect(onPlayEpisode).toHaveBeenCalledWith(
      detail,
      expect.objectContaining({ number: 52 }),
      0
    );
  });

  it('routes AnimeWorld deep links into AnimeDetailView and protects kurosync:// links with ConfirmModal', async () => {
    const detail = makeDetail(6);
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(detail);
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
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockResolvedValue({
      url: 'https://cdn.example.com/ep3.mp4',
      format: 'mp4',
      serverName: 'Server 9',
      serverId: '9',
      headers: {},
    });

    renderWithProviders(<AppShell />);

    // 1. kurosync:// deep link MUST trigger ConfirmModal (no silent mutation)
    act(() => {
      window.dispatchEvent(
        new CustomEvent('kuro:deep-link', {
          detail: ['kurosync://pair?server=https://sync.custom.org/api'],
        })
      );
    });

    expect(
      await screen.findByText('CONFERMA COLLEGAMENTO KUROSYNC')
    ).toBeInTheDocument();
    expect(
      screen.getByText(/SYNC\.CUSTOM\.ORG/i)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ANNULLA' }));

    // 2. AnimeWorld deep link with episode token auto-opens detail -> player
    act(() => {
      window.dispatchEvent(
        new CustomEvent('kuro:deep-link', {
          detail: ['https://www.animeworld.ac/play/solo-leveling/ep-tok-3'],
        })
      );
    });

    await waitFor(() => {
      expect(screen.getByLabelText('VIDEO PLAYER')).toBeInTheDocument();
    });

    // Returning back shows AnimeDetailView without infinitely re-launching player
    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });
    await waitFor(() => {
      expect(screen.getByTestId('anime-detail-screen')).toBeInTheDocument();
    });
  });

  it('starts and cancels a single episode download by re-pressing its tile button', async () => {
    registerAnimeDetailDownloadAdapter(null);
    const detail = makeDetail(4);
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(detail);
    vi.spyOn(DownloadService, 'processQueue').mockResolvedValue(undefined);
    const cancelSpy = vi.spyOn(DownloadService, 'cancelDownload');

    renderWithProviders(
      <AnimeDetailView
        animeId="solo-leveling"
        onBack={vi.fn()}
        onPlayEpisode={vi.fn()}
        onSelectAnime={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('episode-item-1')).toBeInTheDocument();
    });

    const startBtn = screen.getByRole('button', {
      name: 'SCARICA EPISODIO 1',
    });
    fireEvent.click(startBtn);

    await waitFor(() => {
      expect(
        DownloadService.getDownloadItem('solo-leveling-ep-1')?.status
      ).toBe('queued');
    });

    const cancelBtn = await screen.findByRole('button', {
      name: 'ANNULLA DOWNLOAD EPISODIO 1',
    });
    fireEvent.click(cancelBtn);

    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalledWith('solo-leveling-ep-1');
      expect(
        DownloadService.getDownloadItem('solo-leveling-ep-1')
      ).toBeUndefined();
    });

    expect(
      await screen.findByRole('button', { name: 'SCARICA EPISODIO 1' })
    ).toBeInTheDocument();
  });

  it('shows a direct return-to-player button when opened from the player and collapses duplicate anime stack', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const detail = makeDetail(6);
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(detail);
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
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockResolvedValue({
      url: 'https://cdn.example.com/ep3.mp4',
      format: 'mp4',
      serverName: 'Server 9',
      serverId: '9',
      headers: {},
    });

    renderWithProviders(<AppShell />);

    // Open anime detail -> player via deep link
    act(() => {
      window.dispatchEvent(
        new CustomEvent('kuro:deep-link', {
          detail: ['https://www.animeworld.ac/play/solo-leveling/ep-tok-3'],
        })
      );
    });

    await waitFor(() => {
      expect(screen.getByLabelText('VIDEO PLAYER')).toBeInTheDocument();
    });

    // Open series details from player header
    fireEvent.click(
      screen.getByRole('button', { name: 'VAI ALLA SCHEDA DETTAGLI SERIE' })
    );

    const returnBtn = await screen.findByTestId('anime-return-to-player-btn');
    expect(returnBtn).toHaveTextContent("TORNA ALL'EP. 3");

    // Clicking the return button goes directly back to the playing episode
    fireEvent.click(returnBtn);
    await waitFor(() => {
      expect(screen.getByLabelText('VIDEO PLAYER')).toBeInTheDocument();
    });

    // Return to details again and verify Back does not show a duplicate anime detail screen
    fireEvent.click(
      screen.getByRole('button', { name: 'VAI ALLA SCHEDA DETTAGLI SERIE' })
    );
    await waitFor(() => {
      expect(screen.getByTestId('anime-detail-screen')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('anime-back-btn'));
    await waitFor(() => {
      expect(screen.queryByTestId('anime-detail-screen')).not.toBeInTheDocument();
    });
  });
});
