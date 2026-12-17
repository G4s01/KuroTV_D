import { isTauriRuntime } from '@/services/tauri/platform';
import type { MalHttpRequestConfig, MalHttpResponse, MalHttpTransport } from './types';

interface RustHttpFetchResponse {
  status: number;
  finalUrl: string;
  headers: Record<string, string>;
  setCookies: string[];
  body: string;
}

export class MalHttpTransportError extends Error {
  status?: number;
  response?: { status?: number; data?: unknown };
  code?: string;

  constructor(
    message: string,
    options?: {
      status?: number;
      data?: unknown;
      code?: string;
    }
  ) {
    super(message);
    this.name = 'MalHttpTransportError';
    this.status = options?.status;
    this.code = options?.code;
    if (options?.status !== undefined || options?.data !== undefined) {
      this.response = {
        status: options?.status,
        data: options?.data,
      };
    }
  }
}

function tryParseJson(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    return JSON.parse(trimmed);
  } catch {
    return { message: trimmed };
  }
}

/**
 * Default desktop transport for MyAnimeList OAuth & REST v2:
 * routes requests through Rust (`http_fetch_page` -> `reqwest`) in Tauri
 * to avoid WebView CORS blocks on `myanimelist.net/v1/oauth2/token` and `api.myanimelist.net/v2`.
 */
export function createDefaultMalHttpTransport(): MalHttpTransport {
  return {
    async request<T = unknown>(config: MalHttpRequestConfig): Promise<MalHttpResponse<T>> {
      const timeoutMs = config.timeoutMs ?? 15_000;
      const headers: Record<string, string> = {
        Accept: 'application/json',
        ...(config.headers || {}),
      };

      if (isTauriRuntime()) {
        const { invoke } = await import('@tauri-apps/api/core');
        const res = await invoke<RustHttpFetchResponse>('http_fetch_page', {
          request: {
            url: config.url,
            method: config.method,
            headers,
            body: config.data,
            timeoutMs,
            followRedirects: config.method === 'GET',
          },
        });

        const parsed = tryParseJson(res.body);
        if (res.status < 200 || res.status >= 300) {
          const obj = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
          const msg =
            (typeof obj.message === 'string' && obj.message) ||
            (typeof obj.error_description === 'string' && obj.error_description) ||
            (typeof obj.error === 'string' && obj.error) ||
            `HTTP ${res.status}`;
          throw new MalHttpTransportError(msg, {
            status: res.status,
            data: parsed,
            code: typeof obj.error === 'string' ? obj.error : undefined,
          });
        }

        return {
          status: res.status,
          data: parsed as T,
          headers: res.headers,
        };
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(config.url, {
          method: config.method,
          headers,
          body: config.data,
          signal: controller.signal,
        });
        const text = await res.text();
        const parsed = tryParseJson(text);

        if (!res.ok) {
          const obj = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
          const msg =
            (typeof obj.message === 'string' && obj.message) ||
            (typeof obj.error_description === 'string' && obj.error_description) ||
            (typeof obj.error === 'string' && obj.error) ||
            `HTTP ${res.status}`;
          throw new MalHttpTransportError(msg, {
            status: res.status,
            data: parsed,
            code: typeof obj.error === 'string' ? obj.error : undefined,
          });
        }

        const respHeaders: Record<string, string> = {};
        res.headers.forEach((value, key) => {
          respHeaders[key.toLowerCase()] = value;
        });

        return {
          status: res.status,
          data: parsed as T,
          headers: respHeaders,
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
