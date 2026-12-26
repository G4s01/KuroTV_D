import { registerLocalEpisodeResolver } from '@/services/player';
import { AnimeWorldScraper } from '@/services/scraper';
import { AppStorage } from '@/services/storage';
import {
  DEFAULT_CONFIRM_SINGLE_EPISODE_DOWNLOAD,
  normalizeConfirmSingleEpisodeDownload,
} from '@/services/sync/types';
import { isTauriRuntime } from '@/services/tauri/platform';
import type { AnimeDetail, Episode } from '@/types';
import type {
  DownloadItem,
  DownloadListListener,
  DownloadProgressListener,
  DownloadSettings,
  DownloadSettingsListener,
  DownloadSizeProbeStatus,
  DownloadStatus,
  DownloadedAnimeGroup,
  StorageUsageInfo,
} from './types';

const STORAGE_KEY_CATALOG = 'kuro_downloads_catalog';
const STORAGE_KEY_SETTINGS = 'kuro_download_settings';
const MIN_VALID_FILE_BYTES = 16_384;
const DEFAULT_MAX_AUTO_PROBE_ITEMS = 10;
const DEFAULT_PROBE_DELAY_MS = 800;
const DETAIL_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CONSECUTIVE_PROBE_FAILURES = 2;

export const DEFAULT_DOWNLOAD_SETTINGS: DownloadSettings = {
  customDirectoryUri: null,
  wifiOnly: false,
  confirmSingleEpisodeDownload: DEFAULT_CONFIRM_SINGLE_EPISODE_DOWNLOAD,
};

export interface NativeTransferResult {
  id: string;
  status: 'completed' | 'paused' | 'cancelled';
  filePath: string;
  downloadedBytes: number;
  totalBytes: number;
}

export interface DownloadTransport {
  startTransfer: (
    request: {
      id: string;
      animeId: string;
      episodeNumber: number;
      url: string;
      headers: Record<string, string>;
      customDir: string | null;
    },
    onProgress: (
      downloadedBytes: number,
      totalBytes: number,
      progress: number,
      speedBytesPerSec?: number
    ) => void
  ) => Promise<NativeTransferResult>;
  interruptTransfer: (id: string, deletePartial: boolean) => Promise<boolean>;
  probeFileSize?: (
    url: string,
    headers: Record<string, string>
  ) => Promise<number | null>;
  checkLocalFile: (
    filePath: string,
    customDir: string | null
  ) => Promise<{ exists: boolean; sizeBytes: number }>;
  deleteEpisodeFile: (
    animeId: string,
    episodeNumber: number,
    customDir: string | null
  ) => Promise<void>;
  deleteAnimeDir: (animeId: string, customDir: string | null) => Promise<void>;
  clearAllFiles: (customDir: string | null) => Promise<void>;
  registerCustomDir: (path: string) => Promise<string>;
  getDefaultDir: () => Promise<string>;
  getStorageStats: (customDir: string | null) => Promise<{
    appDownloadsBytes: number;
    freeDiskBytes?: number;
    activeDirectory: string;
    defaultDirectory: string;
  }>;
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0 || Number.isNaN(bytes)) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024))
  );
  const val = bytes / 1024 ** idx;
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function sanitizeFileName(name: string): string {
  const trimmed = (name || '').trim();
  if (!trimmed || /^\.+$/.test(trimmed)) {
    return 'unknown';
  }
  let sanitized = trimmed.replace(/[^a-zA-Z0-9_\-.]/g, '_');
  sanitized = sanitized.replace(/\.{2,}/g, '_');
  sanitized = sanitized.replace(/^\.+/, '');
  sanitized = sanitized.slice(0, 80);
  if (!sanitized || /^\.+$/.test(sanitized)) {
    return 'unknown';
  }
  return sanitized;
}

function createTauriDownloadTransport(): DownloadTransport {
  return {
    async startTransfer(request, onProgress) {
      const { invoke } = await import('@tauri-apps/api/core');
      const { listen } = await import('@tauri-apps/api/event');

      let unlisten: (() => void) | undefined;
      try {
        unlisten = await listen<{
          id: string;
          downloadedBytes: number;
          totalBytes: number;
          progress: number;
          speedBytesPerSec?: number;
        }>('kuro://download-progress', (evt) => {
          if (evt.payload?.id === request.id) {
            onProgress(
              evt.payload.downloadedBytes,
              evt.payload.totalBytes,
              evt.payload.progress,
              evt.payload.speedBytesPerSec
            );
          }
        });

        return await invoke<NativeTransferResult>('download_start_transfer', {
          request,
        });
      } finally {
        unlisten?.();
      }
    },

    async interruptTransfer(id, deletePartial) {
      const { invoke } = await import('@tauri-apps/api/core');
      return invoke<boolean>('download_interrupt_transfer', {
        id,
        deletePartial,
      });
    },

    async probeFileSize(url, headers) {
      const { invoke } = await import('@tauri-apps/api/core');
      return invoke<number | null>('download_probe_file_size', {
        url,
        headers,
      });
    },

    async checkLocalFile(filePath, customDir) {
      const { invoke } = await import('@tauri-apps/api/core');
      return invoke<{ exists: boolean; sizeBytes: number }>(
        'download_check_local_file',
        { filePath, customDir }
      );
    },

    async deleteEpisodeFile(animeId, episodeNumber, customDir) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('download_delete_episode_file', {
        animeId,
        episodeNumber,
        customDir,
      });
    },

    async deleteAnimeDir(animeId, customDir) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('download_delete_anime_dir', { animeId, customDir });
    },

    async clearAllFiles(customDir) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('download_clear_all_files', { customDir });
    },

    async registerCustomDir(path) {
      const { invoke } = await import('@tauri-apps/api/core');
      return invoke<string>('download_register_custom_dir', { path });
    },

    async getDefaultDir() {
      const { invoke } = await import('@tauri-apps/api/core');
      return invoke<string>('download_get_default_dir');
    },

    async getStorageStats(customDir) {
      const { invoke } = await import('@tauri-apps/api/core');
      return invoke<{
        appDownloadsBytes: number;
        freeDiskBytes?: number;
        activeDirectory: string;
        defaultDirectory: string;
      }>('download_get_storage_stats', { customDir });
    },
  };
}

