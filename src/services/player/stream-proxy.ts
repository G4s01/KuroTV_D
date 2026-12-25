import { isTauriRuntime } from '@/services/tauri/platform';
import type { ExternalPlayerChoice } from '@/services/storage/app-storage';

export interface StreamProxyInfo {
  baseUrl: string;
  token: string;
}

export interface ExternalPlayerResult {
  launched: boolean;
  playerName: string;
}

export interface DetectedExternalPlayers {
  mpvPath: string | null;
  vlcPath: string | null;
}

export async function detectExternalPlayers(): Promise<DetectedExternalPlayers> {
  if (!isTauriRuntime()) {
    return { mpvPath: null, vlcPath: null };
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<DetectedExternalPlayers>('detect_external_players');
}

export type LocalEpisodeResolver = (
  animeId: string,
  episodeNumber: number,
  explicitLocalPath?: string
) => Promise<string | null> | string | null;

let localEpisodeResolver: LocalEpisodeResolver | null = null;

/**
 * Registers the Phase 6 offline file resolver without introducing a module cycle.
 */
export function registerLocalEpisodeResolver(resolver: LocalEpisodeResolver): void {
  localEpisodeResolver = resolver;
}

export async function resolvePlayableLocalPath(
  animeId: string,
  episodeNumber: number,
  explicitLocalPath?: string
): Promise<string | null> {
  if (localEpisodeResolver) {
    try {
      const resolved = await localEpisodeResolver(animeId, episodeNumber, explicitLocalPath);
      if (resolved) return resolved;
    } catch {
      // Fallback safely below
    }
  }
  return explicitLocalPath?.trim() ? explicitLocalPath.trim() : null;
}

let cachedProxyInfo: StreamProxyInfo | null = null;
let inflightProxyInfoPromise: Promise<StreamProxyInfo | null> | null = null;

function formatProxiedStreamUrlFromInfo(
  info: StreamProxyInfo,
  targetUrl: string,
  referer?: string
): string {
  const encodedUrl = encodeURIComponent(targetUrl);
  const encodedToken = encodeURIComponent(info.token);
  const cleanReferer = referer?.trim() || '';
  if (!cleanReferer) {
    return `${info.baseUrl}/stream?url=${encodedUrl}&token=${encodedToken}`;
  }
  return `${info.baseUrl}/stream?url=${encodedUrl}&referer=${encodeURIComponent(cleanReferer)}&token=${encodedToken}`;
}

export async function getStreamProxyInfo(): Promise<StreamProxyInfo | null> {
  if (!isTauriRuntime()) return null;
  if (cachedProxyInfo) return cachedProxyInfo;
  if (inflightProxyInfoPromise) return inflightProxyInfoPromise;

  inflightProxyInfoPromise = (async () => {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const info = await invoke<StreamProxyInfo>('get_stream_proxy_info');
      if (info?.baseUrl && info?.token) {
        cachedProxyInfo = info;
      }
      return info;
    } finally {
      inflightProxyInfoPromise = null;
    }
  })();

  return inflightProxyInfoPromise;
}

export async function buildProxiedStreamUrl(
  targetUrl: string,
  referer?: string
): Promise<string> {
  if (!targetUrl) return '';
  if (!isTauriRuntime()) {
    return targetUrl;
  }
  const trimmedUrl = targetUrl.trim();
  if (/^https?:\/\//i.test(trimmedUrl)) {
    try {
      const info = await getStreamProxyInfo();
      if (info?.baseUrl && info?.token) {
        return formatProxiedStreamUrlFromInfo(info, trimmedUrl, referer);
      }
    } catch {
      // Fall back to direct Rust IPC below
    }
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string>('build_proxied_stream_url', {
    url: targetUrl,
    referer: referer || null,
  });
}

export async function buildProxiedLocalUrl(filePath: string): Promise<string> {
  if (!filePath) return '';
  if (!isTauriRuntime()) {
    return filePath;
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string>('build_proxied_local_url', {
    filePath,
  });
}

export async function launchExternalPlayer(params: {
  targetUrl: string;
  referer?: string;
  title?: string;
  choice?: ExternalPlayerChoice;
}): Promise<ExternalPlayerResult> {
  if (!isTauriRuntime()) {
    throw new Error('Player esterno disponibile solo nell’app desktop Tauri.');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<ExternalPlayerResult>('open_external_player', {
    targetUrl: params.targetUrl,
    referer: params.referer || null,
    title: params.title || null,
    choice: params.choice || 'auto',
  });
}

export async function setDesktopFullscreen(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) {
    try {
      if (enabled && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        return true;
      }
      if (!enabled && document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
        return false;
      }
    } catch {
      return enabled;
    }
    return enabled;
  }
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<boolean>('set_desktop_fullscreen', { enabled });
  } catch {
    return enabled;
  }
}

export async function setDesktopPipWindow(
  enabled: boolean,
  restoreFullscreen = true
): Promise<boolean> {
  if (!isTauriRuntime()) {
    return enabled;
  }
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<boolean>('set_desktop_pip_window', {
      enabled,
      restoreFullscreen,
    });
  } catch {
    return enabled;
  }
}
