import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/components/AppShell';
import { FilterBottomSheet, ANIME_GENRES } from '@/components/FilterBottomSheet';
import { ExploreView } from '@/components/explore';
import { FavoritesView } from '@/components/favorites';
import { HistoryView } from '@/components/history';
import { RouterProvider } from '@/router';
import {
  AnimeWorldScraper,
  AnimeWorldScraperService,
  HttpClient,
  type HttpResponse,
  buildFilterQuery,
  cleanGrabberUrl,
  parseDetailPage,
  parseHlsMasterPlaylist,
  parseHomePage,
  parseSchedulePage,
  parseSearchPage,
  scraperConfig,
} from '@/services/scraper';
import { initScraperDomainSync } from '@/services/queries';
import {
  clearTmdbBackdropCache,
  fetchTmdbBackdropByTitle,
  pickBestTmdbBackdrop,
  buildTmdbSearchQueries,
} from '@/services/tmdb';
import { AppStorage, desktopStorageAdapter } from '@/services/storage';
import { ThemeProvider } from '@/theme';

const BASE_URL = 'https://www.animeworld.so';

const HOME_HTML_FIXTURE = `
<html><body>
  <div id="swiper-container">
    <div class="items swiper-wrapper">
      <div class="item swiper-slide" style="background-image: url('//cdn.example.com/hero1.jpg')">
        <a class="name" href="/play/frieren-ita.abc">Sousou no Frieren</a>
        <div class="desc">Un viaggio dopo la fine dell'avventura.</div>
        <span class="badge">EP 28</span>
      </div>
      <div class="item swiper-slide" style="background-image: url('https://cdn.example.com/hero2.jpg')">
        <a class="name" href="/play/dandadan.def">DanDaDan</a>
        <div class="desc">Alieni e fantasmi.</div>
      </div>
    </div>
  </div>
  <div class="hotnew">
    <div class="widget-body">
      <div class="content">
        <div class="item"><div class="inner"><a class="name" href="/play/frieren-ita.abc">Sousou no Frieren</a><img data-src="https://img/1.jpg"/><span class="ep">Ep 28</span></div></div>
      </div>
      <div class="content">
        <div class="item"><div class="inner"><a class="name" href="/play/sub-show.123">Sub Show</a><img src="https://img/2.jpg"/><span class="ep">Ep 5</span></div></div>
      </div>
      <div class="content">
        <div class="item"><div class="inner"><a class="name" href="/play/dub-show.456">Dub Show (ITA)</a><img src="https://img/3.jpg"/><div class="status"><span class="dub">ITA</span></div></div></div>
      </div>
      <div class="content">
        <div class="item"><div class="inner"><a class="name" href="/play/trending-show.789">Trending Show</a><img src="https://img/4.jpg"/></div></div>
      </div>
    </div>
  </div>
  <div class="widget">
    <div class="widget-title"><span class="title">In Corso</span></div>
    <div class="widget-body"><div class="film-list"><div class="item"><a class="name" href="/play/ongoing-show.1">Ongoing One</a><img src="https://img/5.jpg"/></div></div></div>
  </div>
  <div class="simple-film-list">
    <div class="widget-body">
      <div class="item"><a class="name" href="/play/new-added.2">New Added One</a><img src="https://img/6.jpg"/></div>
    </div>
  </div>
  <div class="widget">
    <div class="widget-title"><a href="/upcoming/"><span class="title">Prossime Stagioni</span></a></div>
    <div class="widget-body"><div class="film-listnext"><div class="inner"><a class="name" href="/play/upcoming-one.3">Upcoming One</a><img src="https://img/7.jpg"/></div></div></div>
  </div>
  <div class="ranking">
    <div class="widget-body">
      <div class="content">
        <div class="item-top"><a class="thumb" href="/play/rank1.0"><img src="https://img/r1.jpg"/></a><div class="info"><a class="name" href="/play/rank1.0">Top One</a></div><i class="rank">1</i></div>
        <div class="item"><div class="info"><a class="name" href="/play/rank2.0">Rank Two</a></div><img src="https://img/r2.jpg"/><i class="rank">2</i></div>
      </div>
    </div>
  </div>
</body></html>
`;

