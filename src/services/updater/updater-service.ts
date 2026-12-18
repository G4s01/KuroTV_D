import { CURRENT_CHANGELOG } from '@/constants/changelog';
import {
  getRuntimePlatformInfo,
  isTauriRuntime,
  relaunchDesktopApp,
} from '@/services/tauri/platform';
import type {
  DesktopUpdateManifest,
  DesktopUpdatePlatformEntry,
  UpdateCheckResult,
  UpdateInstallResult,
  UpdateProgressCallback,
} from './types';

export const DEFAULT_OTA_WORKER_URL = 'https://kuro-tv.g4s01.workers.dev';
export const DEFAULT_DESKTOP_LATEST_URL = `${DEFAULT_OTA_WORKER_URL}/desktop/latest.json`;

export interface NativeUpdaterHandle {
  version: string;
  currentVersion: string;
  date?: string;
  body?: string;
  rawJson?: Record<string, unknown>;
  downloadAndInstall?: (
    onEvent?: (event: NativeDownloadEvent) => void,
    options?: { headers?: Record<string, string>; timeout?: number }
  ) => Promise<void>;
  close?: () => Promise<void>;
}

export type NativeDownloadEvent =
  | { event: 'Started'; data: { contentLength?: number } }
  | { event: 'Progress'; data: { chunkLength: number } }
  | { event: 'Finished' };

export interface UpdaterTransport {
  checkNative?: (options: {
    headers: Record<string, string>;
    timeout: number;
  }) => Promise<NativeUpdaterHandle | null>;
  fetchJson?: (url: string, headers: Record<string, string>) => Promise<unknown>;
  relaunch?: () => Promise<boolean>;
}

function comparePreRelease(pre1: string, pre2: string): number {
  const parts1 = pre1.split('.');
  const parts2 = pre2.split('.');
  const len = Math.max(parts1.length, parts2.length);

  for (let i = 0; i < len; i++) {
    const p1 = parts1[i];
    const p2 = parts2[i];
    if (p1 === undefined) return -1;
    if (p2 === undefined) return 1;

    const num1 = Number.parseInt(p1, 10);
    const num2 = Number.parseInt(p2, 10);
    const isNum1 = !Number.isNaN(num1) && String(num1) === p1;
    const isNum2 = !Number.isNaN(num2) && String(num2) === p2;

    if (isNum1 && isNum2) {
      if (num1 > num2) return 1;
      if (num1 < num2) return -1;
    } else if (isNum1 && !isNum2) {
      return -1;
    } else if (!isNum1 && isNum2) {
      return 1;
    } else {
      if (p1 > p2) return 1;
      if (p1 < p2) return -1;
    }
  }
  return 0;
}

/**
 * SemVer 2.0.0 comparator returning 1 if v1 > v2, -1 if v1 < v2, 0 if equal.
 */
export function compareSemver(v1: string, v2: string): number {
  const cleanV1 = v1.trim().replace(/^[vV]/, '');
  const cleanV2 = v2.trim().replace(/^[vV]/, '');

  const withoutMeta1 = cleanV1.split('+')[0] ?? '';
  const withoutMeta2 = cleanV2.split('+')[0] ?? '';

  const [main1, pre1] = withoutMeta1.split('-');
  const [main2, pre2] = withoutMeta2.split('-');

  const parts1 = (main1 || '').split('.').map((p) => Number.parseInt(p, 10) || 0);
  const parts2 = (main2 || '').split('.').map((p) => Number.parseInt(p, 10) || 0);

  const maxLength = Math.max(parts1.length, parts2.length, 3);
  for (let i = 0; i < maxLength; i++) {
    const p1 = parts1[i] ?? 0;
    const p2 = parts2[i] ?? 0;
    if (p1 > p2) return 1;
    if (p1 < p2) return -1;
  }

  if (!pre1 && pre2) return 1;
  if (pre1 && !pre2) return -1;
  if (pre1 && pre2) return comparePreRelease(pre1, pre2);
  return 0;
}