class DownloadManager {
  private items: Map<string, DownloadItem> = new Map();
  private settings: DownloadSettings = { ...DEFAULT_DOWNLOAD_SETTINGS };
  private transport: DownloadTransport | null = null;
  private defaultBaseDir: string | null = null;

  private activeDownloadId: string | null = null;
  private activeExecutionToken: symbol | null = null;
  private activeTransferPromise: Promise<void> | null = null;
  private isProcessingQueue = false;
  private isShuttingDown = false;
  private cancelledItems: WeakSet<DownloadItem> = new WeakSet();
  private pausedItems: WeakSet<DownloadItem> = new WeakSet();

  private sizeProbeStates: Map<string, DownloadSizeProbeStatus> = new Map();
  private speedById: Map<string, number> = new Map();
  private detailCache: Map<string, { detail: AnimeDetail; cachedAt: number }> =
    new Map();
  private isProbingSizes = false;
  private consecutiveProbeFailures = 0;
  private sizeProbeCircuitOpen = false;

  private progressListeners: Set<DownloadProgressListener> = new Set();
  private listListeners: Set<DownloadListListener> = new Set();
  private settingsListeners: Set<DownloadSettingsListener> = new Set();

  constructor() {
    this.loadSettings();
    this.loadCatalog();

    if (isTauriRuntime()) {
      this.transport = createTauriDownloadTransport();
      void this.syncNativeDirectories();
    }
  }

  private async syncNativeDirectories(): Promise<void> {
    if (!this.transport) return;
    try {
      this.defaultBaseDir = await this.transport.getDefaultDir();
      if (this.settings.customDirectoryUri) {
        await this.transport.registerCustomDir(this.settings.customDirectoryUri);
      }
    } catch {
      // Ignore initialization errors when running outside full Tauri setup
    }
  }

  /**
   * Test/diagnostic helper to inject a mock transport or reinitialize storage state.
   */
  public setTransportForTesting(transport: DownloadTransport | null): void {
    this.transport = transport;
  }

  public reloadFromStorage(): void {
    this.activeDownloadId = null;
    this.activeExecutionToken = null;
    this.activeTransferPromise = null;
    this.isProcessingQueue = false;
    this.isShuttingDown = false;
    this.sizeProbeStates.clear();
    this.speedById.clear();
    this.detailCache.clear();
    this.isProbingSizes = false;
    this.consecutiveProbeFailures = 0;
    this.sizeProbeCircuitOpen = false;
    this.loadSettings();
    this.loadCatalog();
    this.notifySettingsListeners();
    this.notifyListListeners();
  }

  /**
   * Re-hydrates settings and catalog AFTER initStorageBridge() finishes loading
   * kurotv-storage.json from disk, because this singleton is constructed during
   * ES module evaluation before bootstrap() completes.
   */
  public async hydrateFromStorage(): Promise<void> {
    if (this.activeDownloadId || this.isProcessingQueue) {
      return;
    }
    this.isShuttingDown = false;
    this.loadSettings();
    this.loadCatalog();
    this.notifySettingsListeners();
    this.notifyListListeners();
    if (this.transport) {
      await this.syncNativeDirectories();
    }
  }

  /**
   * Synchronously persists the current download catalog snapshot during page unload
   * without cancelling an ongoing transfer if the unload is aborted.
   */
  public persistCatalogForClose(): void {
    this.saveCatalog();
  }

