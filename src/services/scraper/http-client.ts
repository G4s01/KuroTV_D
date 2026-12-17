import { isTauriRuntime } from '@/services/tauri/platform';
import { scraperConfig } from './config';
import { CookieJar } from './cookie-jar';
import { resolveUrl } from './utils';

export interface HttpRequestConfig {
  method?: 'GET' | 'POST' | 'HEAD';
  headers?: Record<string, string>;
  data?: unknown;
  responseType?: 'text' | 'json';
  timeout?: number;
  maxRedirects?: number;
  validateStatus?: (status: number) => boolean;
  signal?: AbortSignal;
}

export interface HttpResponse<T = unknown> {
  status: number;
  headers: Record<string, string>;
  setCookies?: string[];
  data: T;
  finalUrl?: string;
}

export interface HttpTransport {
  send(
    url: string,
    config: {
      method: string;
      headers: Record<string, string>;
      body?: string;
      timeoutMs: number;
      signal?: AbortSignal;
    }
  ): Promise<HttpResponse<string>>;
}

interface RustHttpFetchResponse {
  status: number;
  finalUrl: string;
  headers: Record<string, string>;
  setCookies: string[];
  body: string;
}

export interface HttpClientOptions {
  cookieJar?: CookieJar;
  timeout?: number;
  maxRedirects?: number;
  transport?: HttpTransport;
}

function serializeRequestBody(
  data: unknown,
  headers: Record<string, string>
): string | undefined {
  if (data === undefined || data === null) return undefined;
  if (typeof data === 'string') return data;
  if (data instanceof URLSearchParams) {
    if (!headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
    }
    return data.toString();
  }
  if (!headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = 'application/json; charset=UTF-8';
  }
  return JSON.stringify(data);
}

