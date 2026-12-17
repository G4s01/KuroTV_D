import * as cheerio from 'cheerio/slim';
import type { AnimeDetail, AnimeItem, Episode, VideoServer } from '@/types';
import {
  cleanSynopsis,
  extractAniListId,
  extractMalId,
  extractSlugFromUrl,
  resolveUrl,
  sanitizeText,
} from '../utils';

const SERVER_NAMES: Record<string, string> = {
  '9': 'AnimeWorld Server',
  '8': 'Streamtape',
  '6': 'Server 2',
  '2': 'DoodStream',
  '3': 'VVVVID',
  '4': 'YouTube',
  '17': 'Userload',
  '18': 'VUP',
  '25': 'Streamlare',
};

export function parseDetailPage(
  html: string,
  pageUrl: string,
  baseUrl: string
): AnimeDetail {
  const $ = cheerio.load(html);

  const title =
    sanitizeText($('h2.title, h1.title, .anime-title, .title').first().text()) ||
    'Anime Senza Titolo';

  const thumbnail =
    $('#thumbnail-watch > img, .poster img, .thumb img').first().attr('data-src') ||
    $('#thumbnail-watch > img, .poster img, .thumb img').first().attr('src') ||
    '';

  const rawSynopsis =
    $('div.desc, .synopsis, .description').first().html() ||
    $('div.desc, .synopsis, .description').first().text();
  const synopsis = cleanSynopsis(rawSynopsis);

  const animeIdAttr = $('#animeId').attr('data-id');
  const slugFromUrl = extractSlugFromUrl(pageUrl);
  const animeId = slugFromUrl || animeIdAttr || title;
  const link = resolveUrl(pageUrl, baseUrl);

  let category = '';
  let audio = '';
  let releaseDate = '';
  let season = '';
  const studios: string[] = [];
  const genres: string[] = [];
  let rating = '';
  let duration = '';
  let totalEpisodesStr = '';
  let status = '';
  let views = '';

  const infoRow = $(
    '#main > div > div.widget.info > div > div > div.info.col-md-9 > div.row, .widget.info .info .row, .widget.info'
  );

  const dtElements = infoRow.find('dt');
  const ddElements = infoRow.find('dd');

  if (dtElements.length > 0) {
    dtElements.each((i, dt) => {
      const $dt = $(dt);
      const dtText = $dt.text().toLowerCase().trim();
      let dd = $dt.next('dd');
      if (dd.length === 0) {
        dd = $dt.parent().find('dd');
      }
      if (dd.length === 0 && ddElements.length > i) {
        dd = ddElements.eq(i);
      }
      const ddText = sanitizeText(dd.text());

      if (dtText) {
        if (dtText.includes('categoria')) category = ddText;
        else if (dtText.includes('audio')) audio = ddText;
        else if (dtText.includes('data')) releaseDate = ddText;
        else if (dtText.includes('stagione')) season = ddText;
        else if (dtText.includes('studio')) {
          dd.find('a').each((_, a) => {
            const s = sanitizeText($(a).text());
            if (s) studios.push(s);
          });
          if (studios.length === 0 && ddText) studios.push(ddText);
        } else if (dtText.includes('gener')) {
          dd.find('a').each((_, a) => {
            const g = sanitizeText($(a).text());
            if (g) genres.push(g);
          });
          if (genres.length === 0 && ddText) genres.push(ddText);
        } else if (dtText.includes('voto')) rating = ddText;
        else if (dtText.includes('durata')) duration = ddText;
        else if (dtText.includes('episod')) totalEpisodesStr = ddText;
        else if (dtText.includes('stato')) status = ddText;
        else if (dtText.includes('visualizzazion')) views = ddText;
      }
    });
  }

  if (dtElements.length === 0 && ddElements.length > 0) {
    category = sanitizeText(ddElements.eq(0).text());
    audio = sanitizeText(ddElements.eq(1).text());
    releaseDate = sanitizeText(ddElements.eq(2).text());
    season = sanitizeText(ddElements.eq(3).text());

    ddElements
      .eq(4)
      .find('a')
      .each((_, a) => {
        const s = sanitizeText($(a).text());
        if (s) studios.push(s);
      });
    if (studios.length === 0 && ddElements.eq(4).text()) {
      studios.push(sanitizeText(ddElements.eq(4).text()));
    }

    ddElements
      .eq(5)
      .find('a')
      .each((_, a) => {
        const g = sanitizeText($(a).text());
        if (g) genres.push(g);
      });
    if (genres.length === 0 && ddElements.eq(5).text()) {
      genres.push(sanitizeText(ddElements.eq(5).text()));
    }

    rating = sanitizeText(ddElements.eq(6).text());
    duration = sanitizeText(ddElements.eq(7).text());
    totalEpisodesStr = sanitizeText(ddElements.eq(8).text());
    status = sanitizeText(ddElements.eq(9).text());
    views = sanitizeText(ddElements.eq(10).text());
  }

  const anilistEl = $('#anilist-button');
  const anilistHref =
    anilistEl.attr('href') || anilistEl.find('a').attr('href') || undefined;
  const anilistDataId =
    anilistEl.attr('data-id') || anilistEl.attr('data-anilist-id');
  const anilistId = anilistDataId
    ? parseInt(anilistDataId, 10)
    : extractAniListId(anilistHref);

  const malEl = $('#mal-button');
  const malHref =
    malEl.attr('href') ||
    malEl.find('a').attr('href') ||
    $("a[href*='myanimelist.net/anime/']").first().attr('href') ||
    undefined;
  const malDataId = malEl.attr('data-id') || malEl.attr('data-mal-id');
  const malId = malDataId ? parseInt(malDataId, 10) : extractMalId(malHref);

  let trailerUrl: string | undefined = undefined;
  const trailerIframe = $(
    "iframe[src*='youtube'], iframe[src*='youtu.be'], #trailer iframe, #modal-trailer iframe, .trailer iframe"
  );
  if (trailerIframe.length > 0) {
    trailerUrl =
      trailerIframe.attr('src') || trailerIframe.attr('data-src') || undefined;
  }

  if (!trailerUrl) {
    const trailerAnchor = $(
      "a#trailer, a.trailer, a[data-target='#trailer'], a[href*='youtube.com'], a[href*='youtu.be']"
    );
    if (trailerAnchor.length > 0) {
      trailerUrl =
        trailerAnchor.attr('href') ||
        trailerAnchor.attr('data-video') ||
        trailerAnchor.attr('data-url') ||
        undefined;
    }
  }

  if (!trailerUrl) {
    const dataTrailerEl = $(
      "[data-trailer], [data-youtube], [data-video*='youtube']"
    );
    if (dataTrailerEl.length > 0) {
      trailerUrl =
        dataTrailerEl.attr('data-trailer') ||
        dataTrailerEl.attr('data-youtube') ||
        dataTrailerEl.attr('data-video') ||
        undefined;
    }
  }

  const nextEpEl = $('#next-episode');
  let nextEpisode: string | undefined = undefined;
  if (nextEpEl.length > 0) {
    const calDate = nextEpEl.attr('data-calendar-date') || '';
    const calTime = nextEpEl.attr('data-calendar-time') || '';
    if (calDate || calTime) {
      nextEpisode = `${calDate} ${calTime}`.trim();
    }
  }

  const commentToken = $('meta#csrf-token').attr('content') || '';
  const commentId =
    $('#player').attr('data-anime-id') ||
    $('#loveButton').attr('data-id') ||
    animeIdAttr ||
    animeId;
  const commentInfo = commentToken
    ? {
        token: commentToken,
        commentId,
        referer: link,
      }
    : undefined;

  const servers: VideoServer[] = [];
  const totalEpCount = parseInt(totalEpisodesStr, 10);

  $('div.server').each((_, serverEl) => {
    const $server = $(serverEl);
    const serverId = $server.attr('data-name') || '';
    if (!serverId) return;

    const serverName = SERVER_NAMES[serverId] || `Server ${serverId}`;
    const canDownload = serverId !== '4';
    const serverEpisodes: Episode[] = [];

    $server.find('a').each((i, epEl) => {
      const attribs =
        (epEl as unknown as { attribs?: Record<string, string> }).attribs || {};
      const $ep = $(epEl);
      const epTitle = sanitizeText($ep.text());
      const epAttrNum =
        attribs['data-episode-num'] ||
        attribs['data-episode'] ||
        attribs['data-num'] ||
        $ep.attr('data-episode-num') ||
        $ep.attr('data-episode') ||
        $ep.attr('data-num');
      let epNumber = epAttrNum ? parseInt(epAttrNum, 10) : NaN;
      if (isNaN(epNumber)) {
        const match = epTitle.match(/\b\d+\b/);
        epNumber = match ? parseInt(match[0], 10) : i + 1;
      }

      const dataId = attribs['data-id'] || $ep.attr('data-id') || '';
      const commentEpId =
        attribs['data-episode-id'] || $ep.attr('data-episode-id') || '';
      const epHref = attribs['href'] || $ep.attr('href') || '';
      const epReferer = resolveUrl(epHref, baseUrl);
      const isFinal = !isNaN(totalEpCount) && totalEpCount === epNumber;

      serverEpisodes.push({
        id: dataId || `${animeId}-ep-${epNumber}`,
        number: epNumber,
        title: epTitle || `Episodio ${epNumber}`,
        dataId,
        commentId: commentEpId,
        referer: epReferer,
        isFinal,
        servers: [
          {
            id: serverId,
            name: serverName,
            canDownload,
            dataId,
            referer: epReferer,
          },
        ],
      });
    });

    servers.push({
      id: serverId,
      name: serverName,
      canDownload,
      episodes: serverEpisodes,
    });
  });

  servers.sort((a, b) => {
    if (a.id === '9') return -1;
    if (b.id === '9') return 1;
    return 0;
  });

  const episodeServersMap = new Map<number, VideoServer[]>();
  for (const s of servers) {
    if (!s.episodes) continue;
    for (const ep of s.episodes) {
      let list = episodeServersMap.get(ep.number);
      if (!list) {
        list = [];
        episodeServersMap.set(ep.number, list);
      }
      list.push({
        id: s.id,
        name: s.name,
        canDownload: s.canDownload,
        dataId: ep.dataId,
        referer: ep.referer,
      });
    }
  }

  const primaryServer = servers.find((s) => s.id === '9') || servers[0];
  const primaryEpisodes: Episode[] = [];

  if (primaryServer?.episodes) {
    for (const ep of primaryServer.episodes) {
      const allEpServers = episodeServersMap.get(ep.number);
      primaryEpisodes.push({
        ...ep,
        servers:
          allEpServers && allEpServers.length > 0 ? allEpServers : ep.servers,
      });
    }
  }

  const parseRelatedList = (selector: string): AnimeItem[] => {
    const list: AnimeItem[] = [];
    $(selector).each((_, el) => {
      const $el = $(el);
      const nameEl = $el.find('a.name, .title a, a').first();
      const relTitle = sanitizeText(nameEl.text());
      const relHref = nameEl.attr('href') || '';
      const relLink = resolveUrl(relHref, baseUrl);
      const relThumb =
        $el.find('img').attr('data-src') || $el.find('img').attr('src') || '';
      const relId = extractSlugFromUrl(relLink);

      if (relTitle && relLink) {
        list.push({
          id: relId || relTitle,
          title: relTitle,
          thumbnail: relThumb,
          link: relLink,
          genres: [],
        });
      }
    });
    return list;
  };

  const similar = parseRelatedList('div.film-list > div.item');
  const related = parseRelatedList('div.related > div.item');

  let releaseYear: number | undefined = undefined;
  const yearMatch = releaseDate.match(/\b(19\d{2}|20\d{2})\b/);
  if (yearMatch) {
    releaseYear = parseInt(yearMatch[1], 10);
  }

  let totalEpisodes: number | string | undefined = undefined;
  if (totalEpisodesStr) {
    const clean = totalEpisodesStr.trim();
    if (clean.includes('/')) {
      const parts = clean.split('/').map((p) => p.trim());
      if (parts.length >= 2) {
        const totalPart = parts[1];
        if (totalPart && totalPart.includes('?')) {
          totalEpisodes = totalPart;
        } else {
          const num = parseInt(totalPart, 10);
          totalEpisodes = !isNaN(num) ? num : totalPart;
        }
      }
    } else if (clean.includes('?')) {
      totalEpisodes = clean;
    } else {
      const num = parseInt(clean, 10);
      totalEpisodes = !isNaN(num) ? num : clean;
    }
  }

  if (!trailerUrl) {
    const ytServer = servers.find((s) => s.id === '4');
    if (ytServer?.episodes && ytServer.episodes.length > 0) {
      const firstEp = ytServer.episodes[0];
      if (firstEp.videoUrl) {
        trailerUrl = firstEp.videoUrl;
      } else if (
        typeof firstEp.referer === 'string' &&
        (firstEp.referer.includes('youtube') || firstEp.referer.includes('youtu.be'))
      ) {
        trailerUrl = firstEp.referer;
      }
    }
  }

  if (trailerUrl) {
    if (trailerUrl.startsWith('//')) {
      trailerUrl = `https:${trailerUrl}`;
    }
    const embedMatch = trailerUrl.match(/youtube\.com\/embed\/([a-zA-Z0-9_-]+)/);
    if (embedMatch && embedMatch[1]) {
      trailerUrl = `https://www.youtube.com/watch?v=${embedMatch[1]}`;
    }
  }

  return {
    id: animeId,
    title,
    thumbnail,
    synopsis,
    link,
    genres,
    episodes: primaryEpisodes,
    servers,
    serverList: servers,
    rating: rating || undefined,
    duration: duration || undefined,
    studio: studios[0] || undefined,
    studios,
    category: category || undefined,
    audio: audio || undefined,
    season: season || undefined,
    releaseDate: releaseDate || undefined,
    releaseYear,
    status: status || undefined,
    views: views || undefined,
    totalEpisodes,
    nextEpisode,
    anilistId,
    anilistLink: anilistHref,
    malId,
    myanimelistLink: malHref,
    trailer: trailerUrl,
    trailerUrl,
    commentInfo,
    similar,
    related,
  };
}
