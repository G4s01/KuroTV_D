export type DownloadStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'error';

export type DownloadSizeProbeStatus =
  | 'idle'
  | 'probing'
  | 'known'
  | 'unavailable';

export interface DownloadItem {
  id: string; // `${animeId}-ep-${episodeNumber}`
  animeId: string;
  animeTitle: string;
  animeThumbnail: string;
  episodeNumber: number;
  episodeTitle: string;
  fileUri: string;
  remoteUrl: string;
  format: 'mp4' | 'hls';
  preferredServerId?: string;
  totalBytes: number;
  downloadedBytes: number;
  progress: number; // 0 - 100
  status: DownloadStatus;
  sizeProbeStatus?: DownloadSizeProbeStatus;
  speedBytesPerSec?: number;
  error?: string;
  createdAt: number;
  completedAt?: number;
}

export interface DownloadSettings {
  customDirectoryUri: string | null; // null = app_data_dir/downloads
  wifiOnly: boolean;
  confirmSingleEpisodeDownload: boolean;
}

export interface DownloadedAnimeGroup {
  animeId: string;
  animeTitle: string;
  animeThumbnail: string;
  episodesCount: number;
  totalBytes: number;
  episodes: DownloadItem[];
  lastDownloadedAt: number;
}

export interface StorageUsageInfo {
  appDownloadsBytes: number;
  appDownloadsFormatted: string;
  freeDiskBytes?: number;
  freeDiskFormatted?: string;
  activeDirectory?: string;
  defaultDirectory?: string;
}

export type DownloadProgressListener = (item: DownloadItem) => void;
export type DownloadListListener = (items: DownloadItem[]) => void;
export type DownloadSettingsListener = (settings: DownloadSettings) => void;