function createDefaultTransport(): HttpTransport {
  return {
    async send(url, req) {
      if (req.signal?.aborted) {
        const abortErr = new Error('Aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      if (isTauriRuntime()) {
        const { invoke } = await import('@tauri-apps/api/core');
        const racePromise = invoke<RustHttpFetchResponse>('http_fetch_page', {
          request: {
            url,
            method: req.method,
            headers: req.headers,
            body: req.body,
            timeoutMs: req.timeoutMs,
            followRedirects: false,
          },
        });

        let result: RustHttpFetchResponse;
        if (req.signal) {
          result = await new Promise<RustHttpFetchResponse>((resolve, reject) => {
            const onAbort = () => {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            };
            req.signal!.addEventListener('abort', onAbort, { once: true });
            racePromise.then(
              (val) => {
                req.signal?.removeEventListener('abort', onAbort);
                resolve(val);
              },
              (err) => {
                req.signal?.removeEventListener('abort', onAbort);
                reject(err);
              }
            );
          });
        } else {
          result = await racePromise;
        }

        return {
          status: result.status,
          headers: result.headers || {},
          setCookies: result.setCookies || [],
          data: result.body,
          finalUrl: result.finalUrl,
        };
      }

      // Non-Tauri browser/Vitest fallback using global fetch
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), req.timeoutMs);
      const onExternalAbort = () => controller.abort();
      req.signal?.addEventListener('abort', onExternalAbort, { once: true });

      try {
        const res = await fetch(url, {
          method: req.method,
          headers: req.headers,
          body: req.body,
          redirect: 'manual',
          signal: controller.signal,
        });
        const text = await res.text();
        const headers: Record<string, string> = {};
        res.headers.forEach((value, key) => {
          headers[key.toLowerCase()] = value;
        });
        return {
          status: res.status,
          headers,
          data: text,
          finalUrl: res.url || url,
        };
      } finally {
        clearTimeout(timeoutId);
        req.signal?.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

export class HttpClient {
  public readonly cookieJar: CookieJar;
  private maxRedirects: number;
  private defaultTimeout: number | undefined;
  private transport: HttpTransport;

  constructor(options: HttpClientOptions = {}) {
    this.cookieJar = options.cookieJar || new CookieJar();
    this.maxRedirects = options.maxRedirects ?? 5;
    this.defaultTimeout = options.timeout;
    this.transport = options.transport || createDefaultTransport();
  }

  public setTransport(transport: HttpTransport): void {
    this.transport = transport;
  }

  public async getPage(
    url: string,
    customHeaders?: Record<string, string>,
    signal?: AbortSignal
  ): Promise<string> {
    const response = await this.request<string>(url, {
      method: 'GET',
      headers: customHeaders,
      responseType: 'text',
      signal,
    });
    return response.data;
  }

  public async get<T = unknown>(
    url: string,
    config?: HttpRequestConfig
  ): Promise<HttpResponse<T>> {
    return this.request<T>(url, { ...config, method: 'GET' });
  }

  public async post<T = unknown>(
    url: string,
    data?: unknown,
    config?: HttpRequestConfig
  ): Promise<HttpResponse<T>> {
    return this.request<T>(url, { ...config, method: 'POST', data });
  }

  public async request<T = unknown>(
    initialUrl: string,
    config: HttpRequestConfig = {},
    redirectCount = 0
  ): Promise<HttpResponse<T>> {
    let currentUrl = initialUrl;
    if (!currentUrl.startsWith('http://') && !currentUrl.startsWith('https://')) {
      currentUrl = resolveUrl(currentUrl, scraperConfig.getBaseUrl());
    }

    const effectiveMaxRedirects = config.maxRedirects ?? this.maxRedirects;
    if (redirectCount > effectiveMaxRedirects) {
      throw new Error(`[HttpClient] Too many redirects (max: ${effectiveMaxRedirects})`);
    }

    const cookieString = this.cookieJar.getCookieString(currentUrl);
    const mergedHeaders: Record<string, string> = {
      'User-Agent': scraperConfig.getUserAgent(),
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'it-IT,it;q=0.9,en-US;q=0.8,en;q=0.7',
      DNT: '1',
      Connection: 'keep-alive',
      ...(config.headers || {}),
    };

    if (cookieString && !mergedHeaders.Cookie && !mergedHeaders.cookie) {
      mergedHeaders.Cookie = cookieString;
    }

    const timeoutMs = config.timeout ?? this.defaultTimeout ?? scraperConfig.getTimeout();
    const method = (config.method || 'GET').toUpperCase();
    const body = serializeRequestBody(config.data, mergedHeaders);
    const validateStatus =
      config.validateStatus || ((status: number) => status >= 200 && status < 400);

    let response: HttpResponse<string>;
    try {
      response = await this.transport.send(currentUrl, {
        method,
        headers: mergedHeaders,
        body,
        timeoutMs,
        signal: config.signal,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (isAbort) throw err;

      const isTimeoutOrNetwork =
        msg.includes('ETIMEDOUT') ||
        msg.includes('ECONNABORTED') ||
        msg.includes('ERR_NETWORK') ||
        msg.toLowerCase().includes('timeout');

      const triedMirror = isTimeoutOrNetwork
        ? await this.tryMirrorFallback(currentUrl, method, mergedHeaders, body, timeoutMs, config.signal, redirectCount)
        : null;

      if (!triedMirror) {
        throw err;
      }
      response = triedMirror.response;
      currentUrl = triedMirror.url;
    }

    // Mirror failover on HTTP 502/503/504
    if ((response.status === 502 || response.status === 503 || response.status === 504) && redirectCount === 0) {
      const triedMirror = await this.tryMirrorFallback(
        currentUrl,
        method,
        mergedHeaders,
        body,
        timeoutMs,
        config.signal,
        redirectCount
      );
      if (triedMirror) {
        response = triedMirror.response;
        currentUrl = triedMirror.url;
      }
    }

    this.extractAndSaveCookies(response, currentUrl);

    if (!validateStatus(response.status)) {
      throw new Error(`[HttpClient] HTTP ${response.status} for ${currentUrl}`);
    }

    // Handle HTTP 3xx Redirects (only if caller wants redirects followed)
    if (
      response.status >= 300 &&
      response.status < 400 &&
      effectiveMaxRedirects > 0
    ) {
      const location = response.headers['location'] || response.headers['Location'];
      if (location) {
        let nextUrl = resolveUrl(location, currentUrl);
        if (
          nextUrl.startsWith('http://www.animeworld.') ||
          nextUrl.startsWith('http://animeworld.')
        ) {
          nextUrl = nextUrl.replace(/^http:/i, 'https:');
        }
        const nextConfig: HttpRequestConfig = { ...config };
        if (response.status === 301 || response.status === 302 || response.status === 303) {
          nextConfig.method = 'GET';
          nextConfig.data = undefined;
        }
        return this.request<T>(nextUrl, nextConfig, redirectCount + 1);
      }
    }

    // Handle AnimeWorld JavaScript Challenge Bypass
    if (
      typeof response.data === 'string' &&
      response.data.length < 800 &&
      response.data.includes('document.cookie')
    ) {
      const bypassed = await this.handleJsChallenge<T>(
        response.data,
        currentUrl,
        config,
        redirectCount
      );
      if (bypassed) {
        return bypassed;
      }
    }

    let parsedData: unknown = response.data;
    if (config.responseType !== 'text' && typeof response.data === 'string') {
      const contentType = (response.headers['content-type'] || '').toLowerCase();
      const trimmed = response.data.trim();
      if (
        config.responseType === 'json' ||
        contentType.includes('application/json') ||
        trimmed.startsWith('{') ||
        trimmed.startsWith('[')
      ) {
        try {
          parsedData = JSON.parse(response.data);
        } catch {
          parsedData = response.data;
        }
      }
    }

    return {
      status: response.status,
      headers: response.headers,
      setCookies: response.setCookies,
      data: parsedData as T,
      finalUrl: response.finalUrl || currentUrl,
    };
  }

  private async tryMirrorFallback(
    currentUrl: string,
    method: string,
    mergedHeaders: Record<string, string>,
    body: string | undefined,
    timeoutMs: number,
    signal: AbortSignal | undefined,
    redirectCount: number
  ): Promise<{ response: HttpResponse<string>; url: string } | null> {
    if (redirectCount !== 0) return null;
    const animeworldMatch = currentUrl.match(/https?:\/\/(?:www\.)?animeworld\.([a-z]+)(\/.*)?$/i);
    if (!animeworldMatch) return null;

    const currentTld = animeworldMatch[1].toLowerCase();
    const alternativeTlds = scraperConfig.getAlternativeTlds(currentTld);

    for (const altTld of alternativeTlds) {
      const fallbackUrl = currentUrl.replace(
        new RegExp(`(animeworld\\.)${currentTld}`, 'i'),
        `$1${altTld}`
      );
      try {
        await new Promise((r) => setTimeout(r, 250));
        const fallbackResponse = await this.transport.send(fallbackUrl, {
          method,
          headers: mergedHeaders,
          body,
          timeoutMs,
          signal,
        });
        if (fallbackResponse.status >= 200 && fallbackResponse.status < 400) {
          scraperConfig.setTld(altTld);
          return { response: fallbackResponse, url: fallbackUrl };
        }
      } catch {
        // Try next mirror candidate
      }
    }
    return null;
  }

  private extractAndSaveCookies(response: HttpResponse, currentUrl: string): void {
    if (response.setCookies && response.setCookies.length > 0) {
      this.cookieJar.setCookie(response.setCookies, currentUrl);
    }
    const headerSetCookie = response.headers['set-cookie'];
    if (headerSetCookie) {
      this.cookieJar.setCookie(headerSetCookie, currentUrl);
    }
  }

  private async handleJsChallenge<T>(
    html: string,
    currentUrl: string,
    config: HttpRequestConfig,
    redirectCount: number
  ): Promise<HttpResponse<T> | null> {
    const cookieRegex = /document\.cookie\s*=\s*["']([^"']+)["'];?/i;
    const locationRegex =
      /(?:window\.)?location(?:\.href|\.replace)?\s*(?:=|\()\s*["']([^"'\)]+)["']/i;

    const cookieMatch = html.match(cookieRegex);
    const locationMatch = html.match(locationRegex);

    if (cookieMatch && cookieMatch[1]) {
      const rawCookie = cookieMatch[1].trim();
      this.cookieJar.setCookie(rawCookie, currentUrl);

      if (isTauriRuntime()) {
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          await invoke('http_set_cookie', {
            request: { url: currentUrl, rawCookie },
          });
        } catch {
          // Non-fatal; CookieJar retains it locally
        }
      }

      const targetPathOrUrl =
        locationMatch && locationMatch[1] ? locationMatch[1].trim() : currentUrl;
      const redirectUrl = resolveUrl(targetPathOrUrl, currentUrl);

      const nextConfig: HttpRequestConfig = {
        ...config,
        method: 'GET',
        data: undefined,
      };

      return this.request<T>(redirectUrl, nextConfig, redirectCount + 1);
    }

    return null;
  }
}

export const defaultHttpClient = new HttpClient();
