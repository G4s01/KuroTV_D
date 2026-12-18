export interface DesktopUpdatePlatformEntry {
  url: string;
  signature?: string;
}

export interface DesktopUpdateManifest {
  version: string;
  releaseNotes: string;
  pubDate?: string;
  mandatory?: boolean;
  platformKey?: string;
  downloadUrl?: string;
  signature?: string;
  platforms?: Record<string, DesktopUpdatePlatformEntry>;
}

export interface UpdateDownloadProgress {
  totalBytes: number;
  downloadedBytes: number;
  percentage: number;
}

export type UpdateProgressCallback = (progress: UpdateDownloadProgress) => void;

export interface UpdateCheckResult {
  isUpdateAvailable: boolean;
  currentVersion: string;
  manifest?: DesktopUpdateManifest;
  error?: string;
  canAutoInstall?: boolean;
}

export interface UpdateInstallResult {
  installed: boolean;
  needsRelaunch: boolean;
}

export type UpdateStoreListener = (result: UpdateCheckResult | null) => void;