const DETAIL_HTML_FIXTURE = `
<html><head><meta id="csrf-token" content="tok-123"/></head><body>
  <div id="animeId" data-id="999"></div>
  <h1 class="title">Sousou no Frieren (SUB ITA)</h1>
  <div id="thumbnail-watch"><img data-src="https://img/frieren-poster.jpg"/></div>
  <div class="desc">Trama epica dell'elfa Frieren.<br/>Fonte trama: AnimeClick</div>
  <div class="widget info"><div class="info"><div class="row">
    <dt>Categoria:</dt><dd>Anime</dd>
    <dt>Audio:</dt><dd>Giapponese</dd>
    <dt>Data di uscita:</dt><dd>29 Settembre 2023</dd>
    <dt>Stagione:</dt><dd>Autunno 2023</dd>
    <dt>Studio:</dt><dd><a href="/studio/madhouse">Madhouse</a></dd>
    <dt>Generi:</dt><dd><a href="/genre/adventure">Avventura</a> <a href="/genre/fantasy">Fantasy</a></dd>
    <dt>Voto:</dt><dd>9.1</dd>
    <dt>Durata:</dt><dd>24 min</dd>
    <dt>Episodi:</dt><dd>28 / 28</dd>
    <dt>Stato:</dt><dd>Finito</dd>
  </div></div></div>
  <a id="anilist-button" href="https://anilist.co/anime/154587">AniList</a>
  <a id="mal-button" href="https://myanimelist.net/anime/52991">MAL</a>
  <iframe src="//www.youtube.com/embed/ZEkwCGJ3o7M"></iframe>
  <div class="server" data-name="8">
    <a href="/play/frieren.abc/ep1" data-id="st-1" data-episode-num="1">Episodio 1</a>
  </div>
  <div class="server" data-name="9">
    <a href="/play/frieren.abc/ep1" data-id="aw-1" data-episode-num="1" data-episode-id="c-1">1</a>
    <a href="/play/frieren.abc/ep28" data-id="aw-28" data-episode-num="28" data-episode-id="c-28">28</a>
  </div>
  <div class="related"><div class="item"><a class="name" href="/play/frieren-2.xyz">Frieren S2</a><img src="https://img/s2.jpg"/></div></div>
</body></html>
`;

