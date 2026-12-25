import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AnimeDetailView,
  CommentsDrawer,
  extractCommentAuthors,
  filterAndSortComments,
  splitHighlightMatches,
  VideoPlayerView,
} from '@/components';
import { RouterProvider } from '@/router';
import {
  AnimeWorldScraper,
  CommentAuthError,
  HttpClient,
  AnimeWorldScraperService,
  parseCommentsHtml,
  parseItalianDateTime,
} from '@/services/scraper';
import { desktopStorageAdapter } from '@/services/storage';
import { ThemeProvider } from '@/theme';
import type { AnimeComment, AnimeDetail } from '@/types';

const SAMPLE_COMMENTS_HTML = `
<div id="scrollover" class="comments-scroll-over comment-list">
  <div class="widget comment-wrapper comment-card comment-style" data-id="102">
    <div class="comment-card-body">
      <div class="comment-head">
        <a class="comment-avatar" href="/profile/200">
          <img class="comment-author-image" src="https://img.animeworld.ac/avatars/200.jpg" />
        </a>
        <div class="comment-meta">
          <div class="comment-author-name">
            <a href="/profile/200">Kiiro</a>
            <i class="fas fa-crown comment-premium" aria-label="Gumroad Supporter"></i>
          </div>
          <div class="comment-date">20/10/2026 20:48:28</div>
        </div>
      </div>
      <div class="comment-content">Capolavoro assoluto! <img class="emojione" alt="😭" title=":sob:" src="https://cdn.jsdelivr.net/emojione/assets/4.5/png/32/1f62d.png"/><script>alert("xss")</script></div>
      <div class="comment-content-edit" style="display:none;"><textarea>HIDDEN EDIT</textarea></div>
    </div>
  </div>
  <div class="widget comment-wrapper comment-card comment-style" data-id="102">
    <div class="comment-content">Duplicato da scartare</div>
  </div>
  <div class="widget comment-wrapper comment-card comment-style" data-id="101">
    <div class="comment-card-body">
      <div class="comment-head">
        <div class="comment-author-name"><a href="/profile/100">Davion</a></div>
        <div class="comment-date">10/10/2026 14:15:00</div>
      </div>
      <div class="comment-content"><a class="user-tag" href="https://www.animeworld.ac/profile/200">@Kiiro</a> concordo (al 100%)!<img src="javascript:alert(1)" onerror="alert(2)"/></div>
    </div>
  </div>
</div>
`;

function makeMockComments(): AnimeComment[] {
  return [
    {
      id: '3',
      authorId: '10',
      authorName: 'Kiiro',
      isSupporter: true,
      supporterLabel: 'Gumroad Supporter',
      dateText: '20/10/2026 20:48:28',
      timestampMs: parseItalianDateTime('20/10/2026 20:48:28'),
      contentText: 'Episodio fantastico!',
      segments: [{ type: 'text', text: 'Episodio fantastico!' }],
    },
    {
      id: '2',
      authorId: '20',
      authorName: 'Davion',
      dateText: '15/10/2026 11:00:00',
      timestampMs: parseItalianDateTime('15/10/2026 11:00:00'),
      contentText: '@Kiiro animazione pazzesca (10/10)!',
      segments: [
        { type: 'mention', username: '@Kiiro', userId: '10' },
        { type: 'text', text: ' animazione pazzesca (10/10)!' },
      ],
    },
    {
      id: '1',
      authorId: '10',
      authorName: 'Kiiro',
      isSupporter: true,
      supporterLabel: 'Gumroad Supporter',
      dateText: '01/10/2026 09:30:00',
      timestampMs: parseItalianDateTime('01/10/2026 09:30:00'),
      contentText: 'Hype totale per il prossimo.',
      segments: [{ type: 'text', text: 'Hype totale per il prossimo.' }],
    },
  ];
}