  /**
   * Gracefully pauses any in-flight download on app close while preserving all
   * queued/paused/completed entries and keeping the .part file intact for resume.
   */
  public async pauseForAppClose(): Promise<void> {
    this.isShuttingDown = true;

    const activeId = this.activeDownloadId;
    const activePromise = this.activeTransferPromise;
    let modified = false;

    for (const item of this.items.values()) {
      if (item.status === 'downloading') {
        this.pausedItems.add(item);
        item.status = 'paused';
        item.error = undefined;
        this.speedById.delete(item.id);
        modified = true;
      }
    }

    if (activeId) {
      this.activeDownloadId = null;
      this.activeExecutionToken = null;
    }

    if (modified || this.items.size > 0) {
      this.saveCatalog();
    }

    if (activeId && this.transport) {
      try {
        await this.transport.interruptTransfer(activeId, false);
      } catch {
        // Ignore interruption errors during shutdown
      }
      if (activePromise) {
        await Promise.race([
          activePromise.catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, 250)),
        ]);
      }
    }
  }

  private loadSettings(): void {
    const saved = AppStorage.getObject<DownloadSettings>(STORAGE_KEY_SETTINGS);
    this.settings = saved
      ? {
          ...DEFAULT_DOWNLOAD_SETTINGS,
          ...saved,
          confirmSingleEpisodeDownload: normalizeConfirmSingleEpisodeDownload(
            saved.confirmSingleEpisodeDownload
          ),
        }
      : { ...DEFAULT_DOWNLOAD_SETTINGS };
  }

  private saveSettings(): void {
    AppStorage.setObject(STORAGE_KEY_SETTINGS, this.settings);
    this.notifySettingsListeners();
  }

  private loadCatalog(): void {
    const saved = AppStorage.getObject<DownloadItem[]>(STORAGE_KEY_CATALOG);
    this.items.clear();
    if (Array.isArray(saved)) {
      for (const item of saved) {
        if (!item?.id) continue;
        if (item.status === 'downloading') {
          item.status = 'paused';
        }
        this.items.set(item.id, item);
      }
    }
  }

  private withProbeStatus(item: DownloadItem): DownloadItem {
    const sizeProbeStatus: DownloadSizeProbeStatus =
      item.totalBytes > 0
        ? 'known'
        : this.sizeProbeStates.get(item.id) ?? 'idle';
    const speedBytesPerSec =
      item.status === 'downloading' ? this.speedById.get(item.id) ?? 0 : 0;
    return { ...item, sizeProbeStatus, speedBytesPerSec };
  }

  private saveCatalog(): void {
    const list = Array.from(this.items.values()).map(
      ({ sizeProbeStatus: _omitProbe, speedBytesPerSec: _omitSpeed, ...rest }) =>
        rest
    );
    AppStorage.setObject(STORAGE_KEY_CATALOG, list);
    this.notifyListListeners();
  }

  public addProgressListener(listener: DownloadProgressListener): () => void {
    this.progressListeners.add(listener);
    return () => this.progressListeners.delete(listener);
  }

  public addListListener(listener: DownloadListListener): () => void {
    this.listListeners.add(listener);
    listener(this.getAllDownloads());
    return () => this.listListeners.delete(listener);
  }

  public addSettingsListener(listener: DownloadSettingsListener): () => void {
    this.settingsListeners.add(listener);
    listener(this.getSettings());
    return () => this.settingsListeners.delete(listener);
  }

  private notifyProgressListeners(item: DownloadItem): void {
    const copy = this.withProbeStatus(item);
    for (const listener of this.progressListeners) {
      try {
        listener(copy);
      } catch {
        // Ignore failing listeners
      }
    }
  }

  private notifyListListeners(): void {
    const list = this.getAllDownloads();
    for (const listener of this.listListeners) {
      try {
        listener(list);
      } catch {
        // Ignore failing listeners
      }
    }
  }

  private notifySettingsListeners(): void {
    const snapshot = this.getSettings();
    for (const listener of this.settingsListeners) {
      try {
        listener(snapshot);
      } catch {
        // Ignore failing listeners
      }
    }
  }

  public getSettings(): DownloadSettings {
    return { ...this.settings };
  }

  public setWifiOnly(wifiOnly: boolean): void {
    this.settings.wifiOnly = wifiOnly;
    this.saveSettings();
  }

  public setConfirmSingleEpisodeDownload(enabled: boolean): void {
    const normalized = normalizeConfirmSingleEpisodeDownload(enabled);
    this.settings.confirmSingleEpisodeDownload = normalized;
    this.saveSettings();
    AppStorage.recordSyncMutation('sharedSettings', {
      confirmSingleEpisodeDownload: normalized,
    });
  }

  /**
   * Applies remotely synced download preferences without touching device-local
   * settings (`customDirectoryUri`, `wifiOnly`) and without recording pending sync mutations.
   */
  public applyRemoteSettings(partial: {
    confirmSingleEpisodeDownload?: unknown;
  }): void {
    if (!partial || typeof partial !== 'object') return;
    if ('confirmSingleEpisodeDownload' in partial && partial.confirmSingleEpisodeDownload !== undefined) {
      this.settings.confirmSingleEpisodeDownload = normalizeConfirmSingleEpisodeDownload(
        partial.confirmSingleEpisodeDownload
      );
      this.saveSettings();
    }
  }

  public async setCustomDirectoryPath(path: string | null): Promise<string | null> {
    if (!path || !path.trim()) {
      this.settings.customDirectoryUri = null;
      this.saveSettings();
      return null;
    }

    const trimmed = path.trim();
    if (this.transport) {
      const canonical = await this.transport.registerCustomDir(trimmed);
      this.settings.customDirectoryUri = canonical;
      this.saveSettings();
      return canonical;
    }

    this.settings.customDirectoryUri = trimmed;
    this.saveSettings();
    return trimmed;
  }

  public async chooseCustomDirectory(): Promise<string | null> {
    if (!isTauriRuntime()) {
      return null;
    }

    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
      directory: true,
      multiple: false,
      title: 'SELEZIONA CARTELLA DOWNLOAD',
    });

    if (typeof selected === 'string' && selected.trim().length > 0) {
      return this.setCustomDirectoryPath(selected);
    }
    return null;
  }

  public getBaseDownloadDirectory(): string {
    return (
      this.settings.customDirectoryUri ||
      this.defaultBaseDir ||
      'app_data_dir/downloads'
    );
  }

  public getAnimeDirectory(animeId: string): string {
    const base = this.getBaseDownloadDirectory().replace(/[\\/]+$/, '');
    const sep = base.includes('\\') && !base.includes('/') ? '\\' : '/';
    return `${base}${sep}${sanitizeFileName(animeId)}`;
  }

  public getDownloadFileUri(animeId: string, episodeNumber: number): string {
    const dir = this.getAnimeDirectory(animeId);
    const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
    return `${dir}${sep}ep_${episodeNumber}.mp4`;
  }

  public getAllDownloads(): DownloadItem[] {
    return Array.from(this.items.values())
      .map((item) => this.withProbeStatus(item))
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  public getDownloadItem(id: string): DownloadItem | undefined {
    const item = this.items.get(id);
    return item ? this.withProbeStatus(item) : undefined;
  }

  public isEpisodeDownloaded(animeId: string, episodeNumber: number): boolean {
    const item = this.items.get(`${animeId}-ep-${episodeNumber}`);
    return item?.status === 'completed';
  }

  public getEpisodeDownloadStatus(
    animeId: string,
    episodeNumber: number
  ): DownloadStatus | 'none' {
    const item = this.items.get(`${animeId}-ep-${episodeNumber}`);
    return item ? item.status : 'none';
  }

  public getDownloadedEpisodeUri(
    animeId: string,
    episodeNumber: number
  ): string | null {
    const item = this.items.get(`${animeId}-ep-${episodeNumber}`);
    if (item && item.status === 'completed' && item.fileUri) {
      return item.fileUri;
    }
    return null;
  }

  public async resolvePlayableLocalUri(
    animeId: string,
    episodeNumber: number,
    fallbackUri?: string
  ): Promise<string | null> {
    const item = animeId ? this.items.get(`${animeId}-ep-${episodeNumber}`) : undefined;

    if (item && item.status !== 'completed') {
      return null;
    }

    const candidates: string[] = [];
    const pushUnique = (uri?: string | null) => {
      if (uri && uri.trim() && !candidates.includes(uri.trim())) {
        candidates.push(uri.trim());
      }
    };

    if (item?.status === 'completed') {
      pushUnique(item.fileUri);
      if (animeId && episodeNumber > 0) {
        pushUnique(this.getDownloadFileUri(animeId, episodeNumber));
      }
    }
    pushUnique(fallbackUri);

    if (!this.transport) {
      return candidates[0] ?? null;
    }

    for (const candidate of candidates) {
      try {
        const status = await this.transport.checkLocalFile(
          candidate,
          this.settings.customDirectoryUri
        );
        if (status.exists && status.sizeBytes >= MIN_VALID_FILE_BYTES) {
          if (item && item.status === 'completed' && item.fileUri !== candidate) {
            item.fileUri = candidate;
            this.saveCatalog();
          }
          return candidate;
        }
      } catch {
        // Try next candidate
      }
    }

    return null;
  }

  public getDownloadedAnimeList(): DownloadedAnimeGroup[] {
    const groupsMap = new Map<string, DownloadedAnimeGroup>();

    for (const item of this.items.values()) {
      if (item.status !== 'completed') continue;

      let group = groupsMap.get(item.animeId);
      if (!group) {
        group = {
          animeId: item.animeId,
          animeTitle: item.animeTitle,
          animeThumbnail: item.animeThumbnail,
          episodesCount: 0,
          totalBytes: 0,
          episodes: [],
          lastDownloadedAt: 0,
        };
        groupsMap.set(item.animeId, group);
      }

      group.episodesCount += 1;
      group.totalBytes += item.totalBytes || item.downloadedBytes || 0;
      group.episodes.push({ ...item });
      if (item.completedAt && item.completedAt > group.lastDownloadedAt) {
        group.lastDownloadedAt = item.completedAt;
      }
    }

    for (const group of groupsMap.values()) {
      group.episodes.sort((a, b) => a.episodeNumber - b.episodeNumber);
    }

    return Array.from(groupsMap.values()).sort(
      (a, b) => b.lastDownloadedAt - a.lastDownloadedAt
    );
  }

  public getActiveDownloadsCount(): number {
    let count = 0;
    for (const item of this.items.values()) {
      if (item.status === 'downloading' || item.status === 'queued') {
        count++;
      }
    }
    return count;
  }

  public async getStorageUsage(): Promise<StorageUsageInfo> {
    if (this.transport) {
      try {
        const stats = await this.transport.getStorageStats(
          this.settings.customDirectoryUri
        );
        return {
          appDownloadsBytes: stats.appDownloadsBytes,
          appDownloadsFormatted: formatBytes(stats.appDownloadsBytes),
          freeDiskBytes: stats.freeDiskBytes,
          freeDiskFormatted:
            stats.freeDiskBytes !== undefined
              ? formatBytes(stats.freeDiskBytes)
              : undefined,
          activeDirectory: stats.activeDirectory,
          defaultDirectory: stats.defaultDirectory,
        };
      } catch {
        // Fallback below
      }
    }

    let appDownloadsBytes = 0;
    for (const item of this.items.values()) {
      if (item.status === 'completed') {
        appDownloadsBytes += item.totalBytes || item.downloadedBytes || 0;
      }
    }

    return {
      appDownloadsBytes,
      appDownloadsFormatted: formatBytes(appDownloadsBytes),
      activeDirectory: this.getBaseDownloadDirectory(),
      defaultDirectory: this.defaultBaseDir || 'app_data_dir/downloads',
    };
  }

  public async startDownload(
    anime: { id: string; title: string; thumbnail?: string },
    episode: Episode,
    preferredServerId = '9'
  ): Promise<DownloadItem> {
    const id = `${anime.id}-ep-${episode.number}`;
    const existing = this.items.get(id);

    if (existing && existing.status === 'completed') {
      return { ...existing };
    }

    const normalizedServerId = preferredServerId?.trim() || '9';
    const item: DownloadItem = {
      id,
      animeId: anime.id,
      animeTitle: anime.title,
      animeThumbnail: anime.thumbnail || '',
      episodeNumber: episode.number,
      episodeTitle: episode.title || `Episodio ${episode.number}`,
      fileUri: this.getDownloadFileUri(anime.id, episode.number),
      remoteUrl: episode.videoUrl || '',
      format: 'mp4',
      preferredServerId: normalizedServerId,
      totalBytes: 0,
      downloadedBytes: 0,
      progress: 0,
      status: 'queued',
      createdAt: Date.now(),
    };

    this.items.set(id, item);
    this.saveCatalog();

    void this.processQueue();
    return { ...item };
  }

  public async startBatchDownload(
    anime: { id: string; title: string; thumbnail?: string },
    episodes: Episode[],
    preferredServerId = '9'
  ): Promise<number> {
    let queuedCount = 0;
    const normalizedServerId = preferredServerId?.trim() || '9';

    const baseTime = Date.now();
    for (const ep of episodes) {
      const id = `${anime.id}-ep-${ep.number}`;
      const existing = this.items.get(id);
      if (
        existing &&
        (existing.status === 'completed' ||
          existing.status === 'downloading' ||
          existing.status === 'queued')
      ) {
        continue;
      }

      const item: DownloadItem = {
        id,
        animeId: anime.id,
        animeTitle: anime.title,
        animeThumbnail: anime.thumbnail || '',
        episodeNumber: ep.number,
        episodeTitle: ep.title || `Episodio ${ep.number}`,
        fileUri: this.getDownloadFileUri(anime.id, ep.number),
        remoteUrl: ep.videoUrl || '',
        format: 'mp4',
        preferredServerId: normalizedServerId,
        totalBytes: 0,
        downloadedBytes: 0,
        progress: 0,
        status: 'queued',
        createdAt: baseTime + queuedCount,
      };

      this.items.set(id, item);
      queuedCount++;
    }

    if (queuedCount > 0) {
      this.saveCatalog();
      void this.processQueue();
    }

    return queuedCount;
  }

  public async pauseDownload(id: string): Promise<void> {
    const item = this.items.get(id);
    if (!item || item.status === 'completed') return;

    this.pausedItems.add(item);
    item.status = 'paused';
    item.error = undefined;
    this.speedById.delete(id);

    const wasActive = this.activeDownloadId === id;
    if (wasActive) {
      this.activeDownloadId = null;
      this.activeExecutionToken = null;
    }

    this.saveCatalog();
    this.notifyProgressListeners(item);

    if (wasActive && this.transport) {
      try {
        await this.transport.interruptTransfer(id, false);
      } catch {
        // Ignore expected interruption noise
      }
    }

    void this.processQueue();
  }

  public async resumeDownload(id: string): Promise<void> {
    const item = this.items.get(id);
    if (!item || item.status === 'completed') return;

    this.pausedItems.delete(item);
    this.cancelledItems.delete(item);
    item.status = 'queued';
    item.error = undefined;
    this.saveCatalog();
    this.notifyProgressListeners(item);

    void this.processQueue();
  }

  public async cancelDownload(id: string): Promise<void> {
    const item = this.items.get(id);
    if (!item) return;

    this.cancelledItems.add(item);
    const wasActive = this.activeDownloadId === id;
    if (wasActive) {
      this.activeDownloadId = null;
      this.activeExecutionToken = null;
    }

    this.items.delete(id);
    this.sizeProbeStates.delete(id);
    this.speedById.delete(id);
    this.saveCatalog();

    if (this.transport) {
      if (wasActive) {
        try {
          await this.transport.interruptTransfer(id, true);
        } catch {
          // ignore
        }
      }
      try {
        await this.transport.deleteEpisodeFile(
          item.animeId,
          item.episodeNumber,
          this.settings.customDirectoryUri
        );
      } catch {
        // ignore
      }
    }

    void this.processQueue();
  }

  public async cancelAnimeDownloads(animeId: string): Promise<number> {
    const toCancel = Array.from(this.items.values()).filter(
      (item) => item.animeId === animeId && item.status !== 'completed'
    );
    if (toCancel.length === 0) return 0;

    let interruptedId: string | null = null;
    for (const item of toCancel) {
      this.cancelledItems.add(item);
      this.pausedItems.delete(item);
      if (this.activeDownloadId === item.id) {
        interruptedId = item.id;
        this.activeDownloadId = null;
        this.activeExecutionToken = null;
      }
      this.items.delete(item.id);
      this.sizeProbeStates.delete(item.id);
      this.speedById.delete(item.id);
    }

    this.saveCatalog();

    if (this.transport) {
      if (interruptedId) {
        try {
          await this.transport.interruptTransfer(interruptedId, true);
        } catch {
          // ignore
        }
      }
      for (const item of toCancel) {
        try {
          await this.transport.deleteEpisodeFile(
            item.animeId,
            item.episodeNumber,
            this.settings.customDirectoryUri
          );
        } catch {
          // ignore
        }
      }
    }

    void this.processQueue();
    return toCancel.length;
  }

  public async deleteDownload(id: string): Promise<void> {
    await this.cancelDownload(id);
  }

  public async deleteAnimeDownloads(animeId: string): Promise<void> {
    const toDelete = Array.from(this.items.values()).filter(
      (item) => item.animeId === animeId
    );
    let interruptedId: string | null = null;

    for (const item of toDelete) {
      this.cancelledItems.add(item);
      if (this.activeDownloadId === item.id) {
        interruptedId = item.id;
        this.activeDownloadId = null;
        this.activeExecutionToken = null;
      }
      this.items.delete(item.id);
    }

    this.saveCatalog();

    if (this.transport) {
      if (interruptedId) {
        try {
          await this.transport.interruptTransfer(interruptedId, true);
        } catch {
          // ignore
        }
      }
      try {
        await this.transport.deleteAnimeDir(
          animeId,
          this.settings.customDirectoryUri
        );
      } catch {
        // ignore
      }
    }

    void this.processQueue();
  }

  public async clearAllDownloads(): Promise<void> {
    const interruptedId = this.activeDownloadId;
    for (const item of this.items.values()) {
      this.cancelledItems.add(item);
    }
    this.activeDownloadId = null;
    this.activeExecutionToken = null;
    this.items.clear();
    this.sizeProbeStates.clear();
    this.speedById.clear();
    this.detailCache.clear();
    this.consecutiveProbeFailures = 0;
    this.sizeProbeCircuitOpen = false;
    this.saveCatalog();

    if (this.transport) {
      if (interruptedId) {
        try {
          await this.transport.interruptTransfer(interruptedId, true);
        } catch {
          // ignore
        }
      }
      try {
        await this.transport.clearAllFiles(this.settings.customDirectoryUri);
      } catch {
        // ignore
      }
    }
  }

  private hasQueuedDownloads(): boolean {
    for (const item of this.items.values()) {
      if (item.status === 'queued') return true;
    }
    return false;
  }

  public async processQueue(): Promise<void> {
    if (this.isShuttingDown || this.isProcessingQueue || this.activeDownloadId) {
      return;
    }
    this.isProcessingQueue = true;

    try {
      const queuedItem = Array.from(this.items.values())
        .filter((item) => item.status === 'queued')
        .sort((a, b) => a.createdAt - b.createdAt)[0];

      if (!queuedItem) {
        return;
      }

      const task = this.executeDownload(queuedItem);
      this.activeTransferPromise = task;
      await task;
    } finally {
      this.activeTransferPromise = null;
      this.isProcessingQueue = false;
    }
  }

  private async getCachedAnimeDetail(animeId: string): Promise<AnimeDetail> {
    const cached = this.detailCache.get(animeId);
    if (cached && Date.now() - cached.cachedAt < DETAIL_CACHE_TTL_MS) {
      return cached.detail;
    }
    const detail = await AnimeWorldScraper.getAnimeDetail(animeId);
    this.detailCache.set(animeId, { detail, cachedAt: Date.now() });
    return detail;
  }

  private waitWithAbort(ms: number, signal?: AbortSignal): Promise<boolean> {
    if (ms <= 0) return Promise.resolve(!signal?.aborted);
    if (signal?.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve(true);
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        resolve(false);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  /**
   * Sequentially probes remote file sizes for queued/paused episodes with unknown size.
   * Safe against rate limits (concurrency 1 + delay + cached anime detail + circuit breaker)
   * and NEVER persists transient CDN URLs back onto DownloadItem.remoteUrl.
   */
  public async probeQueuedSizes(options?: {
    maxItems?: number;
    delayMs?: number;
    signal?: AbortSignal;
  }): Promise<void> {
    if (
      !this.transport?.probeFileSize ||
      this.isProbingSizes ||
      this.sizeProbeCircuitOpen ||
      options?.signal?.aborted
    ) {
      return;
    }

    const maxItems = Math.max(
      1,
      options?.maxItems ?? DEFAULT_MAX_AUTO_PROBE_ITEMS
    );
    const delayMs = options?.delayMs ?? DEFAULT_PROBE_DELAY_MS;
    const probeFn = this.transport.probeFileSize.bind(this.transport);

    this.isProbingSizes = true;
    try {
      const candidates = Array.from(this.items.values())
        .filter((item) => {
          if (item.status !== 'queued' && item.status !== 'paused') return false;
          if (item.totalBytes > 0) return false;
          const state = this.sizeProbeStates.get(item.id) ?? 'idle';
          return state === 'idle';
        })
        .sort((a, b) => a.createdAt - b.createdAt)
        .slice(0, maxItems);

      for (let i = 0; i < candidates.length; i++) {
        if (options?.signal?.aborted || this.sizeProbeCircuitOpen) break;

        const item = candidates[i];
        const isStillEligible = () =>
          !this.cancelledItems.has(item) &&
          this.items.get(item.id) === item &&
          (item.status === 'queued' || item.status === 'paused') &&
          item.totalBytes <= 0;

        if (!isStillEligible()) continue;

        this.sizeProbeStates.set(item.id, 'probing');
        this.notifyProgressListeners(item);

        try {
          const detail = await this.getCachedAnimeDetail(item.animeId);
          if (options?.signal?.aborted || !isStillEligible()) {
            if (!isStillEligible() && item.totalBytes <= 0) {
              this.sizeProbeStates.delete(item.id);
            } else if (options?.signal?.aborted && isStillEligible()) {
              this.sizeProbeStates.set(item.id, 'idle');
              this.notifyProgressListeners(item);
            }
            if (options?.signal?.aborted) break;
            continue;
          }

          const resolved = await this.resolveDirectMp4Source(
            item.animeId,
            item.episodeNumber,
            undefined,
            item.preferredServerId,
            detail
          );
          if (options?.signal?.aborted || !isStillEligible()) {
            if (options?.signal?.aborted && isStillEligible()) {
              this.sizeProbeStates.set(item.id, 'idle');
              this.notifyProgressListeners(item);
            }
            if (options?.signal?.aborted) break;
            continue;
          }

          const probedBytes = await probeFn(resolved.url, resolved.headers);
          if (!isStillEligible()) continue;

          this.consecutiveProbeFailures = 0;
          if (typeof probedBytes === 'number' && probedBytes > 0) {
            item.totalBytes = probedBytes;
            this.sizeProbeStates.set(item.id, 'known');
            this.saveCatalog();
            this.notifyProgressListeners(item);
          } else {
            this.sizeProbeStates.set(item.id, 'unavailable');
            this.notifyProgressListeners(item);
          }
        } catch {
          if (isStillEligible()) {
            this.sizeProbeStates.set(item.id, 'unavailable');
            this.notifyProgressListeners(item);
          }
          this.consecutiveProbeFailures += 1;
          if (this.consecutiveProbeFailures >= MAX_CONSECUTIVE_PROBE_FAILURES) {
            this.sizeProbeCircuitOpen = true;
            break;
          }
        }

        if (i < candidates.length - 1) {
          const shouldContinue = await this.waitWithAbort(
            delayMs,
            options?.signal
          );
          if (!shouldContinue) break;
        }
      }
    } finally {
      this.isProbingSizes = false;
    }
  }

  private async resolveDirectMp4Source(
    animeId: string,
    episodeNumber: number,
    existingUrl?: string,
    preferredServerId?: string,
    detailOverride?: AnimeDetail
  ): Promise<{ url: string; headers: Record<string, string> }> {
    if (existingUrl && !existingUrl.toLowerCase().includes('.m3u8')) {
      return { url: existingUrl, headers: {} };
    }

    const detail = detailOverride ?? (await AnimeWorldScraper.getAnimeDetail(animeId));
    const matchedEp = detail.episodes?.find((e) => e.number === episodeNumber);
    if (!matchedEp) {
      throw new Error('Episodio non trovato nel catalogo');
    }

    const targetServerId = preferredServerId?.trim() || '9';
    const triedServerIds = new Set<string>();
    const candidates: Array<{ id: string; episode: Episode }> = [];

    const pushCandidate = (serverId: string) => {
      if (!serverId || triedServerIds.has(serverId)) return;
      triedServerIds.add(serverId);
      const matchedSrv = (matchedEp.servers || []).find((srv) => srv.id === serverId);
      candidates.push({
        id: serverId,
        episode: matchedSrv?.dataId
          ? { ...matchedEp, dataId: matchedSrv.dataId }
          : matchedEp,
      });
    };

    pushCandidate(targetServerId);
    if (targetServerId !== '9') {
      pushCandidate('9');
    }
    for (const srv of matchedEp.servers || []) {
      pushCandidate(srv.id);
    }

    for (const candidate of candidates) {
      const source = await AnimeWorldScraper.resolveEpisodeVideo(
        candidate.episode,
        candidate.id
      );
      const resolvedUrl = source?.qualities?.[0]?.url || source?.url || '';
      const isHls =
        source?.format === 'hls' || resolvedUrl.toLowerCase().includes('.m3u8');

      if (source && resolvedUrl && !isHls) {
        return {
          url: resolvedUrl,
          headers: source.headers || {},
        };
      }
    }

    throw new Error(
      'Streaming HLS (.m3u8) non compatibile con il salvataggio MP4 offline'
    );
  }

  private async executeDownload(item: DownloadItem): Promise<void> {
    if (!this.transport) {
      // Browser/non-Tauri runtime without transport cannot persist native filesystem MP4 files
      return;
    }

    const runToken = Symbol(item.id);
    this.activeDownloadId = item.id;
    this.activeExecutionToken = runToken;

    const wasCancelled = (): boolean =>
      this.cancelledItems.has(item) || this.items.get(item.id) !== item;
    const wasPaused = (): boolean =>
      this.pausedItems.has(item) || item.status === 'paused';
    const wasInterrupted = (): boolean =>
      this.isShuttingDown ||
      wasCancelled() ||
      wasPaused() ||
      this.activeExecutionToken !== runToken;

    item.status = 'downloading';
    item.error = undefined;
    this.saveCatalog();
    this.notifyProgressListeners(item);

    let nextQueueDelayMs: number | null = null;

    try {
      const resolved = await this.resolveDirectMp4Source(
        item.animeId,
        item.episodeNumber,
        item.remoteUrl,
        item.preferredServerId
      );
      if (wasInterrupted()) {
        if (!this.isShuttingDown && this.hasQueuedDownloads()) nextQueueDelayMs = 150;
        return;
      }

      // Never persist transient signed CDN URLs onto item.remoteUrl so resuming
      // after pause or app restart always resolves a fresh URL and headers.
      item.format = 'mp4';

      const transferOutcome = await this.transport.startTransfer(
        {
          id: item.id,
          animeId: item.animeId,
          episodeNumber: item.episodeNumber,
          url: resolved.url,
          headers: resolved.headers,
          customDir: this.settings.customDirectoryUri,
        },
        (downloadedBytes, totalBytes, progress, speedBytesPerSec) => {
          if (wasInterrupted() || this.activeDownloadId !== item.id) return;
          item.downloadedBytes = downloadedBytes;
          if (totalBytes > 0) item.totalBytes = totalBytes;
          item.progress = progress;
          if (typeof speedBytesPerSec === 'number' && speedBytesPerSec >= 0) {
            this.speedById.set(item.id, speedBytesPerSec);
          }
          this.notifyProgressListeners(item);
        }
      );

      if (wasInterrupted() || transferOutcome.status !== 'completed') {
        if (!this.isShuttingDown && this.hasQueuedDownloads()) nextQueueDelayMs = 150;
        return;
      }

      item.fileUri = transferOutcome.filePath || item.fileUri;
      item.downloadedBytes = transferOutcome.downloadedBytes;
      item.totalBytes = transferOutcome.totalBytes || transferOutcome.downloadedBytes;
      item.progress = 100;
      item.status = 'completed';
      item.completedAt = Date.now();
      item.error = undefined;
      this.speedById.delete(item.id);

      this.saveCatalog();
      this.notifyProgressListeners(item);

      if (this.hasQueuedDownloads()) {
        nextQueueDelayMs = 200;
      }
    } catch (err) {
      if (wasInterrupted()) {
        if (!this.isShuttingDown && this.hasQueuedDownloads()) nextQueueDelayMs = 150;
        return;
      }

      item.status = 'error';
      item.error =
        err instanceof Error ? err.message : 'Errore durante il download';
      this.speedById.delete(item.id);
      this.saveCatalog();
      this.notifyProgressListeners(item);

      if (this.hasQueuedDownloads()) {
        nextQueueDelayMs = 600;
      }
    } finally {
      if (this.activeExecutionToken === runToken) {
        this.activeDownloadId = null;
        this.activeExecutionToken = null;
      }

      if (nextQueueDelayMs !== null && !this.isShuttingDown) {
        setTimeout(() => {
          void this.processQueue();
        }, nextQueueDelayMs);
      }
    }
  }
}

export const DownloadService = new DownloadManager();

registerLocalEpisodeResolver((animeId, episodeNumber, explicitLocalPath) =>
  DownloadService.resolvePlayableLocalUri(animeId, episodeNumber, explicitLocalPath)
);