const SCHEDULE_HTML_FIXTURE = `
<html><body>
  <div class="sch-wk">Settimana 16 dic – 22 dic</div>
  <section class="sch-hero" data-at="${Math.floor(Date.now() / 1000) + 3600}">
    <a class="sch-ht" href="/play/next-show.1">Prossimo Show</a>
    <a class="sch-hp" href="/play/next-show.1"><img src="https://img/next.jpg"/></a>
    <span class="sch-ep">Ep 10</span>
    <span class="sch-hwt">TRA 1 ORA</span>
  </section>
  <section class="sch-day is-today" data-day="wed" data-name="Mercoledì" data-label="17 DIC">
    <ul>
      <li class="sch-row is-done" data-time="18:30">
        <a class="sch-item" href="/play/released-anime.1"><div class="sch-po"><img src="https://img/a.jpg"/></div></a>
        <div class="sch-ct">Anime Uscito</div>
        <div class="sch-ep">Ep 11</div>
        <div class="sch-time">18:30</div>
      </li>
      <li class="sch-row is-pause" data-paused="1">
        <a class="sch-item" href="/play/paused-anime.2"><div class="sch-po"><img src="https://img/b.jpg"/></div></a>
        <div class="sch-ct">Anime In Pausa</div>
        <div class="sch-ep">Ep 4</div>
      </li>
    </ul>
  </section>
  <section class="sch-day" data-day="thu" data-name="Giovedì" data-label="18 DIC">
    <ul>
      <li class="sch-row" data-time="20:00">
        <a class="sch-item" href="/play/upcoming-thu.3"></a>
        <div class="sch-ct">Giovedì Show</div>
        <div class="sch-time">20:00</div>
      </li>
    </ul>
  </section>
  <section class="sch-unk">
    <ul class="sch-ul">
      <li><a class="sch-u" href="/play/var-show.4"></a><div class="sch-ut">Show Variabile</div><span class="sch-tag">IRREGOLARE</span></li>
    </ul>
  </section>
</body></html>
`;

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <RouterProvider>{ui}</RouterProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
  desktopStorageAdapter.resetForTesting();
  scraperConfig.setTld('so');
  initScraperDomainSync();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Phase 3 — AnimeWorld HTML Parsers & Query Builder', () => {
  it('parses home sliders, tabs, ongoing, newAdded, upcoming, and ranking accurately', () => {
    const home = parseHomePage(HOME_HTML_FIXTURE, BASE_URL);
    expect(home.sliders).toHaveLength(2);
    expect(home.sliders[0].id).toBe('frieren-ita.abc');
    expect(home.sliders[0].banner).toBe('https://cdn.example.com/hero1.jpg');
    expect(home.all[0].title).toBe('Sousou no Frieren');
    expect(home.subITA[0].id).toBe('sub-show.123');
    expect(home.dubbed[0].badge).toBe('ITA');
    expect(home.trending[0].title).toBe('Trending Show');
    expect(home.ongoing[0].id).toBe('ongoing-show.1');
    expect(home.newAdded[0].id).toBe('new-added.2');
    expect(home.upcomingTitle).toBe('Prossime Stagioni');
    expect(home.upcoming[0].id).toBe('upcoming-one.3');
    expect(home.topAnime[0]).toHaveLength(2);
    expect(home.topAnime[0][0].rank).toBe('1');
  });

  it('parses anime detail metadata, server sorting, IDs, trailer URL and clean synopsis', () => {
    const detail = parseDetailPage(
      DETAIL_HTML_FIXTURE,
      `${BASE_URL}/play/frieren-ita.abc`,
      BASE_URL
    );
    expect(detail.id).toBe('frieren-ita.abc');
    expect(detail.title).toBe('Sousou no Frieren (SUB ITA)');
    expect(detail.synopsis).toBe("Trama epica dell'elfa Frieren.");
    expect(detail.genres).toEqual(['Avventura', 'Fantasy']);
    expect(detail.studios).toEqual(['Madhouse']);
    expect(detail.releaseYear).toBe(2023);
    expect(detail.totalEpisodes).toBe(28);
    expect(detail.anilistId).toBe(154587);
    expect(detail.malId).toBe(52991);
    expect(detail.trailerUrl).toBe('https://www.youtube.com/watch?v=ZEkwCGJ3o7M');
    expect(detail.servers?.[0].id).toBe('9');
    expect(detail.episodes).toHaveLength(2);
    expect(detail.episodes[0].servers?.map((s) => s.id)).toEqual(['9', '8']);
    expect(detail.episodes[1].isFinal).toBe(true);
    expect(detail.related?.[0].id).toBe('frieren-2.xyz');
  });

  it('parses search results excluding sidebar widgets and builds multi-genre filter queries', () => {
    const html = `
      <div id="main">
        <div class="film-list">
          <div class="item"><a class="name" href="/play/one-piece.1">One Piece</a><img src="https://img/op.jpg"/><span class="ep">1120</span></div>
        </div>
        <div class="pagination"><span class="current">2</span><span class="total">1 di 5</span></div>
      </div>
      <aside><div class="ranking"><div class="item"><a class="name" href="/play/ignored.9">Ignored Sidebar</a></div></div></aside>
    `;
    const parsed = parseSearchPage(html, BASE_URL);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0].id).toBe('one-piece.1');
    expect(parsed.currentPage).toBe(2);
    expect(parsed.totalPages).toBe(5);

    const qs = buildFilterQuery({
      query: 'frieren',
      genres: ['1', '9'],
      dub: '1',
      type: 'tv',
      status: 'completed',
      sort: 'popular',
      page: 2,
    });
    const params = new URLSearchParams(qs);
    expect(params.get('keyword')).toBe('frieren');
    expect(params.getAll('genre')).toEqual(['1', '9']);
    expect(params.get('genre_mode')).toBe('and');
    expect(params.get('dub')).toBe('1');
    expect(params.get('type')).toBe('0');
    expect(params.get('status')).toBe('1');
    expect(params.get('sort')).toBe('6');
    expect(params.get('page')).toBe('2');

    // AnimeWorld paging-wrapper with href?page=N and go-to-page input
    const pagingWrapperHtml = `
      <div id="main">
        <div class="film-list">
          <div class="item"><a class="name" href="/play/naruto.1">Naruto</a><img src="https://img/n.jpg"/></div>
        </div>
        <div class="paging-wrapper">
          <input id="go-to-page" value="2" />
          <a id="go-next-page" href="/search?keyword=naruto&page=3">Next</a>
          <a href="/search?keyword=naruto&page=8">8</a>
        </div>
      </div>
    `;
    const parsedWrapper = parseSearchPage(pagingWrapperHtml, BASE_URL);
    expect(parsedWrapper.currentPage).toBe(2);
    expect(parsedWrapper.totalPages).toBe(8);

    // Live AnimeWorld /filter last-page HTML: empty value with placeholder="2",
    // explicit <span class="total">2</span> and paginationMaxPage=2, plus always-present #go-next-page=3
    const liveFilterLastPageHtml = `
      <div id="main">
        <div class="film-list">
          <div class="item"><a class="name" href="/play/one-piece.1">One Piece</a><img src="https://img/op.jpg"/></div>
        </div>
        <div class="paging-wrapper">
          <a href="https://www.animeworld.ac/filter?keyword=one+piece&page=1" id="go-previous-page">Precedente</a>
          <a href="https://www.animeworld.ac/filter?keyword=one+piece&page=3" id="go-next-page">Successiva</a>
          <form id="paging-form">
            <span>pagina</span>
            <input id="page-input" type="number" name="page" placeholder="2" value="" />
            <span>di</span>
            <span class="total">2</span>
          </form>
        </div>
        <script>
          window.paginationUrl = "https://www.animeworld.ac/filter";
          window.paginationMaxPage = parseInt("2");
          window.paginationExistingQuery = "keyword=one+piece";
        </script>
      </div>
    `;
    const parsedLiveLast = parseSearchPage(liveFilterLastPageHtml, BASE_URL);
    expect(parsedLiveLast.currentPage).toBe(2);
    expect(parsedLiveLast.totalPages).toBe(2);

    // Fallback to window.paginationMaxPage when .total element is absent
    const scriptOnlyMaxHtml = `
      <div id="main">
        <div class="film-list">
          <div class="item"><a class="name" href="/play/a.1">Anime A</a><img src="https://img/a.jpg"/></div>
        </div>
        <script>
          window.paginationMaxPage = parseInt("159");
        </script>
      </div>
    `;
    const parsedScriptOnly = parseSearchPage(scriptOnlyMaxHtml, BASE_URL);
    expect(parsedScriptOnly.currentPage).toBe(1);
    expect(parsedScriptOnly.totalPages).toBe(159);
  });

  it('routes keyword search through /filter so results are not capped at 40 items', async () => {
    const requestedUrls: string[] = [];
    const client = new HttpClient({
      transport: {
        async send(url) {
          requestedUrls.push(url);
          return {
            status: 200,
            headers: {},
            data: `
              <div id="main">
                <div class="film-list">
                  <div class="item"><a class="name" href="/play/love-live.1">Love Live</a><img src="https://img/ll.jpg"/></div>
                </div>
                <div class="paging-wrapper">
                  <input id="page-input" type="number" placeholder="${url.includes('page=2') ? '2' : '1'}" value="" />
                  <span class="total">6</span>
                </div>
              </div>
            `,
          };
        },
      },
    });
    const scraper = new AnimeWorldScraperService(client);
    const page1 = await scraper.searchAnime('love');
    const page2 = await scraper.searchAnime('love', undefined, 2);

    expect(requestedUrls[0]).toContain('/filter?keyword=love');
    expect(requestedUrls[0]).not.toContain('/search?');
    expect(requestedUrls[1]).toContain('/filter?keyword=love&page=2');
    expect(page1.currentPage).toBe(1);
    expect(page1.totalPages).toBe(6);
    expect(page2.currentPage).toBe(2);
    expect(page2.totalPages).toBe(6);
  });

  it('parses weekly schedule days, hero countdown, paused items and unscheduled releases', () => {
    const schedule = parseSchedulePage(SCHEDULE_HTML_FIXTURE, BASE_URL);
    expect(schedule.weekLabel).toBe('Settimana 16 dic – 22 dic');
    expect(schedule.hero?.id).toBe('next-show.1');
    expect(schedule.days).toHaveLength(2);
    expect(schedule.days[0].isToday).toBe(true);
    expect(schedule.days[0].items[0].isDone).toBe(true);
    expect(schedule.days[0].items[0].status).toBe('USCITO');
    expect(schedule.days[0].items[1].isPause).toBe(true);
    expect(schedule.unscheduled[0].tag).toBe('IRREGOLARE');
  });

  it('cleans grabber URLs and sorts HLS qualities descending', () => {
    expect(
      cleanGrabberUrl('/raw/link=https%3A%2F%2Fcdn.example.com%2Fvideo%2Fmaster.m3u8')
    ).toBe('https://cdn.example.com/video/master.m3u8');

    const m3u8 = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=854x480',
      '480p/index.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1920x1080',
      '1080p/index.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=1280x720',
      '720p/index.m3u8',
    ].join('\n');
    const qualities = parseHlsMasterPlaylist(
      m3u8,
      'https://cdn.example.com/stream/master.m3u8'
    );
    expect(qualities.map((q) => q.quality)).toEqual(['1080p', '720p', '480p']);
    expect(qualities[0].url).toBe('https://cdn.example.com/stream/1080p/index.m3u8');
  });
});

