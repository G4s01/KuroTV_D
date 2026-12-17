import { scraperConfig } from '@/services/scraper';

const ANIMEWORLD_HOST_REGEX =
  /^(?:[a-z0-9-]+\.)*animeworld\.[a-z]{2,}(?:\.[a-z]{2,})?$/i;
const CUSTOM_SCHEME_REGEX = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/\/*/;
const ACTION_HOSTS_AND_SEGMENTS = new Set(['sync', 'connect', 'pair', 'kurosync']);

export interface ParsedAnimeWorldDeepLink {
  animeId: string;
  episodeToken?: string;
  host: string;
}

export interface ParsedKuroSyncDeepLink {
  kind: 'sync_action' | 'mal_callback' | 'unknown';
  scheme: string;
  action: string;
  targetHost?: string;
  params: Record<string, string>;
  rawUrl: string;
}

export interface KuroSyncDeepLinkPayload {
  url?: string;
  token?: string;
  profile?: string;
  code?: string;
}

function safeDecodeParam(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

export function isAnimeWorldDeepLink(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (!['https:', 'http:'].includes(parsed.protocol.toLowerCase())) {
      return false;
    }
    return ANIMEWORLD_HOST_REGEX.test(parsed.hostname);
  } catch {
    return false;
  }
}

export function parseAnimeWorldDeepLink(
  rawUrl: string
): ParsedAnimeWorldDeepLink | null {
  if (!isAnimeWorldDeepLink(rawUrl)) return null;

  try {
    const parsed = new URL(rawUrl.trim());
    const segments = parsed.pathname.split('/').filter(Boolean);
    const playIdx = segments.findIndex(
      (seg) => seg.toLowerCase() === 'play' || seg.toLowerCase() === 'anime'
    );
    if (playIdx < 0 || !segments[playIdx + 1]) {
      return null;
    }

    const animeId = decodeURIComponent(segments[playIdx + 1]).trim();
    if (!animeId) return null;

    const rawEpisodeToken = segments[playIdx + 2];
    const episodeToken = rawEpisodeToken
      ? decodeURIComponent(rawEpisodeToken).trim()
      : undefined;

    return {
      animeId,
      episodeToken: episodeToken || undefined,
      host: parsed.hostname.toLowerCase(),
    };
  } catch {
    return null;
  }
}

/**
 * Parses QR JSON, `kurosync://`, `kurotv://`, and Web Console connection/pairing URLs.
 */
