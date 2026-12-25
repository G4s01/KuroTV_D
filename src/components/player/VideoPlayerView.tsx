import React from 'react';
import Hls from 'hls.js';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  Maximize2,
  Pause,
  Play,
  RotateCw,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { AniSkipButton } from '@/components/AniSkipButton';
import { CommentsDrawer } from '@/components/comments';
import { ServerBottomSheet } from '@/components/ServerBottomSheet';
import { useRouter } from '@/router';
import {
  computeAniSkipOverlayState,
  type AniSkipOverlayState,
} from '@/services/aniskip';
import {
  buildProxiedLocalUrl,
  buildProxiedStreamUrl,
  launchExternalPlayer,
  resolvePlayableLocalPath,
  setDesktopFullscreen,
  setDesktopPipWindow,
} from '@/services/player';
import {
  animeDetailQueryOptions,
  animeQueryKeys,
  useAniSkipTimes,
} from '@/services/queries';
import { AnimeWorldScraper } from '@/services/scraper';
import { MalSyncService } from '@/services/mal';
import { AppStorage } from '@/services/storage';
import { SyncManager } from '@/services/sync';
import { isTauriRuntime } from '@/services/tauri/platform';
import { getContrastTextColor, useTheme } from '@/theme';
import type { AnimeDetail, Episode } from '@/types';
import {
  evaluatePlaybackStall,
  resolvePlayingChangeState,
  resolveStatusChangeState,
  type PlayerStatusLike,
} from './playback-state';
import { PlayerEpisodesCarouselSheet } from './PlayerEpisodesCarouselSheet';
import { PlayerFooter } from './PlayerFooter';
import { PlayerHeader } from './PlayerHeader';
import { PlayerInfoSheet } from './PlayerInfoSheet';
import styles from './player.module.css';

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 2.0];
export const AUTO_HIDE_CONTROLS_DELAY_MS = 875;
export const FULLSCREEN_EDGE_THRESHOLD_PX = 8;
const FULLSCREEN_MOUSE_SUPPRESS_MS = 250;

export function isPointerAtViewportEdge(
  x: number,
  y: number,
  width: number,
  height: number,
  thresholdPx = FULLSCREEN_EDGE_THRESHOLD_PX
): boolean {
  if (width <= 0 || height <= 0) return false;
  return (
    x <= thresholdPx ||
    y <= thresholdPx ||
    x >= width - thresholdPx ||
    y >= height - thresholdPx
  );
}

export interface VideoPlayerViewProps {
  animeId: string;
  episodeId: string;
  episodeNumber: number;
  animeTitle?: string;
  episodeDataId?: string;
  serverId?: string;
  thumbnail?: string;
  totalEpisodes?: number | string;
  localUri?: string;
  onPipModeChange?: (isPip: boolean) => void;
}