function makeMockDetail(): AnimeDetail {
  return {
    id: 'frieren.kbcPv',
    title: 'Sousou no Frieren',
    thumbnail: 'https://img.example.com/frieren.jpg',
    synopsis: 'Fantasy bellissimo.',
    link: 'https://www.animeworld.so/play/frieren.kbcPv',
    genres: ['Fantasy'],
    totalEpisodes: 2,
    commentInfo: {
      token: 'csrf-123',
      commentId: '4594',
      referer: 'https://www.animeworld.ac/play/frieren.kbcPv/ep1tok',
    },
    episodes: [
      {
        id: 'ep1tok',
        number: 1,
        title: 'La fine del viaggio',
        dataId: 'd-1',
        commentId: '76205',
        referer: 'https://www.animeworld.ac/play/frieren.kbcPv/ep1tok',
      },
      {
        id: 'ep2tok',
        number: 2,
        title: 'Non doveva essere magia',
        dataId: 'd-2',
        commentId: '76206',
        referer: 'https://www.animeworld.ac/play/frieren.kbcPv/ep2tok',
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
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <RouterProvider>{ui}</RouterProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

describe('AnimeWorld Comments — Parser, Scraper, Filters & UI', () => {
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
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses comments safely, converts emojione to unicode, strips XSS and deduplicates IDs', () => {
    const parsed = parseCommentsHtml(SAMPLE_COMMENTS_HTML, 'https://www.animeworld.ac');
    expect(parsed).toHaveLength(2);

    expect(parsed[0]).toMatchObject({
      id: '102',
      authorId: '200',
      authorName: 'Kiiro',
      isSupporter: true,
      supporterLabel: 'Gumroad Supporter',
      avatarUrl: 'https://img.animeworld.ac/avatars/200.jpg',
      dateText: '20/10/2026 20:48:28',
      contentText: 'Capolavoro assoluto! 😭',
    });
    expect(parsed[0].contentText).not.toContain('alert');
    expect(parsed[0].contentText).not.toContain('HIDDEN EDIT');
    expect(parsed[0].timestampMs).toBe(parseItalianDateTime('20/10/2026 20:48:28'));

    expect(parsed[1]).toMatchObject({
      id: '101',
      authorId: '100',
      authorName: 'Davion',
      contentText: '@Kiiro concordo (al 100%)!',
    });
    expect(parsed[1].segments[0]).toEqual({
      type: 'mention',
      username: '@Kiiro',
      userId: '200',
      profileUrl: 'https://www.animeworld.ac/profile/200',
    });
  });

  it('handles empty comment lists and raises CommentAuthError on invalid HTML', () => {
    expect(
      parseCommentsHtml(
        '<div id="scrollover"><div class="no-comments comment-empty">Non ci sono ancora commenti</div></div>',
        'https://www.animeworld.ac'
      )
    ).toEqual([]);

    expect(() =>
      parseCommentsHtml('<html><body>Invalid CSRF token</body></html>', 'https://www.animeworld.ac')
    ).toThrow(CommentAuthError);
  });

  it('captures redirected finalUrl for commentInfo.referer and posts comments with CSRF headers', async () => {
    const sentRequests: Array<{ url: string; method: string; headers: Record<string, string> }> = [];

    const transport = {
      send: vi.fn(async (url: string, req: { method: string; headers: Record<string, string> }) => {
        sentRequests.push({ url, method: req.method, headers: req.headers });

        if (req.method === 'GET') {
          return {
            status: 200,
            headers: { 'content-type': 'text/html' },
            finalUrl: 'https://www.animeworld.ac/play/frieren.kbcPv/ep1tok',
            data: `
              <html>
                <head><meta id="csrf-token" content="live-csrf-tok" /></head>
                <body>
                  <div id="animeId" data-id="kbcPv"></div>
                  <div id="player" data-anime-id="4594"></div>
                  <h2 class="title">Frieren</h2>
                  <div class="server" data-name="9">
                    <a data-id="d-1" data-episode-id="76205" data-episode-num="1" href="/play/frieren.kbcPv/ep1tok">1</a>
                  </div>
                </body>
              </html>
            `,
          };
        }

        if (url.includes('/api/comments/anime/get/4594/76205')) {
          return {
            status: 200,
            headers: { 'content-type': 'text/html' },
            finalUrl: url,
            data: SAMPLE_COMMENTS_HTML,
          };
        }

        return {
          status: 403,
          headers: { 'content-type': 'text/plain' },
          finalUrl: url,
          data: 'Forbidden',
        };
      }),
    };

    const scraper = new AnimeWorldScraperService(new HttpClient({ transport }));
    const detail = await scraper.getAnimeDetail('frieren.kbcPv');
    expect(detail.commentInfo).toEqual({
      token: 'live-csrf-tok',
      commentId: '4594',
      referer: 'https://www.animeworld.ac/play/frieren.kbcPv/ep1tok',
    });

    const epComments = await scraper.getComments({
      commentInfo: detail.commentInfo!,
      scope: 'episode',
      episodeCommentId: detail.episodes[0].commentId,
    });
    expect(epComments).toHaveLength(2);

    const postReq = sentRequests[1];
    expect(postReq.method).toBe('POST');
    expect(postReq.url).toBe('https://www.animeworld.ac/api/comments/anime/get/4594/76205');
    expect(postReq.headers['CSRF-Token']).toBe('live-csrf-tok');
    expect(postReq.headers['X-Requested-With']).toBe('XMLHttpRequest');
    expect(postReq.headers.Origin).toBe('https://www.animeworld.ac');
    expect(postReq.headers.Referer).toBe('https://www.animeworld.ac/play/frieren.kbcPv/ep1tok');

    await expect(
      scraper.getComments({
        commentInfo: detail.commentInfo!,
        scope: 'anime',
      })
    ).rejects.toBeInstanceOf(CommentAuthError);
  });

  it('extracts sorted author options, filters by author/search, sorts and highlights safely', () => {
    const comments = makeMockComments();
    expect(extractCommentAuthors(comments)).toEqual([
      { key: 'id:10', name: 'Kiiro', id: '10', count: 2 },
      { key: 'id:20', name: 'Davion', id: '20', count: 1 },
    ]);

    expect(
      filterAndSortComments(comments, {
        authorFilter: { name: '@Kiiro' },
        searchQuery: 'hype',
      }).map((c) => c.id)
    ).toEqual(['1']);

    expect(
      filterAndSortComments(comments, { sortOrder: 'oldest' }).map((c) => c.id)
    ).toEqual(['1', '2', '3']);

    expect(splitHighlightMatches('Voto (10/10) ottimo', '(10/10)')).toEqual([
      { text: 'Voto ', isMatch: false },
      { text: '(10/10)', isMatch: true },
      { text: ' ottimo', isMatch: false },
    ]);
  });

  it('supports search button, user filter, mention click, sort toggle, scope switch and 1x CSRF retry in CommentsDrawer', async () => {
    const detail = makeMockDetail();
    const seriesComments = makeMockComments();
    const epComments: AnimeComment[] = [
      {
        id: 'ep-99',
        authorId: '10',
        authorName: 'Kiiro',
        dateText: '22/10/2026 10:00:00',
        timestampMs: parseItalianDateTime('22/10/2026 10:00:00'),
        contentText: 'Commento solo episodio 1',
        segments: [{ type: 'text', text: 'Commento solo episodio 1' }],
      },
    ];

    const getDetailSpy = vi
      .spyOn(AnimeWorldScraper, 'getAnimeDetail')
      .mockResolvedValue({
        ...detail,
        commentInfo: { ...detail.commentInfo!, token: 'refreshed-csrf' },
      });

    let firstEpCall = true;
    const getCommentsSpy = vi
      .spyOn(AnimeWorldScraper, 'getComments')
      .mockImplementation(async (params) => {
        if (params.scope === 'episode' && firstEpCall) {
          firstEpCall = false;
          throw new CommentAuthError('Expired');
        }
        return params.scope === 'episode' ? epComments : seriesComments;
      });

    const onClose = vi.fn();
    renderWithProviders(
      <CommentsDrawer
        isVisible
        onClose={onClose}
        animeId={detail.id}
        animeTitle={detail.title}
        animeCommentInfo={detail.commentInfo}
        initialScope="episode"
        episode={detail.episodes[0]}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Commento solo episodio 1')).toBeInTheDocument();
    });
    expect(getDetailSpy).toHaveBeenCalledTimes(1);
    expect(getCommentsSpy).toHaveBeenCalledTimes(2);

    // Switch to SERIE
    fireEvent.click(screen.getByTestId('comments-scope-anime'));
    await waitFor(() => {
      expect(screen.getByText('Episodio fantastico!')).toBeInTheDocument();
    });

    // Click @Kiiro mention inside Davion's comment -> filters to Kiiro (2 comments)
    fireEvent.click(screen.getByRole('button', { name: '@Kiiro' }));
    await waitFor(() => {
      expect(screen.getByTestId('comments-active-author-chip')).toHaveTextContent('@Kiiro');
      expect(screen.getByTestId('comments-count-label')).toHaveTextContent('2 / 3');
    });

    // Explicit search button submit
    const searchInput = screen.getByTestId('comments-search-input');
    fireEvent.change(searchInput, { target: { value: 'fantastico' } });
    // Before clicking CERCA, both Kiiro comments remain visible
    expect(screen.getByTestId('comments-count-label')).toHaveTextContent('2 / 3');
    fireEvent.click(screen.getByTestId('comments-search-submit'));
    await waitFor(() => {
      expect(screen.getByTestId('comments-count-label')).toHaveTextContent('1 / 3');
    });

    // Reset filters
    fireEvent.click(screen.getByTestId('comments-reset-filters'));
    await waitFor(() => {
      expect(screen.getByTestId('comments-count-label')).toHaveTextContent('3');
    });

    // Filter via user dropdown
    fireEvent.change(screen.getByTestId('comments-user-select'), {
      target: { value: 'id:20' },
    });
    await waitFor(() => {
      expect(screen.getByTestId('comments-count-label')).toHaveTextContent('1 / 3');
    });

    // Escape closes drawer via cancel event
    const dialog = screen.getByTestId('comments-drawer');
    const cancelEv = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancelEv);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens series and episode comments from AnimeDetailView without starting playback and keeps episode scope when stepping episodes', async () => {
    const detail = makeMockDetail();
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(detail);
    const getCommentsSpy = vi
      .spyOn(AnimeWorldScraper, 'getComments')
      .mockImplementation(async (params) => [
        {
          id: `${params.scope}-${params.episodeCommentId || 'all'}`,
          authorName: 'Tester',
          dateText: '20/10/2026 12:00:00',
          contentText:
            params.scope === 'anime'
              ? 'Commento serie'
              : `Commento epId ${params.episodeCommentId}`,
          segments: [
            {
              type: 'text',
              text:
                params.scope === 'anime'
                  ? 'Commento serie'
                  : `Commento epId ${params.episodeCommentId}`,
            },
          ],
        },
      ]);

    const onPlayEpisode = vi.fn();
    renderWithProviders(
      <AnimeDetailView
        animeId={detail.id}
        onBack={vi.fn()}
        onPlayEpisode={onPlayEpisode}
        onSelectAnime={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('anime-series-comments-btn')).toBeInTheDocument();
    });

    // Open series comments from controls bar
    fireEvent.click(screen.getByTestId('anime-series-comments-btn'));
    await waitFor(() => {
      expect(screen.getByText('Commento serie')).toBeInTheDocument();
    });

    // Close drawer
    fireEvent.click(screen.getByTestId('comments-close-btn'));

    // Open Episode 1 comments directly from grid EpisodeItem
    const ep1Card = screen.getByTestId('episode-item-1');
    const ep1CommentsBtn = within(ep1Card).getByTestId('episode-comments-btn-1');
    fireEvent.click(ep1CommentsBtn);
    await waitFor(() => {
      expect(screen.getByText('Commento epId 76205')).toBeInTheDocument();
    });
    expect(onPlayEpisode).not.toHaveBeenCalled();

    // Step to Episode 2 inside drawer -> stays in episode scope
    fireEvent.click(screen.getByRole('button', { name: 'COMMENTI EPISODIO SUCCESSIVO' }));
    await waitFor(() => {
      expect(screen.getByText('Commento epId 76206')).toBeInTheDocument();
    });
    expect(getCommentsSpy).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'episode', episodeCommentId: '76206' })
    );
  });

  it('opens comments from VideoPlayerView header and C shortcut without triggering player shortcuts while typing', async () => {
    const detail = makeMockDetail();
    vi.spyOn(AnimeWorldScraper, 'getAnimeDetail').mockResolvedValue(detail);
    vi.spyOn(AnimeWorldScraper, 'resolveEpisodeVideo').mockResolvedValue({
      url: 'https://cdn.example.com/ep1.mp4',
      format: 'mp4',
      headers: {},
      serverId: '9',
      serverName: 'AnimeWorld Server',
    });
    vi.spyOn(AnimeWorldScraper, 'getComments').mockResolvedValue(makeMockComments());

    renderWithProviders(
      <VideoPlayerView
        animeId={detail.id}
        episodeId="ep1tok"
        episodeNumber={1}
        animeTitle={detail.title}
        episodeDataId="d-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('player-comments-btn')).toBeInTheDocument();
    });

    // Keyboard shortcut 'c' opens drawer on current episode
    fireEvent.keyDown(window, { key: 'c' });
    await waitFor(() => {
      expect(screen.getByTestId('comments-drawer')).toBeInTheDocument();
      expect(screen.getByTestId('comments-scope-episode')).toHaveAttribute('aria-pressed', 'true');
    });

    const input = screen.getByTestId('comments-search-input');
    fireEvent.keyDown(input, { key: ' ' });
    fireEvent.keyDown(input, { key: 'f' });
    expect(screen.getByTestId('comments-drawer')).toBeInTheDocument();

    // Switch to SERIE inside player drawer
    fireEvent.click(screen.getByTestId('comments-scope-anime'));
    await waitFor(() => {
      expect(screen.getByTestId('comments-scope-anime')).toHaveAttribute('aria-pressed', 'true');
    });
  });
});