describe('Phase 3 — HttpClient Redirects, JS Challenge, Mirror Failover & Domain Sync', () => {
  it('handles 3xx redirects, document.cookie challenges, and adaptive TLD failover', async () => {
    const seenUrls: string[] = [];
    const seenCookies: Array<string | undefined> = [];

    const client = new HttpClient({
      transport: {
        async send(url, config): Promise<HttpResponse<string>> {
          seenUrls.push(url);
          seenCookies.push(config.headers.Cookie);
          if (url === 'https://www.animeworld.so/step1') {
            return {
              status: 302,
              headers: { location: '/challenge' },
              setCookies: ['s1=ok; Path=/'],
              data: '',
            };
          }
          if (url === 'https://www.animeworld.so/challenge') {
            return {
              status: 200,
              headers: { 'content-type': 'text/html' },
              data: '<script>document.cookie="js=ready; path=/"; location.href="/done";</script>',
            };
          }
          if (url === 'https://www.animeworld.so/done') {
            return {
              status: 200,
              headers: { 'content-type': 'text/html' },
              data: '<html>SUCCESS</html>',
            };
          }
          if (url === 'https://www.animeworld.so/failover') {
            return {
              status: 502,
              headers: {},
              data: 'Bad Gateway',
            };
          }
          if (url === 'https://www.animeworld.ac/failover') {
            return {
              status: 200,
              headers: {},
              data: '<html>MIRROR_OK</html>',
            };
          }
          return { status: 404, headers: {}, data: 'Not Found' };
        },
      },
    });

    const page = await client.getPage('https://www.animeworld.so/step1');
    expect(page).toBe('<html>SUCCESS</html>');
    expect(seenUrls).toEqual([
      'https://www.animeworld.so/step1',
      'https://www.animeworld.so/challenge',
      'https://www.animeworld.so/done',
    ]);
    expect(seenCookies[2]).toContain('s1=ok');
    expect(seenCookies[2]).toContain('js=ready');

    const mirrorPage = await client.getPage('https://www.animeworld.so/failover');
    expect(mirrorPage).toBe('<html>MIRROR_OK</html>');
    expect(scraperConfig.getTld()).toBe('ac');

    AppStorage.setTld('tv');
    expect(scraperConfig.getTld()).toBe('tv');
  });
});