export function parseKuroSyncDeepLink(
  deepLink: string
): KuroSyncDeepLinkPayload | null {
  if (!deepLink) return null;
  const cleanLink = deepLink.trim();
  if (!cleanLink || isAnimeWorldDeepLink(cleanLink)) return null;

  if (cleanLink.startsWith('{') && cleanLink.endsWith('}')) {
    try {
      const data = JSON.parse(cleanLink) as Record<string, unknown>;
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        const url =
          String(data.url || data.serverUrl || data.baseUrl || '').trim() ||
          undefined;
        const token =
          String(data.token || data.deviceToken || '').trim() || undefined;
        const profile =
          String(data.profile || data.profileId || '').trim() || undefined;
        const rawCode = String(data.code || data.pairCode || '').trim();
        const code = rawCode ? rawCode.toUpperCase() : undefined;
        if (url || token || code || profile) {
          return { url, token, profile, code };
        }
      }
    } catch {
      // Fallback to URL parsing
    }
  }

  const schemeMatch = cleanLink.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//);
  const scheme = schemeMatch ? schemeMatch[1].toLowerCase() : null;
  const isCustomScheme = scheme === 'kurosync' || scheme === 'kurotv';
  const lower = cleanLink.toLowerCase();
  const hasKnownParams =
    lower.includes('url=') ||
    lower.includes('endpoint=') ||
    lower.includes('server=') ||
    lower.includes('serverurl=') ||
    lower.includes('baseurl=') ||
    lower.includes('token=') ||
    lower.includes('qrtoken=') ||
    lower.includes('exchangetoken=') ||
    lower.includes('code=') ||
    lower.includes('paircode=') ||
    lower.includes('/pair') ||
    lower.includes('/connect');

  if (!isCustomScheme && !hasKnownParams) {
    return null;
  }

  try {
    const isStandardUrl = /^https?:\/\//i.test(cleanLink);
    const urlToParse = isStandardUrl
      ? cleanLink
      : cleanLink.replace(CUSTOM_SCHEME_REGEX, 'https://dummy.local/');

    const parsed = new URL(urlToParse);
    let url =
      (
        parsed.searchParams.get('url') ??
        parsed.searchParams.get('endpoint') ??
        parsed.searchParams.get('server') ??
        parsed.searchParams.get('serverUrl') ??
        parsed.searchParams.get('baseUrl') ??
        ''
      ).trim() || undefined;

    if (!url && isStandardUrl && parsed.origin && parsed.origin !== 'null') {
      url = parsed.origin;
    }

    const token =
      (
        parsed.searchParams.get('token') ??
        parsed.searchParams.get('qrToken') ??
        parsed.searchParams.get('exchangeToken') ??
        ''
      ).trim() || undefined;
    const profile =
      (
        parsed.searchParams.get('profile') ??
        parsed.searchParams.get('profileId') ??
        ''
      ).trim() || undefined;
    const rawCode = (
      parsed.searchParams.get('code') ??
      parsed.searchParams.get('pairCode') ??
      ''
    ).trim();
    const code = rawCode ? rawCode.toUpperCase() : undefined;

    if (!url && !token && !profile && !code) {
      return null;
    }
    return { url, token, profile, code };
  } catch {
    let url: string | undefined;
    const urlMatch = cleanLink.match(
      /[?&](?:url|endpoint|server|baseUrl|serverUrl)=([^&]+)/i
    );
    if (urlMatch) {
      url = safeDecodeParam(urlMatch[1]).trim() || undefined;
    } else if (/^https?:\/\//i.test(cleanLink)) {
      const originMatch = cleanLink.match(/^(https?:\/\/[^/?#]+)/i);
      if (originMatch) url = originMatch[1];
    }

    const tokenMatch = cleanLink.match(
      /[?&](?:token|qrToken|exchangeToken)=([^&]+)/i
    );
    const profileMatch = cleanLink.match(/[?&](?:profile|profileId)=([^&]+)/i);
    const codeMatch = cleanLink.match(/[?&](?:code|pairCode)=([^&]+)/i);

    const token = tokenMatch
      ? safeDecodeParam(tokenMatch[1]).trim() || undefined
      : undefined;
    const profile = profileMatch
      ? safeDecodeParam(profileMatch[1]).trim() || undefined
      : undefined;
    const rawCode = codeMatch ? safeDecodeParam(codeMatch[1]).trim() : '';
    const code = rawCode ? rawCode.toUpperCase() : undefined;

    if (!url && !token && !profile && !code) {
      return null;
    }
    return { url, token, profile, code };
  }
}

export function isMalAuthCallbackDeepLink(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim().toLowerCase();
  return (
    trimmed.startsWith('kurotv://mal-callback') ||
    trimmed.startsWith('kurotv:///mal-callback')
  );
}

export function isKuroSyncActionDeepLink(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || isAnimeWorldDeepLink(trimmed)) return false;
  if (parseKuroSyncDeepLink(trimmed) !== null) return true;
  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//);
  const scheme = schemeMatch?.[1].toLowerCase();
  if (scheme === 'kurosync') return true;
  const stripped = trimmed.replace(CUSTOM_SCHEME_REGEX, '').split(/[/?#]/)[0]?.toLowerCase() || '';
  return ACTION_HOSTS_AND_SEGMENTS.has(stripped);
}

/**
 * Parses custom `kurosync://` and `kurotv://` URIs safely without mutating any state.
 * Sync/pairing links always require explicit ConfirmModal user consent before mutating config.
 */
export function parseCustomAppDeepLink(
  rawUrl: string
): ParsedKuroSyncDeepLink | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    const scheme = parsed.protocol.replace(/:$/, '').toLowerCase();
    if (scheme !== 'kurosync' && scheme !== 'kurotv') {
      return null;
    }

    const hostPart = parsed.hostname.toLowerCase();
    const pathSegments = parsed.pathname.split('/').filter(Boolean);
    const action = (hostPart || pathSegments[0] || '').toLowerCase();

    const params: Record<string, string> = {};
    parsed.searchParams.forEach((value, key) => {
      params[key] = value;
    });

    if (action === 'mal-callback' || pathSegments[0] === 'mal-callback') {
      return {
        kind: 'mal_callback',
        scheme,
        action: 'mal-callback',
        params,
        rawUrl: trimmed,
      };
    }

    if (
      scheme === 'kurosync' ||
      action === 'pair' ||
      action === 'connect' ||
      action === 'sync'
    ) {
      const candidateServer =
        params.server || params.url || params.endpoint || params.host || '';
      let targetHost = candidateServer || undefined;
      if (candidateServer) {
        try {
          targetHost = new URL(candidateServer).host;
        } catch {
          targetHost = candidateServer;
        }
      }

      return {
        kind: 'sync_action',
        scheme,
        action: action || 'connect',
        targetHost,
        params,
        rawUrl: trimmed,
      };
    }

    return {
      kind: 'unknown',
      scheme,
      action,
      params,
      rawUrl: trimmed,
    };
  } catch {
    return null;
  }
}

export function buildAnimeShareUrl(animeId: string): string {
  const baseUrl = scraperConfig.getBaseUrl().replace(/\/+$/, '');
  const cleanId = animeId.replace(/^\/+/, '');
  return `${baseUrl}/play/${cleanId}`;
}
