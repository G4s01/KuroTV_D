import type React from 'react';
import type { AnimeDetail, Episode } from '@/types';

export type EpisodeDownloadStatus =
  | 'idle'
  | 'queued'
  | 'downloading'
  | 'completed'
  | 'failed';

export interface EpisodeDownloadInfo {
  status: EpisodeDownloadStatus;
  progress?: number;
}

export interface AnimeDetailDownloadAdapter {
  getEpisodeDownloadState: (
    animeId: string,
    episodeNumber: number
  ) => EpisodeDownloadInfo;
  onEpisodeDownloadPress: (anime: AnimeDetail, episode: Episode) => void;
  onOpenSeriesDownload?: (anime: AnimeDetail) => void;
  subscribe?: (listener: () => void) => () => void;
}

export type AnimeDetailMalSlotRenderer = (params: {
  anime: AnimeDetail;
}) => React.ReactNode;

let downloadAdapter: AnimeDetailDownloadAdapter | null = null;
let malSlotRenderer: AnimeDetailMalSlotRenderer | null = null;

/**
 * Registers the Phase 6 download adapter without coupling AnimeDetailView statically.
 */
export function registerAnimeDetailDownloadAdapter(
  adapter: AnimeDetailDownloadAdapter | null
): void {
  downloadAdapter = adapter;
}

export function getAnimeDetailDownloadAdapter(): AnimeDetailDownloadAdapter | null {
  return downloadAdapter;
}

/**
 * Registers the Phase 8 MyAnimeList status pill slot without coupling AnimeDetailView statically.
 */
export function registerAnimeDetailMalSlot(
  renderer: AnimeDetailMalSlotRenderer | null
): void {
  malSlotRenderer = renderer;
}

export function getAnimeDetailMalSlot(): AnimeDetailMalSlotRenderer | null {
  return malSlotRenderer;
}