describe('Phase 3 — Desktop UI: Home, Explore, Filters, Favorites & History', () => {
  it('renders HomeView sections, Hero/Recommended sync, Continue Watching IN PARI, and Explore day switch', async () => {
    vi.spyOn(AnimeWorldScraper, 'getHomePage').mockResolvedValue(
      parseHomePage(HOME_HTML_FIXTURE, BASE_URL)
    );
    vi.spyOn(AnimeWorldScraper, 'getSchedule').mockResolvedValue(
      parseSchedulePage(SCHEDULE_HTML_FIXTURE, BASE_URL)
    );

    AppStorage.saveWatchProgress({
      animeId: 'ongoing-show.1',
      animeTitle: 'Ongoing One',
      thumbnail: 'https://img/5.jpg',
      episodeId: 'ep-10',
      episodeNumber: 10,
      totalEpisodes: '?',
      isOngoing: true,
      currentTime: 1400,
      duration: 1420,
    });

    renderWithProviders(<AppShell />);

    await waitFor(() =>
      expect(screen.getByText('RACCOMANDATI')).toBeInTheDocument()
    );
    expect(screen.getByText('#1 RACCOMANDATO')).toBeInTheDocument();
    expect(screen.getByText('RIPRENDI A GUARDARE')).toBeInTheDocument();
    expect(screen.getByText('IN PARI')).toBeInTheDocument();
    expect(screen.getByText('ULTIMI EPISODI')).toBeInTheDocument();

    // Clicking #2 Recommended swaps Hero slide to DanDaDan
    fireEvent.click(screen.getByLabelText('RACCOMANDATO NUMERO 2: DANDADAN'));
    expect(screen.getByText('#2 RACCOMANDATO')).toBeInTheDocument();

    // Navigate to Palinsesto and switch day tab
    fireEvent.click(screen.getByLabelText('PALINSESTO SETTIMANALE'));
    await waitFor(() =>
      expect(screen.getByText('SETTIMANA 16 DIC – 22 DIC')).toBeInTheDocument()
    );
    expect(screen.getByText('Anime Uscito')).toBeInTheDocument();
    expect(screen.getByText('IN PAUSA')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /GIOVEDÌ 18 DIC/i }));
    expect(screen.getByText('Giovedì Show')).toBeInTheDocument();
  });

  it('supports FilterBottomSheet multi-genre selection, quick genre search, and apply', () => {
    const onApply = vi.fn();
    render(
      <ThemeProvider>
        <FilterBottomSheet
          isVisible={true}
          onClose={vi.fn()}
          filters={{}}
          onApply={onApply}
          onReset={vi.fn()}
        />
      </ThemeProvider>
    );

    expect(ANIME_GENRES.length).toBeGreaterThanOrEqual(45);
    const genreInput = screen.getByLabelText('FILTRA ELENCO GENERI');
    fireEvent.change(genreInput, { target: { value: 'fanta' } });
    expect(screen.getByRole('button', { name: 'Fantasy' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Azione' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fantasy' }));
    fireEvent.click(screen.getByLabelText('PULISCI FILTRO GENERI'));
    fireEvent.click(screen.getByRole('button', { name: 'Azione' }));
    fireEvent.click(screen.getByRole('button', { name: 'DOPPIATI' }));
    fireEvent.click(screen.getByRole('button', { name: 'SERIE TV' }));
    fireEvent.click(screen.getByRole('button', { name: 'APPLICA FILTRI' }));

    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({
        genres: ['9', '1'],
        dub: '1',
        type: '0',
      })
    );
  });

  it('supports multi-selection & ConfirmModal removal in FavoritesView and HistoryView', () => {
    AppStorage.toggleFavorite({
      id: 'fav-1',
      title: 'Fav Alpha',
      thumbnail: '',
      link: 'https://example.com/1',
      genres: [],
    });
    AppStorage.toggleFavorite({
      id: 'fav-2',
      title: 'Fav Beta',
      thumbnail: '',
      link: 'https://example.com/2',
      genres: [],
    });

    const { unmount } = renderWithProviders(<FavoritesView />);
    expect(screen.getByText('I MIEI PREFERITI')).toBeInTheDocument();
    expect(screen.getByText('Fav Alpha')).toBeInTheDocument();
    expect(screen.getByText('Fav Beta')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('SELEZIONA FAV ALPHA'));
    expect(screen.getByText('1 SELEZIONATO')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('RIMUOVI SELEZIONATI'));
    fireEvent.click(screen.getByRole('button', { name: 'RIMUOVI' }));

    expect(AppStorage.getFavorites().map((f) => f.id)).toEqual(['fav-2']);
    unmount();

    AppStorage.saveWatchProgress({
      animeId: 'hist-1',
      animeTitle: 'History Show',
      thumbnail: '',
      episodeId: 'ep-3',
      episodeNumber: 3,
      currentTime: 1350,
      duration: 1400,
    });

    renderWithProviders(<HistoryView />);
    expect(screen.getByText('History Show')).toBeInTheDocument();
    expect(screen.getByText('COMPLETATO')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'SVUOTA TUTTA' }));
    fireEvent.click(screen.getByRole('button', { name: 'SVUOTA' }));
    expect(AppStorage.getWatchHistory()).toHaveLength(0);
  });

  it('renders ExploreView empty state safely when schedule is empty', async () => {
    vi.spyOn(AnimeWorldScraper, 'getSchedule').mockResolvedValue({
      weekLabel: 'Settimana Vuota',
      days: [],
      unscheduled: [],
    });
    renderWithProviders(<ExploreView />);
    await waitFor(() =>
      expect(screen.getByText('NESSUNA USCITA PREVISTA IN QUESTO GIORNO')).toBeInTheDocument()
    );
  });

  it('loads additional search pages in HomeView and deduplicates overlapping results', async () => {
    vi.spyOn(AnimeWorldScraper, 'getHomePage').mockResolvedValue(
      parseHomePage(HOME_HTML_FIXTURE, BASE_URL)
    );
    const searchSpy = vi
      .spyOn(AnimeWorldScraper, 'searchAnime')
      .mockImplementation(async (_filter, _signal, page = 1) => {
        if (page === 1) {
          return {
            items: [
              { id: 'res-1', title: 'Alpha Anime', thumbnail: '', link: 'https://example.com/1', genres: [] },
              { id: 'res-2', title: 'Beta Anime', thumbnail: '', link: 'https://example.com/2', genres: [] },
            ],
            currentPage: 1,
            totalPages: 2,
          };
        }
        return {
          items: [
            { id: 'res-2', title: 'Beta Anime', thumbnail: '', link: 'https://example.com/2', genres: [] },
            { id: 'res-3', title: 'Gamma Anime', thumbnail: '', link: 'https://example.com/3', genres: [] },
          ],
          currentPage: 2,
          totalPages: 2,
        };
      });

    renderWithProviders(<AppShell />);
    await waitFor(() =>
      expect(screen.getByText('RACCOMANDATI')).toBeInTheDocument()
    );

    const searchInput = screen.getByLabelText('CERCA ANIME');
    fireEvent.focus(searchInput);
    fireEvent.change(searchInput, { target: { value: 'Alpha' } });

    await waitFor(() => expect(screen.getByText('Alpha Anime')).toBeInTheDocument());
    expect(screen.getByText('2 RISULTATI • PAGINA 1 DI 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /CARICA ALTRI RISULTATI/i }));
    await waitFor(() => expect(screen.getByText('Gamma Anime')).toBeInTheDocument());
    expect(screen.getByText('3 RISULTATI • PAGINA 2 DI 2')).toBeInTheDocument();
    expect(searchSpy).toHaveBeenCalledWith('Alpha', expect.anything(), 1);
    expect(searchSpy).toHaveBeenCalledWith('Alpha', expect.anything(), 2);
  });

  it('prefers TMDB animation 16:9 backdrops, builds fallback queries, and caches results', async () => {
    clearTmdbBackdropCache();
    expect(buildTmdbSearchQueries('Sousou no Frieren (SUB ITA)')).toEqual([
      'Sousou no Frieren',
    ]);
    expect(buildTmdbSearchQueries('Jujutsu Kaisen 2nd Season')).toEqual([
      'Jujutsu Kaisen 2nd Season',
      'Jujutsu Kaisen',
    ]);

    const best = pickBestTmdbBackdrop(
      [
        {
          id: 1,
          media_type: 'movie',
          title: 'Bleach Live',
          backdrop_path: '/live.jpg',
          genre_ids: [28],
          popularity: 90,
        },
        {
          id: 2,
          media_type: 'tv',
          name: 'Bleach',
          backdrop_path: '/anime.jpg',
          genre_ids: [16, 28],
          origin_country: ['JP'],
          popularity: 80,
        },
      ],
      'Bleach'
    );
    expect(best?.tmdbId).toBe(2);
    expect(best?.backdropUrl).toBe('https://image.tmdb.org/t/p/w1280/anime.jpg');
    expect(best?.thumbUrl).toBe('https://image.tmdb.org/t/p/w780/anime.jpg');

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [
          {
            id: 42,
            media_type: 'tv',
            name: 'Frieren',
            backdrop_path: '/frieren-bg.jpg',
            genre_ids: [16],
            origin_country: ['JP'],
            popularity: 100,
          },
        ],
      }),
    } as Response);

    const first = await fetchTmdbBackdropByTitle('Frieren (SUB ITA)', {
      token: 'test-token',
      fetcher: mockFetch as unknown as typeof fetch,
    });
    const second = await fetchTmdbBackdropByTitle('Frieren (ITA)', {
      token: 'test-token',
      fetcher: mockFetch as unknown as typeof fetch,
    });
    expect(first?.backdropUrl).toBe('https://image.tmdb.org/t/p/w1280/frieren-bg.jpg');
    expect(second?.backdropUrl).toBe('https://image.tmdb.org/t/p/w1280/frieren-bg.jpg');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][1]?.headers).toEqual(
      expect.objectContaining({ Authorization: 'Bearer test-token' })
    );
    clearTmdbBackdropCache();
  });
});