export function isDesktopUpdateAvailable(currentVersion: string, remoteVersion: string): boolean {
  if (!remoteVersion || !remoteVersion.trim()) return false;
  return compareSemver(remoteVersion, currentVersion) > 0;
}

export function formatBytes(bytes: number, decimals = 1): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const idx = Math.min(i, sizes.length - 1);
  return `${Number.parseFloat((bytes / Math.pow(k, idx)).toFixed(dm))} ${sizes[idx]}`;
}

/**
 * Resolves the desktop OTA manifest endpoint while strictly enforcing the `/desktop/` path prefix
 * so desktop clients never read Android TV (`/latest.apk`) or Mobile (`/mobile/`) manifests.
 */
export function getDesktopManifestUrl(manifestUrlOverride?: string): string {
  const envUrl =
    (typeof manifestUrlOverride === 'string' ? manifestUrlOverride.trim() : '') ||
    (typeof import.meta !== 'undefined' &&
    typeof import.meta.env?.VITE_UPDATE_MANIFEST_URL === 'string'
      ? import.meta.env.VITE_UPDATE_MANIFEST_URL.trim()
      : '');

  if (!envUrl) {
    return DEFAULT_DESKTOP_LATEST_URL;
  }

  try {
    const parsed = new URL(envUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return DEFAULT_DESKTOP_LATEST_URL;
    }

    // Enforce `/desktop/` scope strictly (block root `/` TV manifest or `/mobile/` manifest)
    if (!parsed.pathname.startsWith('/desktop/')) {
      parsed.pathname = '/desktop/latest.json';
    } else if (
      parsed.pathname === '/desktop/' ||
      parsed.pathname === '/desktop'
    ) {
      parsed.pathname = '/desktop/latest.json';
    }

    return parsed.toString();
  } catch {
    return DEFAULT_DESKTOP_LATEST_URL;
  }
}

export function getDesktopOtaToken(): string {
  if (typeof import.meta === 'undefined' || !import.meta.env) {
    return '';
  }
  const token =
    import.meta.env.VITE_OTA_TOKEN ||
    import.meta.env.VITE_KURO_TV_SECRET_TOKEN ||
    '';
  return typeof token === 'string' ? token.trim() : '';
}

export function buildOtaRequestHeaders(tokenOverride?: string): Record<string, string> {
  const token = (tokenOverride ?? getDesktopOtaToken()).trim();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Cache-Control': 'no-cache',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['X-OTA-Token'] = token;
  }
  return headers;
}

export function normalizeDesktopManifest(
  raw: unknown,
  platformKey?: string
): DesktopUpdateManifest | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.version === 'string' ? obj.version.trim() : '';
  if (!version) return null;

  const releaseNotesRaw =
    typeof obj.notes === 'string'
      ? obj.notes
      : typeof obj.releaseNotes === 'string'
        ? obj.releaseNotes
        : '';

  const pubDate =
    typeof obj.pub_date === 'string'
      ? obj.pub_date.trim()
      : typeof obj.publishedAt === 'string'
        ? obj.publishedAt.trim()
        : undefined;

  const platforms: Record<string, DesktopUpdatePlatformEntry> = {};
  if (obj.platforms && typeof obj.platforms === 'object' && !Array.isArray(obj.platforms)) {
    for (const [key, entry] of Object.entries(obj.platforms as Record<string, unknown>)) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const entryObj = entry as Record<string, unknown>;
        const url = typeof entryObj.url === 'string' ? entryObj.url.trim() : '';
        if (url.startsWith('https://') || url.startsWith('http://')) {
          platforms[key] = {
            url,
            signature:
              typeof entryObj.signature === 'string' ? entryObj.signature.trim() : undefined,
          };
        }
      }
    }
  }

  const activeEntry = platformKey ? platforms[platformKey] : undefined;
  return {
    version,
    releaseNotes: releaseNotesRaw.trim(),
    pubDate,
    mandatory: Boolean(obj.mandatory),
    platformKey,
    downloadUrl: activeEntry?.url,
    signature: activeEntry?.signature,
    platforms: Object.keys(platforms).length > 0 ? platforms : undefined,
  };
}

function formatUpdaterErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();

  if (!raw) {
    return 'IMPOSSIBILE VERIFICARE GLI AGGIORNAMENTI';
  }
  if (lower.includes('signature') || lower.includes('pubkey') || lower.includes('minisign')) {
    return 'FIRMA MINISIGN NON VALIDA O CHIAVE PUBBLICA NON CONFIGURATA';
  }
  if (lower.includes('401') || lower.includes('403') || lower.includes('unauthorized')) {
    return 'TOKEN OTA NON VALIDO O NON AUTORIZZATO';
  }
  if (lower.includes('404') || lower.includes('not found') || lower.includes('release')) {
    return 'NESSUN MANIFEST OTA DESKTOP DISPONIBILE SUL SERVER';
  }
  if (
    lower.includes('network') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('failed to fetch') ||
    lower.includes('connect')
  ) {
    return 'ERRORE DI RETE DURANTE LA VERIFICA AGGIORNAMENTI';
  }
  return raw;
}

class UpdaterServiceImpl {
  private transport: UpdaterTransport | null = null;
  private activeNativeHandle: NativeUpdaterHandle | null = null;

  setTransportForTesting(transport: UpdaterTransport | null): void {
    this.transport = transport;
    if (!transport) {
      this.activeNativeHandle = null;
    }
  }

  async resolveCurrentVersion(): Promise<{ version: string; platformKey: string }> {
    const info = await getRuntimePlatformInfo();
    const version = info.appVersion || CURRENT_CHANGELOG.version;
    const osKey = info.os === 'windows' ? 'windows' : 'linux';
    const archKey = info.arch === 'aarch64' ? 'aarch64' : 'x86_64';
    return {
      version,
      platformKey: `${osKey}-${archKey}`,
    };
  }

  async checkForUpdates(manifestUrlOverride?: string): Promise<UpdateCheckResult> {
    const { version: currentVersion, platformKey } = await this.resolveCurrentVersion();
    const headers = buildOtaRequestHeaders();
    const manifestUrl = getDesktopManifestUrl(manifestUrlOverride);

    if (this.activeNativeHandle?.close) {
      try {
        await this.activeNativeHandle.close();
      } catch {
        // Ignore close errors
      }
      this.activeNativeHandle = null;
    }

    // 1. Injected test transport or native Tauri updater plugin
    if (this.transport?.checkNative) {
      try {
        const nativeUpdate = await this.transport.checkNative({ headers, timeout: 10000 });
        if (!nativeUpdate) {
          return {
            isUpdateAvailable: false,
            currentVersion,
          };
        }
        this.activeNativeHandle = nativeUpdate;
        const normalizedFromRaw = normalizeDesktopManifest(
          {
            version: nativeUpdate.version,
            notes: nativeUpdate.body ?? '',
            pub_date: nativeUpdate.date,
            ...(nativeUpdate.rawJson ?? {}),
          },
          platformKey
        );
        const manifest: DesktopUpdateManifest = normalizedFromRaw ?? {
          version: nativeUpdate.version,
          releaseNotes: nativeUpdate.body?.trim() ?? '',
          pubDate: nativeUpdate.date,
          platformKey,
        };
        return {
          isUpdateAvailable: isDesktopUpdateAvailable(currentVersion, manifest.version),
          currentVersion,
          manifest,
          canAutoInstall: Boolean(nativeUpdate.downloadAndInstall),
        };
      } catch (err) {
        return {
          isUpdateAvailable: false,
          currentVersion,
          error: formatUpdaterErrorMessage(err),
        };
      }
    }

    if (isTauriRuntime() && !manifestUrlOverride) {
      try {
        const updaterMod = await import('@tauri-apps/plugin-updater');
        const nativeUpdate = await updaterMod.check({
          headers,
          timeout: 10000,
        });

        if (!nativeUpdate) {
          return {
            isUpdateAvailable: false,
            currentVersion,
          };
        }

        const handle: NativeUpdaterHandle = {
          version: nativeUpdate.version,
          currentVersion: nativeUpdate.currentVersion || currentVersion,
          date: nativeUpdate.date,
          body: nativeUpdate.body,
          rawJson: nativeUpdate.rawJson as Record<string, unknown>,
          downloadAndInstall: (onEvent, options) =>
            nativeUpdate.downloadAndInstall(
              onEvent
                ? (ev) => {
                    onEvent(ev as NativeDownloadEvent);
                  }
                : undefined,
              options
            ),
          close: () => nativeUpdate.close(),
        };
        this.activeNativeHandle = handle;

        const normalized = normalizeDesktopManifest(
          {
            version: nativeUpdate.version,
            notes: nativeUpdate.body ?? '',
            pub_date: nativeUpdate.date,
            ...(nativeUpdate.rawJson as Record<string, unknown>),
          },
          platformKey
        );
        const manifest: DesktopUpdateManifest = normalized ?? {
          version: nativeUpdate.version,
          releaseNotes: nativeUpdate.body?.trim() ?? '',
          pubDate: nativeUpdate.date,
          platformKey,
        };

        return {
          isUpdateAvailable: isDesktopUpdateAvailable(currentVersion, manifest.version),
          currentVersion,
          manifest,
          canAutoInstall: true,
        };
      } catch (err) {
        return {
          isUpdateAvailable: false,
          currentVersion,
          error: formatUpdaterErrorMessage(err),
        };
      }
    }

    // 2. Fallback HTTP manifest read (browser dev mode or explicit manifestUrlOverride)
    try {
      const sep = manifestUrl.includes('?') ? '&' : '?';
      const requestUrl = `${manifestUrl}${sep}_t=${Date.now()}`;
      let payload: unknown;

      if (this.transport?.fetchJson) {
        payload = await this.transport.fetchJson(requestUrl, headers);
      } else {
        const res = await fetch(requestUrl, { headers });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        payload = await res.json();
      }

      const manifest = normalizeDesktopManifest(payload, platformKey);
      if (!manifest) {
        return {
          isUpdateAvailable: false,
          currentVersion,
          error: 'MANIFEST OTA DESKTOP NON VALIDO O CORROTTO',
        };
      }

      return {
        isUpdateAvailable: isDesktopUpdateAvailable(currentVersion, manifest.version),
        currentVersion,
        manifest,
        canAutoInstall: false,
      };
    } catch (err) {
      return {
        isUpdateAvailable: false,
        currentVersion,
        error: formatUpdaterErrorMessage(err),
      };
    }
  }

