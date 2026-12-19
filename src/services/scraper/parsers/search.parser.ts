import * as cheerio from 'cheerio/slim';
import type { AnimeItem, SearchFilter } from '@/types';
import {
  extractBackgroundUrl,
  extractSlugFromUrl,
  resolveUrl,
  sanitizeText,
} from '../utils';

export interface SearchResult {
  items: AnimeItem[];
  currentPage: number;
  totalPages: number;
}

export function parseSearchPage(html: string, baseUrl: string): SearchResult {
  const $ = cheerio.load(html);
  const items: AnimeItem[] = [];
  const seenIds = new Set<string>();

  const cardElements = $(
    '#main .film-list > .item, .content .film-list > .item, .film-list > .item, #main .film-listnext > .item, .content .film-listnext > .item, .film-listnext .item, .film-list .film-item'
  ).not(
    '.simple-film-list .item, .ranking .item, aside .item, .widget.ranking .item, .widget.simple-film-list .item, .widget-body .simple-film-list .item'
  );

  cardElements.each((_, el) => {
    const $el = $(el);
    let nameEl = $el.find('a.name, .title a, a.title, .name a').first();
    if (nameEl.length === 0) {
      nameEl = $el.find('a').not('.poster, .thumb').first();
    }
    if (nameEl.length === 0) {
      nameEl = $el.find('a').first();
    }

    const title =
      sanitizeText(nameEl.text()) ||
      sanitizeText(nameEl.attr('title')) ||
      sanitizeText($el.find('.name, .title').text());
    const rawHref =
      nameEl.attr('href') ||
      $el.find('a.poster, a.thumb, a').first().attr('href') ||
      '';
    const link = resolveUrl(rawHref, baseUrl);
    const id = extractSlugFromUrl(link);

    if (!title || !link || (id && seenIds.has(id))) return;
    if (id) seenIds.add(id);

    const thumbnail =
      $el.find('img').attr('data-src') ||
      $el.find('img').attr('src') ||
      extractBackgroundUrl($el.attr('style')) ||
      '';

    const badge = sanitizeText($el.find('.ep, .status, .badge').text());
    const genres: string[] = [];
    $el.find('.genre a, .genres a').each((_, g) => {
      const genreText = sanitizeText($(g).text());
      if (genreText) genres.push(genreText);
    });

    items.push({
      id: id || title,
      title,
      thumbnail,
      link,
      badge: badge || undefined,
      genres,
    });
  });

  let totalPages = 1;
  let currentPage = 1;
  let hasExplicitTotal = false;

  const extractPageFromHref = (href: string | undefined): number | null => {
    if (!href) return null;
    const match = href.match(/[?&]page=(\d+)/i);
    if (!match || !match[1]) return null;
    const parsed = parseInt(match[1], 10);
    return !isNaN(parsed) && parsed > 0 ? parsed : null;
  };

  // Authoritative max page sources (AnimeWorld /filter renders both <span class="total">
  // and `window.paginationMaxPage = parseInt("N")`).
  const totalEl = $(
    '.paging-wrapper .total, .paging .total, .pagination .total'
  ).first();
  if (totalEl.length > 0) {
    const text = totalEl.text().trim();
    const match = text.match(/(?:di|\/)\s*(\d+)/i) || text.match(/(\d+)\s*$/);
    if (match && match[1]) {
      const parsedTotal = parseInt(match[1], 10);
      if (!isNaN(parsedTotal) && parsedTotal > 0) {
        totalPages = Math.max(totalPages, parsedTotal);
        hasExplicitTotal = true;
      }
    }
  }

  const maxPageScriptMatch = html.match(
    /window\.paginationMaxPage\s*=\s*(?:parseInt\(\s*["']?(\d+)["']?\s*\)|(\d+))/i
  );
  if (maxPageScriptMatch) {
    const rawMax = maxPageScriptMatch[1] || maxPageScriptMatch[2];
    const parsedMax = rawMax ? parseInt(rawMax, 10) : NaN;
    if (!isNaN(parsedMax) && parsedMax > 0) {
      totalPages = hasExplicitTotal ? Math.max(totalPages, parsedMax) : parsedMax;
      hasExplicitTotal = true;
    }
  }

  if (!hasExplicitTotal) {
    $('.paging-wrapper a, .pagination a, .paging a, a.next, #go-next-page, a[rel="next"]').each(
      (_, a) => {
        const $a = $(a);
        const hrefPage = extractPageFromHref($a.attr('href'));
        if (hrefPage && hrefPage > totalPages) {
          totalPages = hrefPage;
        }
        const text = $a.text().trim();
        if (/^\d+$/.test(text)) {
          const pageNum = parseInt(text, 10);
          if (!isNaN(pageNum) && pageNum > totalPages) {
            totalPages = pageNum;
          }
        }
      }
    );
  }

  let hasExplicitCurrent = false;
  const activePageEl = $(
    '.paging-wrapper .current, .pagination .active, .paging .active, .pagination .current, .paging .current'
  ).first();
  if (activePageEl.length > 0) {
    const parsedCurrent = parseInt(activePageEl.text().trim(), 10);
    if (!isNaN(parsedCurrent) && parsedCurrent > 0) {
      currentPage = parsedCurrent;
      hasExplicitCurrent = true;
    }
  }

  if (!hasExplicitCurrent) {
    // AnimeWorld's /filter renders `<input id="page-input" placeholder="2" value="">`.
    const pageInput = $(
      'input#page-input, input#go-to-page, .paging-wrapper input[type="number"]'
    ).first();
    const rawVal = String(pageInput.val() || pageInput.attr('placeholder') || '').trim();
    const parsedInput = parseInt(rawVal, 10);
    if (!isNaN(parsedInput) && parsedInput > 0) {
      currentPage = parsedInput;
      hasExplicitCurrent = true;
    }
  }

  if (!hasExplicitCurrent) {
    const prevHrefPage = extractPageFromHref($('#go-previous-page').attr('href'));
    if (prevHrefPage !== null && prevHrefPage >= 1) {
      currentPage = prevHrefPage + 1;
      hasExplicitCurrent = true;
    } else {
      const nextHrefPage = extractPageFromHref($('#go-next-page').attr('href'));
      if (nextHrefPage !== null && nextHrefPage > 1) {
        currentPage = nextHrefPage - 1;
        hasExplicitCurrent = true;
      }
    }
  }

  if (totalPages === 1 && currentPage > 1) {
    totalPages = currentPage;
  }

  if (!hasExplicitTotal) {
    const nextBtn = $(
      '.paging-wrapper a.next:not(.disabled), .paging a.next:not(.disabled), .pagination a.next:not(.disabled), #go-next-page:not(.disabled), a[rel="next"]'
    ).first();
    if (nextBtn.length > 0) {
      const nextHrefPage = extractPageFromHref(nextBtn.attr('href'));
      const nextTarget = nextHrefPage || currentPage + 1;
      if (nextTarget > totalPages) {
        totalPages = nextTarget;
      }
    }
  }

  return {
    items,
    currentPage,
    totalPages,
  };
}

export function buildFilterQuery(filter: SearchFilter): string {
  const params = new URLSearchParams();

  const queryTerm = filter.query || filter.keyword;
  if (queryTerm) {
    params.append('keyword', queryTerm.trim());
  }

  const rawGenres =
    filter.genres ||
    (Array.isArray(filter.genre)
      ? filter.genre
      : filter.genre !== undefined && filter.genre !== ''
        ? [filter.genre]
        : []);
  if (rawGenres.length > 0) {
    for (const g of rawGenres) {
      if (g !== undefined && g !== '') {
        params.append('genre', String(g));
      }
    }
    if (rawGenres.length > 1) {
      params.append('genre_mode', filter.genreMode || 'and');
    }
  }

  if (filter.year) {
    params.append('year', String(filter.year));
  }

  const rawSort =
    filter.sort !== undefined && filter.sort !== '' ? filter.sort : filter.order;
  if (rawSort !== undefined && rawSort !== '') {
    let resolvedSort = String(rawSort);
    switch (resolvedSort.toLowerCase()) {
      case 'recent':
      case 'recenti':
      case 'release_date':
      case 'release_date:desc':
        resolvedSort = '5';
        break;
      case 'latest':
      case 'post_date':
      case 'post_date:desc':
      case 'updated':
        resolvedSort = '1';
        break;
      case 'popular':
      case 'views':
      case 'views:desc':
        resolvedSort = '6';
        break;
      case 'rating':
      case 'vote':
      case 'vote:desc':
        resolvedSort = '7';
        break;
      case 'az':
      case 'title:asc':
        resolvedSort = '2';
        break;
      case 'za':
      case 'title:desc':
        resolvedSort = '3';
        break;
    }
    params.append('sort', resolvedSort);
  }

  if (filter.status !== undefined && filter.status !== '') {
    let resolvedStatus = String(filter.status);
    switch (resolvedStatus.toLowerCase()) {
      case 'ongoing':
      case 'airing':
        resolvedStatus = '0';
        break;
      case 'completed':
      case 'finished':
        resolvedStatus = '1';
        break;
      case 'upcoming':
        resolvedStatus = '2';
        break;
      case 'dropped':
        resolvedStatus = '3';
        break;
    }
    params.append('status', resolvedStatus);
  }

  if (filter.season !== undefined && filter.season !== '') {
    params.append('season', String(filter.season));
  }

  if (filter.type) {
    let resolvedType = String(filter.type);
    switch (resolvedType.toLowerCase()) {
      case 'tv':
      case 'anime':
      case 'series':
        resolvedType = '0';
        break;
      case 'movie':
      case 'movies':
      case 'film':
        resolvedType = '4';
        break;
      case 'ova':
        resolvedType = '1';
        break;
      case 'ona':
        resolvedType = '2';
        break;
      case 'special':
      case 'specials':
        resolvedType = '3';
        break;
      case 'music':
        resolvedType = '5';
        break;
    }
    params.append('type', resolvedType);
  }

  if (filter.dub !== undefined && filter.dub !== '') {
    let resolvedDub = String(filter.dub);
    switch (resolvedDub.toLowerCase()) {
      case 'dub':
      case 'dubbed':
      case 'ita':
      case '1':
        resolvedDub = '1';
        break;
      case 'sub':
      case 'subbed':
      case 'jap':
      case '0':
        resolvedDub = '0';
        break;
    }
    params.append('dub', resolvedDub);
  } else if (filter.audio) {
    const audioVal = String(filter.audio).toLowerCase();
    if (audioVal === 'ita' || audioVal === 'dub') {
      params.append('dub', '1');
    } else if (audioVal === 'jap' || audioVal === 'sub') {
      params.append('dub', '0');
    } else {
      params.append('audio', String(filter.audio));
    }
  }

  if (filter.page && filter.page > 1) {
    params.append('page', String(filter.page));
  }

  return params.toString();
}