export const VideoPlayerView: React.FC<VideoPlayerViewProps> = ({
  animeId,
  episodeId,
  episodeNumber,
  animeTitle = 'Anime',
  episodeDataId,
  serverId: propServerId,
  thumbnail: propThumbnail,
  totalEpisodes: propTotalEpisodes,
  localUri,
  onPipModeChange,
}) => {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);
  const { goBack, replace } = useRouter();
  const queryClient = useQueryClient();

  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const hlsRef = React.useRef<Hls | null>(null);

  const defaultServerRef = React.useRef(
    AppStorage.getSettings().defaultServer || '9'
  );
  const serverId = propServerId || defaultServerRef.current;
  const [playableUrl, setPlayableUrl] = React.useState<string | null>(null);
  const [streamFormat, setStreamFormat] = React.useState<'mp4' | 'hls'>('mp4');
  const [isLoadingSource, setIsLoadingSource] = React.useState(true);
  const [isMainMediaReady, setIsMainMediaReady] = React.useState(false);
  const [sourceError, setSourceError] = React.useState<string | null>(null);
  const [isOffline, setIsOffline] = React.useState(false);

  const rawSourceRef = React.useRef<{ url: string; referer?: string } | null>(null);

  const [animeDetail, setAnimeDetail] = React.useState<AnimeDetail | null>(null);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [duration, setDuration] = React.useState(0);
  const [isPlaying, setIsPlaying] = React.useState(true);
  const [isBuffering, setIsBuffering] = React.useState(false);
  const [showManualReload, setShowManualReload] = React.useState(false);
  const [showControls, setShowControls] = React.useState(true);
  const [hideInstantly, setHideInstantly] = React.useState(false);
  const [isScrubbing, setIsScrubbing] = React.useState(false);
  const [playbackSpeed, setPlaybackSpeed] = React.useState(1.0);
  const [volumePercent, setVolumePercent] = React.useState(() => AppStorage.getPlayerVolume());
  const [isMuted, setIsMuted] = React.useState(false);
  const [isFullscreen, setIsFullscreen] = React.useState(false);
  const [isPipMode, setIsPipMode] = React.useState(false);
  const [hudPill, setHudPill] = React.useState<string | null>(null);

  const [isOptionsOpen, setIsOptionsOpen] = React.useState(false);
  const [isEpisodesOpen, setIsEpisodesOpen] = React.useState(false);
  const [isInfoOpen, setIsInfoOpen] = React.useState(false);
  const [isCommentsOpen, setIsCommentsOpen] = React.useState(false);

  const [aniSkipOverlay, setAniSkipOverlay] = React.useState<AniSkipOverlayState>({
    primarySkip: null,
    separateNext: null,
    autoAction: null,
  });

  // Playback lifecycle refs (mirroring _KuroTV_M_ref state machine)
  const hasNavigatedRef = React.useRef(false);
  const hasEndedRef = React.useRef(false);
  const hasResumedRef = React.useRef(false);
  const userWantsPlaybackRef = React.useRef(true);
  const isScrubbingRef = React.useRef(false);
  const isMainMediaReadyRef = React.useRef(false);
  const isSeekingRef = React.useRef(false);
  const isFullscreenRef = React.useRef(false);
  const isPipModeRef = React.useRef(false);
  const playerStatusRef = React.useRef<PlayerStatusLike>('loading');
  const currentTimeRef = React.useRef(0);
  const durationRef = React.useRef(0);
  const lastSavedTimeRef = React.useRef(-1);
  const pendingResumePositionRef = React.useRef(0);
  const lastAdvanceTimeRef = React.useRef(0);
  const lastAdvanceTimestampRef = React.useRef(Date.now());
  const softKickAttemptedRef = React.useRef(false);
  const stallReloadAttemptsRef = React.useRef(0);
  const loadRequestIdRef = React.useRef(0);
  const activeAnimeIdRef = React.useRef(animeId);
  activeAnimeIdRef.current = animeId;
  const resolvedDataIdRef = React.useRef<string | undefined>(episodeDataId || undefined);
  const autoSkippedIdsRef = React.useRef<Set<string>>(new Set());
  const autoNavigatedRef = React.useRef(false);
  const pureMalIdRef = React.useRef<number | null>(null);
  pureMalIdRef.current =
    typeof animeDetail?.malId === 'number' &&
    Number.isFinite(animeDetail.malId) &&
    animeDetail.malId > 0
      ? Math.floor(animeDetail.malId)
      : null;
  const hudTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideControlsTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const isPointerOverControlsRef = React.useRef(false);
  const fullscreenEnteredAtRef = React.useRef(0);
  const seekAccumRef = React.useRef<{ delta: number; timer: ReturnType<typeof setTimeout> | null }>({
    delta: 0,
    timer: null,
  });

  const isAnyModalOpen =
    isOptionsOpen || isEpisodesOpen || isInfoOpen || isCommentsOpen;

  const canHideControlsImmediately =
    !isScrubbing &&
    !isAnyModalOpen &&
    !isPipMode &&
    !isLoadingSource &&
    !sourceError;
  const canHideImmediatelyRef = React.useRef(canHideControlsImmediately);
  canHideImmediatelyRef.current = canHideControlsImmediately;

  const canAutoHideControls = isPlaying && canHideControlsImmediately;
  const canAutoHideRef = React.useRef(canAutoHideControls);
  canAutoHideRef.current = canAutoHideControls;

  const clearAutoHideTimer = React.useCallback(() => {
    if (hideControlsTimerRef.current) {
      clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
  }, []);

  const hideControlsImmediately = React.useCallback(() => {
    isPointerOverControlsRef.current = false;
    clearAutoHideTimer();
    if (canHideImmediatelyRef.current) {
      setHideInstantly(true);
      setShowControls(false);
    }
  }, [clearAutoHideTimer]);

  const scheduleAutoHide = React.useCallback(() => {
    clearAutoHideTimer();
    if (!canAutoHideRef.current || isPointerOverControlsRef.current) {
      return;
    }
    hideControlsTimerRef.current = setTimeout(() => {
      hideControlsTimerRef.current = null;
      if (canAutoHideRef.current && !isPointerOverControlsRef.current) {
        setHideInstantly(false);
        setShowControls(false);
      }
    }, AUTO_HIDE_CONTROLS_DELAY_MS);
  }, [clearAutoHideTimer]);

  const handleControlsPointerEnter = React.useCallback(() => {
    isPointerOverControlsRef.current = true;
    clearAutoHideTimer();
  }, [clearAutoHideTimer]);

  const handleControlsPointerLeave = React.useCallback(() => {
    isPointerOverControlsRef.current = false;
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  const episodesList = animeDetail?.episodes || [];
  const currentEpisodeObj = React.useMemo(
    () =>
      episodesList.find((e) => e.number === episodeNumber || e.id === episodeId) ||
      null,
    [episodesList, episodeNumber, episodeId]
  );

  const commentsEpisodeObj = React.useMemo<Episode>(
    () =>
      currentEpisodeObj ?? {
        id: episodeId,
        number: episodeNumber,
        dataId: episodeDataId,
      },
    [currentEpisodeObj, episodeId, episodeNumber, episodeDataId]
  );

  const { prevEpisode, nextEpisode } = React.useMemo(() => {
    if (episodesList.length === 0) {
      return { prevEpisode: null, nextEpisode: null };
    }
    const idx = episodesList.findIndex(
      (e) => e.number === episodeNumber || e.id === episodeId
    );
    if (idx === -1) return { prevEpisode: null, nextEpisode: null };
    return {
      prevEpisode: idx > 0 ? episodesList[idx - 1] : null,
      nextEpisode: idx < episodesList.length - 1 ? episodesList[idx + 1] : null,
    };
  }, [episodesList, episodeNumber, episodeId]);

  const { data: aniSkipResults = [] } = useAniSkipTimes({
    malId: animeDetail?.malId,
    episodeNumber,
    episodeLength: duration,
    enabled: AppStorage.getAniSkipSettings().mode !== 'disabled',
  });

  const showTransientHud = React.useCallback((label: string) => {
    setHudPill(label);
    if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
    hudTimerRef.current = setTimeout(() => setHudPill(null), 1200);
  }, []);

  const saveProgress = React.useCallback(
    (posSec: number, durSec: number, forceComplete = false, immediateSync = false) => {
      if (!animeId || !episodeId) return;
      const safePos = Math.max(0, Number.isFinite(posSec) ? posSec : 0);
      const safeDur = Math.max(0, Number.isFinite(durSec) ? durSec : 0);
      const finalPos = forceComplete && safeDur > 0 ? safeDur : safePos;
      lastSavedTimeRef.current = finalPos;

      const totalStr = String(animeDetail?.totalEpisodes ?? propTotalEpisodes ?? '').trim();
      const statusStr = (animeDetail?.status || animeDetail?.state || '').toLowerCase();
      const isOngoing =
        totalStr.includes('?') ||
        statusStr.includes('in corso') ||
        statusStr.includes('ongoing');

      const syncPayload = {
        animeId,
        animeTitle: animeDetail?.title || animeTitle,
        thumbnail: animeDetail?.thumbnail || propThumbnail || '',
        episodeId,
        episodeNumber,
        totalEpisodes: animeDetail?.totalEpisodes ?? propTotalEpisodes,
        isOngoing,
        currentTime: finalPos,
        duration: safeDur,
        isCompleted: Boolean(
          forceComplete ||
            (safeDur > 0 &&
              (finalPos / safeDur >= 0.9 ||
                (safeDur - finalPos <= (AppStorage.getEndingThreshold() || 90) && finalPos > 30)))
        ),
        dataId: currentEpisodeObj?.dataId || resolvedDataIdRef.current || episodeDataId,
        serverId,
        nextEpisode: nextEpisode
          ? { id: nextEpisode.id, number: nextEpisode.number, dataId: nextEpisode.dataId }
          : undefined,
      };

      AppStorage.saveWatchProgress(syncPayload);
      void SyncManager.recordPlaybackProgress(syncPayload, immediateSync || forceComplete);
      if (syncPayload.isCompleted && pureMalIdRef.current) {
        void MalSyncService.maybeAutoSyncOnEpisodeComplete({
          animeId,
          malId: pureMalIdRef.current,
          episodeNumber,
          title: animeDetail?.title || animeTitle,
          totalEpisodes: animeDetail?.totalEpisodes,
          isOngoingSeries: isOngoing,
        });
      }
    },
    [
      animeId,
      episodeId,
      animeDetail,
      animeTitle,
      episodeNumber,
      episodeDataId,
      propThumbnail,
      propTotalEpisodes,
      currentEpisodeObj,
      serverId,
      nextEpisode,
    ]
  );

  const saveProgressRef = React.useRef(saveProgress);
  saveProgressRef.current = saveProgress;

  const navigateToEpisode = React.useCallback(
    (ep: Episode, options?: { markCurrentCompleted?: boolean }) => {
      if (!ep || hasNavigatedRef.current) return;
      hasNavigatedRef.current = true;
      if (options?.markCurrentCompleted) {
        saveProgress(currentTimeRef.current, durationRef.current, true, true);
      } else {
        saveProgress(currentTimeRef.current, durationRef.current, false, true);
      }
      replace({
        name: 'player',
        animeId,
        episodeId: ep.id,
        episodeNumber: ep.number,
        animeTitle: animeDetail?.title || animeTitle,
        episodeDataId: ep.dataId,
        serverId,
        thumbnail: animeDetail?.thumbnail || propThumbnail,
        totalEpisodes: animeDetail?.totalEpisodes ?? propTotalEpisodes,
      });
    },
    [
      animeId,
      animeDetail?.title,
      animeDetail?.thumbnail,
      animeDetail?.totalEpisodes,
      animeTitle,
      propThumbnail,
      propTotalEpisodes,
      replace,
      saveProgress,
      serverId,
    ]
  );

  // Reset per-episode refs when route params change
  React.useEffect(() => {
    hasNavigatedRef.current = false;
    hasEndedRef.current = false;
    hasResumedRef.current = false;
    autoNavigatedRef.current = false;
    autoSkippedIdsRef.current.clear();
    lastSavedTimeRef.current = -1;
    softKickAttemptedRef.current = false;
    stallReloadAttemptsRef.current = 0;
    resolvedDataIdRef.current = episodeDataId || undefined;
    isMainMediaReadyRef.current = false;
    isSeekingRef.current = false;
    setIsMainMediaReady(false);
    setIsCommentsOpen(false);

    const saved = AppStorage.getWatchProgress(animeId, episodeNumber);
    pendingResumePositionRef.current =
      saved && saved.currentTime > 5 && !saved.isCompleted ? saved.currentTime : 0;
    setCurrentTime(pendingResumePositionRef.current);
    currentTimeRef.current = pendingResumePositionRef.current;
  }, [animeId, episodeId, episodeNumber, episodeDataId]);

  const loadStream = React.useCallback(
    async (overrideResumeSec?: number) => {
      const requestId = ++loadRequestIdRef.current;
      if (typeof overrideResumeSec === 'number' && Number.isFinite(overrideResumeSec) && overrideResumeSec > 0) {
        pendingResumePositionRef.current = overrideResumeSec;
        hasResumedRef.current = false;
      }

      setIsLoadingSource(true);
      isMainMediaReadyRef.current = false;
      isSeekingRef.current = false;
      setIsMainMediaReady(false);
      setSourceError(null);
      setShowManualReload(false);
      playerStatusRef.current = 'loading';

      try {
        // Resolve local offline file first (zero IPC when episode isn't downloaded)
        const verifiedLocal = await resolvePlayableLocalPath(animeId, episodeNumber, localUri);
        if (requestId !== loadRequestIdRef.current) return;

        // Reuse already-loaded or cached anime detail synchronously; otherwise fetch in background
        let detail: AnimeDetail | null =
          animeDetail?.id === animeId
            ? animeDetail
            : queryClient.getQueryData<AnimeDetail>(animeQueryKeys.detail(animeId)) ?? null;
        if (detail && animeDetail?.id !== animeId) {
          setAnimeDetail(detail);
        }

        let detailPromise: Promise<AnimeDetail | null> | null = null;
        const ensureDetailFetch = (): Promise<AnimeDetail | null> => {
          if (detail && detail.episodes && detail.episodes.length > 0) {
            return Promise.resolve(detail);
          }
          if (!detailPromise) {
            detailPromise = queryClient
              .fetchQuery(animeDetailQueryOptions(animeId, queryClient))
              .then((fetched) => {
                if (activeAnimeIdRef.current === animeId && fetched) {
                  setAnimeDetail(fetched);
                }
                return fetched ?? null;
              })
              .catch(() => null);
          }
          return detailPromise;
        };

        if (verifiedLocal) {
          setIsOffline(true);
          rawSourceRef.current = { url: verifiedLocal };
          const proxiedLocal = await buildProxiedLocalUrl(verifiedLocal);
          if (requestId !== loadRequestIdRef.current) return;
          setStreamFormat('mp4');
          setPlayableUrl(proxiedLocal);
          setIsLoadingSource(false);
          // Populate episode list, synopsis and MAL ID in background without delaying local playback
          void ensureDetailFetch();
          return;
        }

        setIsOffline(false);

        const cachedEp = detail?.episodes?.find(
          (e) => e.number === episodeNumber || e.id === episodeId
        );
        const fastDataId =
          cachedEp?.dataId ||
          episodeDataId ||
          resolvedDataIdRef.current ||
          AppStorage.getWatchProgress(animeId, episodeNumber)?.dataId ||
          AppStorage.getContinueWatching().find(
            (c) => c.animeId === animeId && c.episodeNumber === episodeNumber
          )?.dataId;

        let direct = null;
        if (cachedEp?.dataId || fastDataId) {
          const fastEp: Episode =
            cachedEp?.dataId
              ? cachedEp
              : ({
                  id: episodeId,
                  number: episodeNumber,
                  dataId: fastDataId,
                } as Episode);
          resolvedDataIdRef.current = fastEp.dataId;
          direct = await AnimeWorldScraper.resolveEpisodeVideo(fastEp, serverId);
          if (requestId !== loadRequestIdRef.current) return;
        }

        // Fallback to full detail scrape only if fast-path had no dataId or failed (e.g. stale dataId / dead server)
        if (!direct?.url) {
          const fetchedDetail = await ensureDetailFetch();
          if (requestId !== loadRequestIdRef.current) return;
          if (fetchedDetail) {
            detail = fetchedDetail;
          }
          const ep =
            detail?.episodes?.find((e) => e.number === episodeNumber || e.id === episodeId) ||
            ({
              id: episodeId,
              number: episodeNumber,
            } as Episode);

          if (ep.dataId) {
            resolvedDataIdRef.current = ep.dataId;
          }
          direct = await AnimeWorldScraper.resolveEpisodeVideo(ep, serverId);
          if (requestId !== loadRequestIdRef.current) return;
        }

        if (!direct?.url) {
          setPlayableUrl(null);
          setSourceError('NESSUN FLUSSO VIDEO DISPONIBILE PER QUESTO EPISODIO.');
          setIsLoadingSource(false);
          return;
        }

        const matchedEp = detail?.episodes?.find(
          (e) => e.number === episodeNumber || e.id === episodeId
        );
        const refHeader = direct.headers?.Referer || matchedEp?.referer;
        rawSourceRef.current = { url: direct.url, referer: refHeader };

        const proxied = await buildProxiedStreamUrl(direct.url, refHeader);
        if (requestId !== loadRequestIdRef.current) return;

        setStreamFormat(direct.format === 'hls' || direct.url.includes('.m3u8') ? 'hls' : 'mp4');
        setPlayableUrl(proxied);
        setIsLoadingSource(false);
        // Populate episode list, synopsis and MAL ID in background after stream resolution
        // so cold session cookies/TLS do not contend with the initial episode info request.
        void ensureDetailFetch();
      } catch (err: unknown) {
        if (requestId !== loadRequestIdRef.current) return;
        const msg = err instanceof Error ? err.message : 'Errore caricamento stream';
        setPlayableUrl(null);
        setSourceError(msg.toUpperCase());
        setIsLoadingSource(false);
      }
    },
    [animeDetail, animeId, episodeDataId, episodeId, episodeNumber, localUri, queryClient, serverId]
  );

  React.useEffect(() => {
    void loadStream();
  }, [animeId, episodeId, episodeNumber, serverId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Attach playableUrl to <video> (+ hls.js when streamFormat === 'hls')
  React.useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !playableUrl) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    let fallbackHlsAttempt = false;
    const isResumingMp4 =
      streamFormat !== 'hls' && pendingResumePositionRef.current > 0;
    if (streamFormat === 'hls' && Hls.isSupported()) {
      const resumeStart =
        pendingResumePositionRef.current > 0 ? pendingResumePositionRef.current : -1;
      if (resumeStart > 0) {
        hasResumedRef.current = true;
      }
      const hls = new Hls({
        enableWorker: true,
        backBufferLength: 30,
        startPosition: resumeStart,
      });
      hlsRef.current = hls;
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !fallbackHlsAttempt) {
          fallbackHlsAttempt = true;
          hls.recoverMediaError();
          return;
        }
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          hls.startLoad();
          return;
        }
        setIsPlaying(false);
        setIsBuffering(false);
        setSourceError('ERRORE FLUSSO HLS. RIPROVA O APRI IN PLAYER ESTERNO.');
      });
      hls.loadSource(playableUrl);
      hls.attachMedia(videoEl);
    } else {
      videoEl.src = playableUrl;
    }

    videoEl.volume = (isMuted ? 0 : volumePercent) / 100;
    videoEl.playbackRate = playbackSpeed;
    userWantsPlaybackRef.current = true;
    lastAdvanceTimestampRef.current = Date.now();
    lastAdvanceTimeRef.current = currentTimeRef.current;
    // On MP4 resume, wait for loadedmetadata so we seek to the saved position before decoding frame 0.
    if (!isResumingMp4) {
      videoEl.play().catch(() => {});
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [playableUrl, streamFormat]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync volume & playback speed changes smoothly
  React.useEffect(() => {
    if (!videoRef.current) return;
    videoRef.current.volume = (isMuted ? 0 : volumePercent) / 100;
  }, [volumePercent, isMuted]);

  React.useEffect(() => {
    if (!videoRef.current) return;
    videoRef.current.playbackRate = playbackSpeed;
  }, [playbackSpeed]);

  // Hide OSD instantaneously when cursor leaves the OS window or window loses focus
  React.useEffect(() => {
    const onPointerExitWindow = (e: MouseEvent | PointerEvent) => {
      if (!e.relatedTarget) {
        hideControlsImmediately();
      }
    };
    const onDocumentMouseLeave = () => {
      hideControlsImmediately();
    };
    const onWindowBlur = () => {
      hideControlsImmediately();
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        hideControlsImmediately();
      }
    };

    window.addEventListener('mouseout', onPointerExitWindow);
    window.addEventListener('pointerout', onPointerExitWindow);
    document.documentElement.addEventListener('mouseleave', onDocumentMouseLeave);
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);

    let cancelled = false;
    let unlistenNativeLeave: (() => void) | undefined;
    if (isTauriRuntime()) {
      void (async () => {
        try {
          const { listen } = await import('@tauri-apps/api/event');
          const unlisten = await listen('kuro://window-pointer-leave', () => {
            if (!cancelled) {
              hideControlsImmediately();
            }
          });
          if (cancelled) {
            unlisten();
          } else {
            unlistenNativeLeave = unlisten;
          }
        } catch {
          // Optional outside Tauri desktop runtime
        }
      })();
    }

    return () => {
      cancelled = true;
      unlistenNativeLeave?.();
      window.removeEventListener('mouseout', onPointerExitWindow);
      window.removeEventListener('pointerout', onPointerExitWindow);
      document.documentElement.removeEventListener('mouseleave', onDocumentMouseLeave);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [hideControlsImmediately]);

  // OSD auto-hide after AUTO_HIDE_CONTROLS_DELAY_MS (frozen during pause, scrubbing, hover on controls, loading/error, or open dialogs)
  React.useEffect(() => {
    if (!showControls || !canAutoHideControls) {
      clearAutoHideTimer();
      return;
    }
    scheduleAutoHide();
    return clearAutoHideTimer;
  }, [showControls, canAutoHideControls, clearAutoHideTimer, scheduleAutoHide]);

  // Stall recovery watchdog
  React.useEffect(() => {
    const interval = setInterval(() => {
      const videoEl = videoRef.current;
      if (!videoEl || isLoadingSource || sourceError) return;
      const evalRes = evaluatePlaybackStall({
        time: currentTimeRef.current,
        duration: durationRef.current,
        lastAdvanceTime: lastAdvanceTimeRef.current,
        lastAdvanceTimestamp: lastAdvanceTimestampRef.current,
        now: Date.now(),
        userWantsPlayback: userWantsPlaybackRef.current,
        hasEnded: hasEndedRef.current,
        isScrubbing: isScrubbingRef.current,
        playerPlaying: !videoEl.paused,
        playerStatus: playerStatusRef.current,
        isBuffering,
        softKickAttempted: softKickAttemptedRef.current,
        reloadAttempts: stallReloadAttemptsRef.current,
        isInitialLoad: !isMainMediaReadyRef.current,
        isSeeking: Boolean(videoEl.seeking || isSeekingRef.current),
      });

      if (evalRes.advanced) {
        lastAdvanceTimeRef.current = currentTimeRef.current;
        lastAdvanceTimestampRef.current = Date.now();
        softKickAttemptedRef.current = false;
        setShowManualReload(false);
        return;
      }

      if (evalRes.nextIsBuffering !== isBuffering) {
        setIsBuffering(evalRes.nextIsBuffering);
      }
      setShowManualReload(evalRes.showManualReload);

      if (evalRes.recoveryAction === 'soft_kick') {
        softKickAttemptedRef.current = true;
        try {
          videoEl.currentTime = currentTimeRef.current;
          void videoEl.play().catch(() => {});
        } catch {
          // ignore
        }
      } else if (evalRes.recoveryAction === 'reload_stream') {
        stallReloadAttemptsRef.current += 1;
        softKickAttemptedRef.current = false;
        void loadStream(currentTimeRef.current);
      }
    }, 500);

    return () => clearInterval(interval);
  }, [isLoadingSource, sourceError, isBuffering, loadStream]);

  // Save latest progress when AppShell initiates close-flush
  React.useEffect(() => {
    const onSaveBeforeClose = () => {
      if (!hasNavigatedRef.current) {
        saveProgressRef.current(currentTimeRef.current, durationRef.current, false, false);
      }
    };
    window.addEventListener('kuro:save-playback-before-close', onSaveBeforeClose);
    return () => {
      window.removeEventListener('kuro:save-playback-before-close', onSaveBeforeClose);
    };
  }, []);

  // Auto-enter fullscreen on player mount if enabled in Appearance settings
  React.useEffect(() => {
    let cancelled = false;
    if (!isPipModeRef.current && AppStorage.getSettings().launchPlayerFullscreen) {
      isFullscreenRef.current = true;
      void setDesktopFullscreen(true).then((active) => {
        if (cancelled) {
          if (active) {
            void setDesktopFullscreen(false);
          }
          return;
        }
        isFullscreenRef.current = active;
        setIsFullscreen(active);
        if (active) {
          fullscreenEnteredAtRef.current = Date.now();
          isPointerOverControlsRef.current = false;
          clearAutoHideTimer();
          setHideInstantly(true);
          setShowControls(false);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Cleanup on unmount (restores window fullscreen/PiP state only when actually active & saves+flushes final progress safely)
  React.useEffect(() => {
    return () => {
      if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
      clearAutoHideTimer();
      if (seekAccumRef.current.timer) clearTimeout(seekAccumRef.current.timer);
      if (!hasNavigatedRef.current) {
        saveProgressRef.current(currentTimeRef.current, durationRef.current, false, true);
        if (isPipModeRef.current) {
          isPipModeRef.current = false;
          void setDesktopPipWindow(false, false);
        }
        if (isFullscreenRef.current) {
          isFullscreenRef.current = false;
          void setDesktopFullscreen(false);
        }
        onPipModeChange?.(false);
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSeek = React.useCallback((targetTime: number) => {
    const videoEl = videoRef.current;
    const clamped = Math.max(
      0,
      durationRef.current > 0 ? Math.min(durationRef.current, targetTime) : targetTime
    );
    if (videoEl) {
      videoEl.currentTime = clamped;
    }
    currentTimeRef.current = clamped;
    setCurrentTime(clamped);
    lastAdvanceTimeRef.current = clamped;
    lastAdvanceTimestampRef.current = Date.now();
  }, []);

  const handleRelativeSeek = React.useCallback(
    (deltaSec: number) => {
      handleSeek(currentTimeRef.current + deltaSec);
      seekAccumRef.current.delta += deltaSec;
      if (seekAccumRef.current.timer) clearTimeout(seekAccumRef.current.timer);
      const total = seekAccumRef.current.delta;
      showTransientHud(total > 0 ? `+${total}S` : `${total}S`);
      seekAccumRef.current.timer = setTimeout(() => {
        seekAccumRef.current.delta = 0;
      }, 900);
    },
    [handleSeek, showTransientHud]
  );

  const togglePlayPause = React.useCallback(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    if (videoEl.paused) {
      hasEndedRef.current = false;
      userWantsPlaybackRef.current = true;
      void videoEl.play().catch(() => {});
    } else {
      userWantsPlaybackRef.current = false;
      videoEl.pause();
    }
    setHideInstantly(false);
    setShowControls(true);
  }, []);

  const handleToggleFullscreen = React.useCallback(async () => {
    const next = await setDesktopFullscreen(!isFullscreenRef.current);
    isFullscreenRef.current = next;
    setIsFullscreen(next);
    if (next) {
      fullscreenEnteredAtRef.current = Date.now();
      hideControlsImmediately();
    } else {
      fullscreenEnteredAtRef.current = 0;
    }
  }, [hideControlsImmediately]);

  const handleOpenSeriesDetail = React.useCallback(() => {
    replace({
      name: 'anime',
      animeId,
      title: animeDetail?.title || animeTitle,
      returnToPlayer: {
        episodeId,
        episodeNumber,
        episodeDataId: currentEpisodeObj?.dataId || resolvedDataIdRef.current || episodeDataId,
        serverId,
        thumbnail: animeDetail?.thumbnail || propThumbnail,
        totalEpisodes: animeDetail?.totalEpisodes ?? propTotalEpisodes,
        localUri,
      },
    });
  }, [
    animeId,
    animeDetail?.title,
    animeDetail?.thumbnail,
    animeDetail?.totalEpisodes,
    animeTitle,
    currentEpisodeObj?.dataId,
    episodeDataId,
    episodeId,
    episodeNumber,
    localUri,
    propThumbnail,
    propTotalEpisodes,
    replace,
    serverId,
  ]);

  const handleTogglePip = React.useCallback(async () => {
    const next = !isPipModeRef.current;
    const active = await setDesktopPipWindow(next);
    isPipModeRef.current = active;
    setIsPipMode(active);
    if (active && isFullscreenRef.current) {
      isFullscreenRef.current = false;
      setIsFullscreen(false);
      fullscreenEnteredAtRef.current = 0;
    }
    onPipModeChange?.(active);
  }, [onPipModeChange]);

  const handleOpenExternal = React.useCallback(
    async (choice: 'auto' | 'mpv' | 'vlc' = 'auto') => {
      const target = isOffline
        ? rawSourceRef.current?.url || playableUrl
        : playableUrl || rawSourceRef.current?.url;
      if (!target) return;
      const usingLocalProxy = !isOffline && target === playableUrl;
      try {
        videoRef.current?.pause();
        const res = await launchExternalPlayer({
          targetUrl: target,
          referer: isOffline || usingLocalProxy ? undefined : rawSourceRef.current?.referer,
          title: `${animeDetail?.title || animeTitle} — EP ${episodeNumber}`,
          choice: choice === 'auto' ? AppStorage.getExternalPlayer() : choice,
        });
        showTransientHud(`APERTO IN ${res.playerName.toUpperCase()}`);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'PLAYER ESTERNO NON DISPONIBILE';
        showTransientHud(msg.toUpperCase());
      }
    },
    [isOffline, playableUrl, animeDetail?.title, animeTitle, episodeNumber, showTransientHud]
  );

  const handleAniSkipAction = React.useCallback(() => {
    if (aniSkipOverlay.primarySkip) {
      if (aniSkipOverlay.primarySkip.action === 'next' && nextEpisode) {
        navigateToEpisode(nextEpisode, { markCurrentCompleted: true });
        return;
      }
      const target = Math.min(
        durationRef.current || aniSkipOverlay.primarySkip.skip.interval.endTime,
        aniSkipOverlay.primarySkip.skip.interval.endTime + 0.5
      );
      handleSeek(target);
      return;
    }
    if (aniSkipOverlay.separateNext && nextEpisode) {
      navigateToEpisode(nextEpisode, { markCurrentCompleted: true });
    }
  }, [aniSkipOverlay, handleSeek, navigateToEpisode, nextEpisode]);

  // Global desktop keyboard shortcuts inside VideoPlayer
  React.useEffect(() => {
    if (isAnyModalOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      if (e.key === ' ' || key === 'k') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === 'ArrowLeft' || key === 'j') {
        e.preventDefault();
        handleRelativeSeek(-10);
      } else if (e.key === 'ArrowRight' || key === 'l') {
        e.preventDefault();
        handleRelativeSeek(10);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const nextVol = AppStorage.setPlayerVolume(volumePercent + 5);
        setVolumePercent(nextVol);
        setIsMuted(false);
        showTransientHud(`VOLUME ${nextVol}%`);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextVol = AppStorage.setPlayerVolume(volumePercent - 5);
        setVolumePercent(nextVol);
        showTransientHud(`VOLUME ${nextVol}%`);
      } else if (key === 'm') {
        e.preventDefault();
        setIsMuted((prev) => {
          showTransientHud(prev ? `AUDIO ${volumePercent}%` : 'MUTO');
          return !prev;
        });
      } else if (key === 'f') {
        e.preventDefault();
        void handleToggleFullscreen();
      } else if (key === 'c') {
        e.preventDefault();
        setIsCommentsOpen(true);
      } else if (key === 'n' && nextEpisode) {
        e.preventDefault();
        navigateToEpisode(nextEpisode);
      } else if (key === 'p' && prevEpisode) {
        e.preventDefault();
        navigateToEpisode(prevEpisode);
      } else if (key === 's' && (aniSkipOverlay.primarySkip || aniSkipOverlay.separateNext)) {
        e.preventDefault();
        handleAniSkipAction();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (isPipMode) {
          void handleTogglePip();
        } else if (isFullscreen) {
          void handleToggleFullscreen();
        } else {
          goBack();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    isAnyModalOpen,
    togglePlayPause,
    handleRelativeSeek,
    volumePercent,
    showTransientHud,
    handleToggleFullscreen,
    nextEpisode,
    prevEpisode,
    navigateToEpisode,
    aniSkipOverlay,
    handleAniSkipAction,
    isPipMode,
    handleTogglePip,
    isFullscreen,
    goBack,
  ]);

  const handleVideoTimeUpdate = () => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    const t = videoEl.currentTime || 0;
    const dur = Number.isFinite(videoEl.duration) ? videoEl.duration : durationRef.current;
    currentTimeRef.current = t;
    if (dur > 0 && Math.abs(dur - durationRef.current) > 0.5) {
      durationRef.current = dur;
      setDuration(dur);
    }

    if (Math.abs(t - lastAdvanceTimeRef.current) > 0.05) {
      lastAdvanceTimeRef.current = t;
      lastAdvanceTimestampRef.current = Date.now();
      softKickAttemptedRef.current = false;
      setShowManualReload(false);
    }

    if (!isScrubbingRef.current) {
      setCurrentTime(t);
    }

    if (animeId && !isScrubbingRef.current && Math.abs(t - lastSavedTimeRef.current) >= 4) {
      saveProgress(t, durationRef.current, false);
    }

    // AniSkip evaluation
    if (!isScrubbingRef.current && aniSkipResults.length > 0) {
      for (const res of aniSkipResults) {
        if (t < res.interval.startTime - 2) {
          autoSkippedIdsRef.current.delete(res.skipId);
        }
      }

      const settings = AppStorage.getAniSkipSettings();
      const overlayState = computeAniSkipOverlayState({
        currentTime: t,
        episodeDuration: durationRef.current,
        skips: aniSkipResults,
        settings,
        hasNextEpisode: Boolean(nextEpisode),
        autoSkippedIds: autoSkippedIdsRef.current,
      });

      if (overlayState.autoAction) {
        autoSkippedIdsRef.current.add(overlayState.autoAction.skip.skipId);
        if (overlayState.autoAction.action === 'next' && nextEpisode) {
          if (!autoNavigatedRef.current) {
            autoNavigatedRef.current = true;
            setAniSkipOverlay({ primarySkip: null, separateNext: null, autoAction: null });
            navigateToEpisode(nextEpisode, { markCurrentCompleted: true });
          }
          return;
        }
        handleSeek(overlayState.autoAction.targetTime);
        saveProgress(overlayState.autoAction.targetTime, durationRef.current, false);
        const postSkip = computeAniSkipOverlayState({
          currentTime: overlayState.autoAction.targetTime,
          episodeDuration: durationRef.current,
          skips: aniSkipResults,
          settings,
          hasNextEpisode: Boolean(nextEpisode),
          autoSkippedIds: autoSkippedIdsRef.current,
        });
        setAniSkipOverlay(postSkip);
      } else {
        setAniSkipOverlay(overlayState);
      }
    } else if (aniSkipOverlay.primarySkip || aniSkipOverlay.separateNext) {
      setAniSkipOverlay({ primarySkip: null, separateNext: null, autoAction: null });
    }
  };

  const rootClass = [
    styles.playerRoot,
    isFullscreen ? styles.playerRootFullscreen : '',
    isPipMode ? styles.playerRootPip : '',
    !showControls && !isPipMode ? styles.cursorHidden : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={rootClass}
      onMouseMove={(e) => {
        if (isFullscreen) {
          const rect = e.currentTarget.getBoundingClientRect();
          const hasRect = rect.width > 0 && rect.height > 0;
          const relX = hasRect ? e.clientX - rect.left : e.clientX;
          const relY = hasRect ? e.clientY - rect.top : e.clientY;
          const width = hasRect ? rect.width : window.innerWidth;
          const height = hasRect ? rect.height : window.innerHeight;
          if (
            isPointerAtViewportEdge(
              relX,
              relY,
              width,
              height,
              FULLSCREEN_EDGE_THRESHOLD_PX
            )
          ) {
            hideControlsImmediately();
            return;
          }
          if (Date.now() - fullscreenEnteredAtRef.current < FULLSCREEN_MOUSE_SUPPRESS_MS) {
            return;
          }
        }
        if (!showControls) {
          setHideInstantly(false);
          setShowControls(true);
        } else {
          scheduleAutoHide();
        }
      }}
      onMouseLeave={() => {
        hideControlsImmediately();
      }}
      onClick={() => {
        if (!isPipMode) togglePlayPause();
      }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('button, input, header, footer')) return;
        if (!isPipMode) void handleToggleFullscreen();
      }}
    >
      <video
        ref={videoRef}
        className={styles.videoElement}
        playsInline
        preload="auto"
        onLoadedMetadata={() => {
          const videoEl = videoRef.current;
          if (!videoEl) return;
          const dur = Number.isFinite(videoEl.duration) ? videoEl.duration : 0;
          if (dur > 0) {
            durationRef.current = dur;
            setDuration(dur);
          }
          lastAdvanceTimestampRef.current = Date.now();
          if (!hasResumedRef.current && pendingResumePositionRef.current > 0) {
            hasResumedRef.current = true;
            const clampedResume =
              dur > 0
                ? Math.min(Math.max(0, pendingResumePositionRef.current), Math.max(0, dur - 1))
                : pendingResumePositionRef.current;
            isSeekingRef.current = true;
            videoEl.currentTime = clampedResume;
            if (userWantsPlaybackRef.current) {
              videoEl.play().catch(() => {});
            }
          } else {
            hasResumedRef.current = true;
          }
        }}
        onSeeking={() => {
          isSeekingRef.current = true;
          lastAdvanceTimestampRef.current = Date.now();
        }}
        onSeeked={() => {
          isSeekingRef.current = false;
          lastAdvanceTimestampRef.current = Date.now();
        }}
        onTimeUpdate={handleVideoTimeUpdate}
        onPlay={() => {
          playerStatusRef.current = 'readyToPlay';
          const next = resolvePlayingChangeState({
            playing: true,
            status: 'readyToPlay',
            userWantsPlayback: userWantsPlaybackRef.current,
            hasEnded: hasEndedRef.current,
            isScrubbing: isScrubbingRef.current,
          });
          userWantsPlaybackRef.current = next.userWantsPlayback;
          setIsPlaying(next.isPlaying);
          setIsBuffering(next.isBuffering);
        }}
        onPause={() => {
          const next = resolvePlayingChangeState({
            playing: false,
            status: playerStatusRef.current,
            userWantsPlayback: userWantsPlaybackRef.current,
            hasEnded: hasEndedRef.current,
            isScrubbing: isScrubbingRef.current,
          });
          userWantsPlaybackRef.current = next.userWantsPlayback;
          setIsPlaying(next.isPlaying);
          setIsBuffering(next.isBuffering);
          if (!isScrubbingRef.current) {
            saveProgress(currentTimeRef.current, durationRef.current, false, true);
          }
        }}
        onWaiting={() => {
          playerStatusRef.current = 'loading';
          const next = resolveStatusChangeState({
            status: 'loading',
            hasError: false,
            playerPlaying: false,
            userWantsPlayback: userWantsPlaybackRef.current,
            hasEnded: hasEndedRef.current,
            isScrubbing: isScrubbingRef.current,
          });
          setIsBuffering(next.isBuffering);
        }}
        onCanPlay={() => {
          playerStatusRef.current = 'readyToPlay';
          const wasReady = isMainMediaReadyRef.current;
          isMainMediaReadyRef.current = true;
          setIsMainMediaReady(true);
          if (!wasReady) {
            lastAdvanceTimestampRef.current = Date.now();
          }
          const next = resolveStatusChangeState({
            status: 'readyToPlay',
            hasError: false,
            playerPlaying: Boolean(videoRef.current && !videoRef.current.paused),
            userWantsPlayback: userWantsPlaybackRef.current,
            hasEnded: hasEndedRef.current,
            isScrubbing: isScrubbingRef.current,
          });
          setIsBuffering(next.isBuffering);
          setShowManualReload(false);
        }}
        onEnded={() => {
          hasEndedRef.current = true;
          userWantsPlaybackRef.current = false;
          setIsPlaying(false);
          setIsBuffering(false);
          if (durationRef.current > 0) {
            currentTimeRef.current = durationRef.current;
          }
          if (AppStorage.getSettings().autoplayNext && nextEpisode) {
            navigateToEpisode(nextEpisode, { markCurrentCompleted: true });
          } else {
            saveProgress(durationRef.current, durationRef.current, true, true);
          }
        }}
        onError={() => {
          playerStatusRef.current = 'error';
          setIsPlaying(false);
          setIsBuffering(false);
          if (playableUrl) {
            setSourceError('CODEC O STREAM NON SUPPORTATO. RIPROVA O APRI IN MPV / VLC.');
          }
        }}
      />

      {hudPill && (
        <div className={styles.hudPill} role="status" aria-live="polite">
          {hudPill}
        </div>
      )}

      {(isLoadingSource || sourceError) && (
        <div className={styles.centerOverlayCard} onClick={(e) => e.stopPropagation()}>
          {isLoadingSource ? (
            <>
              <Loader2 size={34} className={styles.spin} color={theme.colors.primary} aria-hidden="true" />
              <span style={{ fontSize: 13, fontWeight: 800 }}>
                CARICAMENTO STREAM EPISODIO {episodeNumber}...
              </span>
            </>
          ) : (
            <>
              <AlertTriangle size={34} color={theme.colors.error} aria-hidden="true" />
              <p style={{ margin: 0, maxWidth: 460, fontSize: 13, fontWeight: 800 }}>
                {sourceError}
              </p>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  type="button"
                  className={styles.reloadPillBtn}
                  onClick={() => void loadStream(currentTimeRef.current)}
                >
                  <RotateCw size={15} aria-hidden="true" />
                  <span>RIPROVA</span>
                </button>
                <button
                  type="button"
                  className={styles.reloadPillBtn}
                  onClick={() => void handleOpenExternal('auto')}
                >
                  <ExternalLink size={15} aria-hidden="true" />
                  <span>APRI IN MPV / VLC</span>
                </button>
                <button
                  type="button"
                  className={styles.reloadPillBtn}
                  style={{ borderColor: theme.colors.border }}
                  onClick={goBack}
                >
                  <span>INDIETRO</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {showManualReload && !sourceError && !isLoadingSource && (
        <div
          style={{ position: 'absolute', bottom: 132, left: '50%', transform: 'translateX(-50%)', zIndex: 26 }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className={styles.reloadPillBtn}
            onClick={() => void loadStream(currentTimeRef.current)}
          >
            <RotateCw size={15} aria-hidden="true" />
            <span>RICARICA STREAM</span>
          </button>
        </div>
      )}

      {!isPipMode && !sourceError && !isLoadingSource && aniSkipOverlay.primarySkip && (
        <AniSkipButton
          variant={aniSkipOverlay.primarySkip.action}
          startTime={aniSkipOverlay.primarySkip.skip.interval.startTime}
          endTime={aniSkipOverlay.primarySkip.skip.interval.endTime}
          currentTime={currentTime}
          durationSeconds={AppStorage.getAniSkipSettings().buttonDuration}
          onSkip={handleAniSkipAction}
        />
      )}

      {!isPipMode && !sourceError && !isLoadingSource && !aniSkipOverlay.primarySkip && aniSkipOverlay.separateNext && (
        <AniSkipButton
          variant="next"
          startTime={aniSkipOverlay.separateNext.startTime}
          endTime={aniSkipOverlay.separateNext.endTime}
          currentTime={currentTime}
          durationSeconds={AppStorage.getAniSkipSettings().buttonDuration}
          onSkip={handleAniSkipAction}
        />
      )}

      {isPipMode ? (
        <div className={styles.pipMiniHud} onClick={(e) => e.stopPropagation()}>
          <div className={styles.pipTopRow}>
            <span className={styles.pipTitle}>
              {animeDetail?.title || animeTitle} • EP. {episodeNumber}
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className={styles.osdCircleBtn}
                style={{ width: 30, height: 30 }}
                onClick={() => void handleTogglePip()}
                aria-label="ESPANDI DA PICTURE IN PICTURE"
                title="TORNA ALLA FINESTRA COMPLETA"
              >
                <Maximize2 size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={styles.osdCircleBtn}
                style={{ width: 30, height: 30 }}
                onClick={goBack}
                aria-label="CHIUDI PLAYER"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className={styles.pipActionsRow}>
            {prevEpisode && (
              <button
                type="button"
                className={styles.osdCircleBtn}
                style={{ width: 34, height: 34 }}
                onClick={() => navigateToEpisode(prevEpisode)}
                aria-label="EPISODIO PRECEDENTE"
              >
                <SkipBack size={15} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className={styles.osdCircleBtn}
              style={{
                width: 42,
                height: 42,
                background: theme.colors.primary,
                borderColor: theme.colors.primary,
                color: primaryContrast,
              }}
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'PAUSA' : 'RIPRODUCI'}
            >
              {isPlaying ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
            </button>
            {nextEpisode && (
              <button
                type="button"
                className={styles.osdCircleBtn}
                style={{ width: 34, height: 34 }}
                onClick={() => navigateToEpisode(nextEpisode)}
                aria-label="EPISODIO SUCCESSIVO"
              >
                <SkipForward size={15} aria-hidden="true" />
              </button>
            )}
          </div>

          <div />
        </div>
      ) : (
        <div
          className={`${styles.osdLayer} ${!showControls ? styles.osdHidden : ''} ${
            !showControls && hideInstantly ? styles.osdHiddenInstant : ''
          }`}
          data-testid="player-osd-layer"
          onClick={(e) => {
            if (e.target !== e.currentTarget) {
              e.stopPropagation();
            }
          }}
        >
          <PlayerHeader
            animeTitle={animeDetail?.title || animeTitle}
            episodeNumber={episodeNumber}
            isOffline={isOffline}
            onBack={goBack}
            onStartPiP={() => void handleTogglePip()}
            onOpenOptions={() => setIsOptionsOpen(true)}
            onOpenInfo={() => setIsInfoOpen(true)}
            onOpenComments={() => setIsCommentsOpen(true)}
            onOpenSeriesDetail={handleOpenSeriesDetail}
            onOpenExternalPlayer={() => void handleOpenExternal('auto')}
            onPointerEnter={handleControlsPointerEnter}
            onPointerLeave={handleControlsPointerLeave}
          />

          <div className={styles.centerControls}>
            <div className={styles.centerControlsInner}>
              {prevEpisode ? (
                <button
                  type="button"
                  className={styles.osdCircleBtn}
                  onClick={() => navigateToEpisode(prevEpisode)}
                  aria-label="EPISODIO PRECEDENTE"
                  title={`EPISODIO ${prevEpisode.number} (P)`}
                >
                  <SkipBack size={20} aria-hidden="true" />
                </button>
              ) : (
                <div className={styles.epNavSpacer} />
              )}

              <button
                type="button"
                className={styles.playCenterBtn}
                style={{ background: theme.colors.primary, color: primaryContrast }}
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'PAUSA' : 'RIPRODUCI'}
              >
                {isBuffering ? (
                  <Loader2 size={28} className={styles.spin} aria-hidden="true" />
                ) : isPlaying ? (
                  <Pause size={28} fill="currentColor" aria-hidden="true" />
                ) : (
                  <Play size={28} fill="currentColor" aria-hidden="true" />
                )}
              </button>

              {nextEpisode ? (
                <button
                  type="button"
                  className={styles.osdCircleBtn}
                  onClick={() => navigateToEpisode(nextEpisode)}
                  aria-label="EPISODIO SUCCESSIVO"
                  title={`EPISODIO ${nextEpisode.number} (N)`}
                >
                  <SkipForward size={20} aria-hidden="true" />
                </button>
              ) : (
                <div className={styles.epNavSpacer} />
              )}
            </div>
          </div>

          <PlayerFooter
            currentTime={currentTime}
            duration={duration}
            volumePercent={volumePercent}
            isMuted={isMuted}
            playbackSpeed={playbackSpeed}
            isFullscreen={isFullscreen}
            primaryColor={theme.colors.primary}
            thumbnail={animeDetail?.thumbnail || propThumbnail}
            previewVideoUrl={
              streamFormat === 'mp4' &&
              !sourceError &&
              !isLoadingSource &&
              (isOffline || isMainMediaReady)
                ? playableUrl || undefined
                : undefined
            }
            isLocalSource={isOffline}
            aniSkipResults={aniSkipResults}
            onSeek={handleSeek}
            onVolumeChange={(v) => {
              const clamped = AppStorage.setPlayerVolume(v);
              setVolumePercent(clamped);
              setIsMuted(clamped === 0);
            }}
            onToggleMute={() => setIsMuted((m) => !m)}
            onCycleSpeed={() => {
              setPlaybackSpeed((prev) => {
                const idx = SPEED_OPTIONS.indexOf(prev);
                const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
                showTransientHud(`VELOCITÀ ${next}X`);
                return next;
              });
            }}
            onOpenOptions={() => setIsOptionsOpen(true)}
            onToggleFullscreen={() => void handleToggleFullscreen()}
            onOpenEpisodes={
              episodesList.length > 0 ? () => setIsEpisodesOpen(true) : undefined
            }
            onScrubbingChange={(scrubbing) => {
              isScrubbingRef.current = scrubbing;
              setIsScrubbing(scrubbing);
            }}
            onPointerEnter={handleControlsPointerEnter}
            onPointerLeave={handleControlsPointerLeave}
          />
        </div>
      )}

      <ServerBottomSheet
        isVisible={isOptionsOpen}
        onClose={() => setIsOptionsOpen(false)}
        currentSpeed={playbackSpeed}
        onSelectSpeed={(s) => {
          setPlaybackSpeed(s);
          showTransientHud(`VELOCITÀ ${s}X`);
        }}
        onOpenExternalPlayer={(choice) => void handleOpenExternal(choice)}
        showServerSelection={false}
      />

      <PlayerEpisodesCarouselSheet
        isVisible={isEpisodesOpen}
        onClose={() => setIsEpisodesOpen(false)}
        episodes={episodesList}
        currentEpisodeNumber={episodeNumber}
        animeId={animeId}
        animeImage={animeDetail?.thumbnail}
        onSelectEpisode={(ep) => navigateToEpisode(ep)}
      />

      <PlayerInfoSheet
        isVisible={isInfoOpen}
        onClose={() => setIsInfoOpen(false)}
        animeTitle={animeDetail?.title || animeTitle}
        episodeNumber={episodeNumber}
        totalEpisodes={animeDetail?.totalEpisodes ?? propTotalEpisodes}
        episodeTitle={currentEpisodeObj?.title}
        episodeDescription={currentEpisodeObj?.description}
        animeImage={animeDetail?.thumbnail || propThumbnail}
        description={animeDetail?.synopsis}
        genres={animeDetail?.genres}
        status={animeDetail?.status}
        releaseYear={animeDetail?.releaseYear}
      />

      <CommentsDrawer
        isVisible={isCommentsOpen}
        onClose={() => setIsCommentsOpen(false)}
        animeId={animeId}
        animeTitle={animeDetail?.title || animeTitle}
        animeCommentInfo={animeDetail?.commentInfo}
        initialScope="episode"
        episode={commentsEpisodeObj}
      />
    </div>
  );
};