  async downloadAndInstall(
    onProgress?: UpdateProgressCallback
  ): Promise<UpdateInstallResult> {
    if (!this.activeNativeHandle?.downloadAndInstall) {
      throw new Error(
        'INSTALLAZIONE AUTOMATICA DISPONIBILE SOLO IN BUILD DESKTOP PACCHETTIZZATA (APPIMAGE / INSTALLER WINDOWS).'
      );
    }

    const headers = buildOtaRequestHeaders();
    let totalBytes = 0;
    let downloadedBytes = 0;

    try {
      await this.activeNativeHandle.downloadAndInstall(
        (event) => {
          if (!onProgress) return;
          if (event.event === 'Started') {
            totalBytes = event.data.contentLength ?? 0;
            downloadedBytes = 0;
            onProgress({ totalBytes, downloadedBytes: 0, percentage: 0 });
          } else if (event.event === 'Progress') {
            downloadedBytes += event.data.chunkLength;
            const percentage =
              totalBytes > 0
                ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
                : 0;
            onProgress({ totalBytes, downloadedBytes, percentage });
          } else if (event.event === 'Finished') {
            onProgress({
              totalBytes: totalBytes || downloadedBytes,
              downloadedBytes: totalBytes || downloadedBytes,
              percentage: 100,
            });
          }
        },
        { headers, timeout: 60000 }
      );
    } catch (err) {
      throw new Error(formatUpdaterErrorMessage(err));
    }

    return {
      installed: true,
      needsRelaunch: true,
    };
  }

  async relaunchApp(): Promise<boolean> {
    if (this.transport?.relaunch) {
      return this.transport.relaunch();
    }
    return relaunchDesktopApp();
  }
}

export const UpdaterService = new UpdaterServiceImpl();
