import React from 'react';
import { Film } from 'lucide-react';
import type { AniSkipResult } from '@/types';
import styles from './player.module.css';

const PREVIEW_WIDTH = 160;
const PREVIEW_HEIGHT = 90;
const PREVIEW_SEEK_TIMEOUT_MS = 4000;

function drawVideoFrameCover(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement
): boolean {
  if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return false;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const cw = canvas.width;
  const ch = canvas.height;
  const videoRatio = vw / vh;
  const canvasRatio = cw / ch;

  let sx = 0;
  let sy = 0;
  let sw = vw;
  let sh = vh;

  if (videoRatio > canvasRatio) {
    sw = vh * canvasRatio;
    sx = (vw - sw) / 2;
  } else if (videoRatio < canvasRatio) {
    sh = vw / canvasRatio;
    sy = (vh - sh) / 2;
  }

  try {
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, cw, ch);
    return true;
  } catch {
    return false;
  }
}

export function formatTime(seconds: number): string {
  if (typeof seconds !== 'number' || Number.isNaN(seconds) || !Number.isFinite(seconds) || seconds < 0) {
    return '00:00';
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const hrs = Math.floor(mins / 60);

  if (hrs > 0) {
    const remMins = mins % 60;
    return `${hrs}:${remMins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function formatDeltaTime(
  deltaSeconds: number
): { text: string; color: string } | null {
  if (typeof deltaSeconds !== 'number' || Number.isNaN(deltaSeconds) || !Number.isFinite(deltaSeconds)) {
    return null;
  }
  const rounded = Math.round(deltaSeconds);
  if (Math.abs(rounded) < 1) {
    return null;
  }
  const sign = rounded > 0 ? '+' : '-';
  const formattedTime = formatTime(Math.abs(rounded));
  return {
    text: `${sign}${formattedTime}`,
    color: rounded > 0 ? '#4ADE80' : '#F87171',
  };
}

export type ChapterType = 'op' | 'ed' | 'recap' | 'post-credits' | 'episode';

export interface TimelineChapter {
  id: string;
  type: ChapterType;
  label: string;
  startTime: number;
  endTime: number;
  playedColor: string;
  unplayedColor: string;
  flex: number;
}

export function computeTimelineChapters(
  duration: number,
  aniSkipResults?: AniSkipResult[],
  primaryColor = '#10B981'
): TimelineChapter[] {
  if (
    typeof duration !== 'number' ||
    Number.isNaN(duration) ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    !Array.isArray(aniSkipResults) ||
    aniSkipResults.length === 0
  ) {
    return [];
  }

  interface CleanInterval {
    startTime: number;
    endTime: number;
    type: ChapterType;
    label: string;
    playedColor: string;
    unplayedColor: string;
  }

  const rawIntervals: CleanInterval[] = [];

  for (const item of aniSkipResults) {
    if (!item?.interval) continue;
    const { startTime, endTime } = item.interval;
    if (
      typeof startTime !== 'number' ||
      typeof endTime !== 'number' ||
      Number.isNaN(startTime) ||
      Number.isNaN(endTime)
    ) {
      continue;
    }

    const clampedStart = Math.max(0, startTime);
    const clampedEnd = Math.min(duration, endTime);
    if (clampedEnd <= clampedStart || clampedStart >= duration) {
      continue;
    }

    let type: ChapterType;
    let label: string;
    let playedColor: string;
    let unplayedColor: string;

    if (item.skipType === 'op' || item.skipType === 'mixed-op') {
      type = 'op';
      label = '[SIGLA INIZIALE]';
      playedColor = '#FBBF24';
      unplayedColor = 'rgba(251, 191, 36, 0.28)';
    } else if (item.skipType === 'ed' || item.skipType === 'mixed-ed') {
      type = 'ed';
      label = '[SIGLA FINALE]';
      playedColor = '#A78BFA';
      unplayedColor = 'rgba(167, 139, 250, 0.28)';
    } else if (item.skipType === 'recap') {
      type = 'recap';
      label = '[RECAP]';
      playedColor = '#38BDF8';
      unplayedColor = 'rgba(56, 189, 248, 0.28)';
    } else {
      continue;
    }

    rawIntervals.push({
      startTime: clampedStart,
      endTime: clampedEnd,
      type,
      label,
      playedColor,
      unplayedColor,
    });
  }

  if (rawIntervals.length === 0) {
    return [];
  }

  rawIntervals.sort((a, b) => a.startTime - b.startTime);

  const sortedIntervals: CleanInterval[] = [];
  for (const cur of rawIntervals) {
    if (sortedIntervals.length === 0) {
      sortedIntervals.push(cur);
      continue;
    }
    const prev = sortedIntervals[sortedIntervals.length - 1];
    if (cur.type === prev.type && cur.startTime <= prev.endTime) {
      prev.endTime = Math.max(prev.endTime, cur.endTime);
      continue;
    }
    if (cur.startTime < prev.endTime) {
      cur.startTime = prev.endTime;
    }
    if (cur.endTime > cur.startTime) {
      sortedIntervals.push(cur);
    }
  }

  if (sortedIntervals.length === 0) {
    return [];
  }

  const lastInterval = sortedIntervals[sortedIntervals.length - 1];
  if (lastInterval.type === 'ed' && duration - lastInterval.endTime <= 5) {
    lastInterval.endTime = duration;
  }

  const chapters: TimelineChapter[] = [];
  let cursor = 0;
  let segIndex = 0;

  for (const interval of sortedIntervals) {
    if (interval.startTime > cursor) {
      const len = interval.startTime - cursor;
      chapters.push({
        id: `chapter-${segIndex++}-episode`,
        type: 'episode',
        label: '[EPISODIO]',
        startTime: cursor,
        endTime: interval.startTime,
        playedColor: primaryColor,
        unplayedColor: 'rgba(255, 255, 255, 0.24)',
        flex: Math.max(0.1, len),
      });
    }

    const intLen = interval.endTime - interval.startTime;
    chapters.push({
      id: `chapter-${segIndex++}-${interval.type}`,
      type: interval.type,
      label: interval.label,
      startTime: interval.startTime,
      endTime: interval.endTime,
      playedColor: interval.playedColor,
      unplayedColor: interval.unplayedColor,
      flex: Math.max(0.1, intLen),
    });

    cursor = interval.endTime;
  }

  if (cursor < duration) {
    const isAfterEnding = sortedIntervals.some((i) => i.type === 'ed');
    const isPostCredits = isAfterEnding && duration - cursor > 5;
    const tailLen = duration - cursor;

    chapters.push({
      id: `chapter-${segIndex++}-${isPostCredits ? 'post-credits' : 'episode'}`,
      type: isPostCredits ? 'post-credits' : 'episode',
      label: isPostCredits ? '[POST-CREDITS]' : '[EPISODIO]',
      startTime: cursor,
      endTime: duration,
      playedColor: isPostCredits ? '#34D399' : primaryColor,
      unplayedColor: isPostCredits
        ? 'rgba(52, 211, 153, 0.28)'
        : 'rgba(255, 255, 255, 0.24)',
      flex: Math.max(0.1, tailLen),
    });
  }

  if (chapters.length <= 1) {
    return [];
  }

  return chapters;
}

export function findChapterAtTime(
  time: number,
  chapters: TimelineChapter[]
): TimelineChapter | null {
  if (
    typeof time !== 'number' ||
    Number.isNaN(time) ||
    !Array.isArray(chapters) ||
    chapters.length === 0
  ) {
    return null;
  }
  for (const ch of chapters) {
    if (time >= ch.startTime && time < ch.endTime) {
      return ch;
    }
  }
  const last = chapters[chapters.length - 1];
  if (time >= last.endTime) return last;
  if (time <= chapters[0].startTime) return chapters[0];
  return null;
}

export function getAniSkipChapterBadge(
  targetTime: number,
  duration: number,
  aniSkipResults?: AniSkipResult[]
): { label: string; color: string; borderColor: string; bgColor: string } {
  if (
    typeof targetTime === 'number' &&
    !Number.isNaN(targetTime) &&
    Number.isFinite(targetTime) &&
    Array.isArray(aniSkipResults) &&
    aniSkipResults.length > 0
  ) {
    for (const skip of aniSkipResults) {
      if (
        skip?.interval &&
        typeof skip.interval.startTime === 'number' &&
        typeof skip.interval.endTime === 'number'
      ) {
        let effEnd = skip.interval.endTime;
        if (
          (skip.skipType === 'ed' || skip.skipType === 'mixed-ed') &&
          duration > 0 &&
          duration - effEnd <= 5
        ) {
          effEnd = duration;
        }
        if (targetTime >= skip.interval.startTime && targetTime <= effEnd) {
          if (skip.skipType === 'op' || skip.skipType === 'mixed-op') {
            return {
              label: '[SIGLA INIZIALE]',
              color: '#FBBF24',
              borderColor: 'rgba(251, 191, 36, 0.45)',
              bgColor: 'rgba(251, 191, 36, 0.12)',
            };
          }
          if (skip.skipType === 'ed' || skip.skipType === 'mixed-ed') {
            return {
              label: '[SIGLA FINALE]',
              color: '#A78BFA',
              borderColor: 'rgba(167, 139, 250, 0.45)',
              bgColor: 'rgba(167, 139, 250, 0.12)',
            };
          }
          if (skip.skipType === 'recap') {
            return {
              label: '[RECAP]',
              color: '#38BDF8',
              borderColor: 'rgba(56, 189, 248, 0.45)',
              bgColor: 'rgba(56, 189, 248, 0.12)',
            };
          }
        }
      }
    }

    const endingSkip = aniSkipResults.find(
      (s) => s && (s.skipType === 'ed' || s.skipType === 'mixed-ed')
    );
    if (
      endingSkip?.interval &&
      typeof endingSkip.interval.endTime === 'number' &&
      targetTime > endingSkip.interval.endTime &&
      duration > 0 &&
      endingSkip.interval.endTime < duration - 5
    ) {
      return {
        label: '[POST-CREDITS]',
        color: '#34D399',
        borderColor: 'rgba(52, 211, 153, 0.45)',
        bgColor: 'rgba(52, 211, 153, 0.12)',
      };
    }
  }

  return {
    label: '[EPISODIO]',
    color: '#D1D5DB',
    borderColor: 'rgba(255, 255, 255, 0.18)',
    bgColor: 'rgba(255, 255, 255, 0.06)',
  };
}

export interface PlayerTimelineProps {
  duration: number;
  currentTime: number;
  primaryColor: string;
  onSeek: (targetTime: number) => void;
  thumbnail?: string;
  previewVideoUrl?: string;
  isLocalSource?: boolean;
  onScrubbingChange?: (isScrubbing: boolean) => void;
  aniSkipResults?: AniSkipResult[];
}

export const PlayerTimeline = React.memo<PlayerTimelineProps>(function PlayerTimeline({
  duration,
  currentTime,
  primaryColor,
  onSeek,
  thumbnail,
  previewVideoUrl,
  isLocalSource = false,
  onScrubbingChange,
  aniSkipResults,
}) {
  const trackRef = React.useRef<HTMLDivElement>(null);
  const previewVideoRef = React.useRef<HTMLVideoElement | null>(null);
  const previewCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const previewBufferCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const isPreviewSeekingRef = React.useRef(false);
  const pendingPreviewTimeRef = React.useRef<number | null>(null);
  const lastSeekedPreviewTimeRef = React.useRef<number | null>(null);
  const previewDebounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isDragging, setIsDragging] = React.useState(false);
  const [hoverInfo, setHoverInfo] = React.useState<{ time: number; ratio: number } | null>(null);
  const [hasActivatedPreview, setHasActivatedPreview] = React.useState(false);
  const [hasDecodedFrame, setHasDecodedFrame] = React.useState(false);
  const [thumbFailed, setThumbFailed] = React.useState(false);
  const scrubBaseTimeRef = React.useRef(currentTime);
  const lastThrottleRef = React.useRef(0);

  const chapters = React.useMemo(
    () => computeTimelineChapters(duration, aniSkipResults, primaryColor),
    [duration, aniSkipResults, primaryColor]
  );

  React.useEffect(() => {
    setThumbFailed(false);
  }, [thumbnail]);

  const clearPreviewTimers = React.useCallback(() => {
    if (previewDebounceRef.current) {
      clearTimeout(previewDebounceRef.current);
      previewDebounceRef.current = null;
    }
    if (previewTimeoutRef.current) {
      clearTimeout(previewTimeoutRef.current);
      previewTimeoutRef.current = null;
    }
  }, []);

  const performPreviewSeek = React.useCallback(
    (rawTime: number) => {
      if (!previewVideoUrl || duration <= 0) return;
      const video = previewVideoRef.current;
      if (!video || video.readyState < 1) {
        pendingPreviewTimeRef.current = rawTime;
        return;
      }

      const clamped = Math.max(0, Math.min(duration - 0.1, rawTime));
      const quantized = Math.round(clamped * 2) / 2;
      if (
        lastSeekedPreviewTimeRef.current !== null &&
        Math.abs(quantized - lastSeekedPreviewTimeRef.current) < 0.45
      ) {
        return;
      }

      if (isPreviewSeekingRef.current) {
        pendingPreviewTimeRef.current = quantized;
        return;
      }

      isPreviewSeekingRef.current = true;
      lastSeekedPreviewTimeRef.current = quantized;
      if (previewTimeoutRef.current) clearTimeout(previewTimeoutRef.current);
      previewTimeoutRef.current = setTimeout(() => {
        isPreviewSeekingRef.current = false;
        const queued = pendingPreviewTimeRef.current;
        pendingPreviewTimeRef.current = null;
        if (queued !== null) {
          performPreviewSeek(queued);
        }
      }, PREVIEW_SEEK_TIMEOUT_MS);

      try {
        video.currentTime = quantized;
      } catch {
        isPreviewSeekingRef.current = false;
        if (previewTimeoutRef.current) {
          clearTimeout(previewTimeoutRef.current);
          previewTimeoutRef.current = null;
        }
      }
    },
    [duration, previewVideoUrl]
  );

  const requestPreviewFrame = React.useCallback(
    (targetTime: number) => {
      if (!previewVideoUrl || duration <= 0) return;
      if (previewDebounceRef.current) {
        clearTimeout(previewDebounceRef.current);
      }
      const delayMs = isLocalSource ? 20 : 65;
      if (!isPreviewSeekingRef.current && delayMs <= 20) {
        performPreviewSeek(targetTime);
        return;
      }
      previewDebounceRef.current = setTimeout(() => {
        previewDebounceRef.current = null;
        performPreviewSeek(targetTime);
      }, delayMs);
    },
    [duration, isLocalSource, performPreviewSeek, previewVideoUrl]
  );

  const handlePreviewSeeked = React.useCallback(() => {
    if (previewTimeoutRef.current) {
      clearTimeout(previewTimeoutRef.current);
      previewTimeoutRef.current = null;
    }
    isPreviewSeekingRef.current = false;

    const video = previewVideoRef.current;
    if (video) {
      if (!previewBufferCanvasRef.current) {
        const buf = document.createElement('canvas');
        buf.width = PREVIEW_WIDTH;
        buf.height = PREVIEW_HEIGHT;
        previewBufferCanvasRef.current = buf;
      }
      const drawn = drawVideoFrameCover(video, previewBufferCanvasRef.current);
      if (drawn) {
        setHasDecodedFrame(true);
        const visibleCanvas = previewCanvasRef.current;
        if (visibleCanvas) {
          const ctx = visibleCanvas.getContext('2d');
          ctx?.drawImage(previewBufferCanvasRef.current, 0, 0, visibleCanvas.width, visibleCanvas.height);
        }
      }
    }

    const queued = pendingPreviewTimeRef.current;
    pendingPreviewTimeRef.current = null;
    if (queued !== null) {
      performPreviewSeek(queued);
    }
  }, [performPreviewSeek]);

  const handlePreviewLoadedMetadata = React.useCallback(() => {
    const queued = pendingPreviewTimeRef.current;
    pendingPreviewTimeRef.current = null;
    if (queued !== null) {
      performPreviewSeek(queued);
    }
  }, [performPreviewSeek]);

  // Reset preview decoder state whenever the playable source changes
  React.useEffect(() => {
    clearPreviewTimers();
    isPreviewSeekingRef.current = false;
    pendingPreviewTimeRef.current = null;
    lastSeekedPreviewTimeRef.current = null;
    setHasActivatedPreview(false);
    setHasDecodedFrame(false);

    if (previewBufferCanvasRef.current) {
      const ctx = previewBufferCanvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, previewBufferCanvasRef.current.width, previewBufferCanvasRef.current.height);
    }

    const video = previewVideoRef.current;
    return () => {
      clearPreviewTimers();
      if (video) {
        try {
          video.pause();
          video.removeAttribute('src');
          video.load();
        } catch {
          // ignore cleanup errors in non-media test environments
        }
      }
    };
  }, [clearPreviewTimers, previewVideoUrl]);

  // Blit cached preview frame immediately when preview bubble mounts on hover
  React.useEffect(() => {
    if (!hoverInfo || !hasDecodedFrame) return;
    const visibleCanvas = previewCanvasRef.current;
    const bufferCanvas = previewBufferCanvasRef.current;
    if (!visibleCanvas || !bufferCanvas) return;
    const ctx = visibleCanvas.getContext('2d');
    ctx?.drawImage(bufferCanvas, 0, 0, visibleCanvas.width, visibleCanvas.height);
  }, [hoverInfo !== null, hasDecodedFrame]); // eslint-disable-line react-hooks/exhaustive-deps

  const computeAtClientX = (clientX: number): { time: number; ratio: number } => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || duration <= 0) {
      return { time: currentTime, ratio: 0 };
    }
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return { time: ratio * duration, ratio };
  };

  const handlePointerEnter = (e: React.PointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    setHasActivatedPreview(true);
    const { time, ratio } = computeAtClientX(e.clientX);
    setHoverInfo({ time, ratio });
    requestPreviewFrame(time);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    setHasActivatedPreview(true);
    const { time, ratio } = computeAtClientX(e.clientX);
    scrubBaseTimeRef.current = currentTime;
    setIsDragging(true);
    setHoverInfo({ time, ratio });
    requestPreviewFrame(time);
    onScrubbingChange?.(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    onSeek(time);
    lastThrottleRef.current = Date.now();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    setHasActivatedPreview(true);
    const { time, ratio } = computeAtClientX(e.clientX);
    setHoverInfo({ time, ratio });
    requestPreviewFrame(time);

    if (isDragging) {
      const now = Date.now();
      if (now - lastThrottleRef.current >= 140) {
        lastThrottleRef.current = now;
        onSeek(time);
      }
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    const { time } = computeAtClientX(e.clientX);
    setIsDragging(false);
    onScrubbingChange?.(false);
    onSeek(time);
    const rect = trackRef.current?.getBoundingClientRect();
    const isInsideTrack =
      rect &&
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom;
    if (!isInsideTrack) {
      setHoverInfo(null);
      clearPreviewTimers();
    }
  };

  const activeTime = isDragging && hoverInfo ? hoverInfo.time : currentTime;
  const activeRatio =
    duration > 0 ? Math.max(0, Math.min(1, activeTime / duration)) : 0;
  const activeChapter = findChapterAtTime(activeTime, chapters);
  const thumbColor = activeChapter?.playedColor || primaryColor;

  const previewTarget = hoverInfo;
  const deltaInfo = previewTarget
    ? formatDeltaTime(previewTarget.time - (isDragging ? scrubBaseTimeRef.current : currentTime))
    : null;
  const previewChapterBadge = previewTarget
    ? getAniSkipChapterBadge(previewTarget.time, duration, aniSkipResults)
    : null;

  const barHeight = isDragging || hoverInfo ? 7 : 5;
  const showFallbackThumb = Boolean(thumbnail && !thumbFailed);

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label="TIMELINE VIDEO"
      aria-valuemin={0}
      aria-valuemax={Math.max(0, Math.round(duration))}
      aria-valuenow={Math.round(activeTime)}
      className={styles.timelineWrapper}
      onPointerEnter={handlePointerEnter}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onPointerLeave={() => {
        if (!isDragging) {
          setHoverInfo(null);
          clearPreviewTimers();
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          onSeek(Math.max(0, currentTime - 10));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          onSeek(Math.min(duration, currentTime + 10));
        }
      }}
    >
      {previewVideoUrl && hasActivatedPreview && (
        <video
          ref={previewVideoRef}
          src={previewVideoUrl}
          muted
          playsInline
          preload="metadata"
          aria-hidden="true"
          tabIndex={-1}
          className={styles.hiddenPreviewVideo}
          onLoadedMetadata={handlePreviewLoadedMetadata}
          onSeeked={handlePreviewSeeked}
        />
      )}

      {previewTarget && duration > 0 && (
        <div
          className={styles.previewBubble}
          data-testid="timeline-preview-bubble"
          style={{
            left: `clamp(92px, ${previewTarget.ratio * 100}%, calc(100% - 92px))`,
          }}
        >
          <div className={styles.previewFrameBox}>
            {showFallbackThumb && (
              <img
                src={thumbnail}
                alt=""
                className={styles.previewImg}
                onError={() => setThumbFailed(true)}
              />
            )}
            {!showFallbackThumb && !hasDecodedFrame && (
              <span className={styles.previewPlaceholder} aria-hidden="true">
                <Film size={20} />
              </span>
            )}
            <canvas
              ref={previewCanvasRef}
              width={PREVIEW_WIDTH}
              height={PREVIEW_HEIGHT}
              className={styles.previewCanvas}
              style={{ opacity: hasDecodedFrame ? 1 : 0 }}
            />
          </div>
          <div className={styles.previewTimeRow}>
            <span>{formatTime(previewTarget.time)}</span>
            {deltaInfo && (
              <span style={{ color: deltaInfo.color, fontSize: 11 }}>
                {deltaInfo.text}
              </span>
            )}
          </div>
          {previewChapterBadge && (
            <span
              className={styles.previewBadge}
              style={{
                color: previewChapterBadge.color,
                borderColor: previewChapterBadge.borderColor,
                background: previewChapterBadge.bgColor,
              }}
            >
              {previewChapterBadge.label}
            </span>
          )}
        </div>
      )}

      {chapters.length > 0 ? (
        <div className={styles.timelineSegmentsRow}>
          {chapters.map((ch) => {
            const segLen = Math.max(0.001, ch.endTime - ch.startTime);
            const filledRatio =
              activeTime <= ch.startTime
                ? 0
                : activeTime >= ch.endTime
                  ? 1
                  : (activeTime - ch.startTime) / segLen;

            return (
              <div
                key={ch.id}
                className={styles.timelineSegment}
                style={{
                  flexGrow: ch.flex,
                  height: barHeight,
                  background: ch.unplayedColor,
                }}
              >
                <div
                  className={styles.timelineFill}
                  style={{
                    width: `${filledRatio * 100}%`,
                    background: ch.playedColor,
                  }}
                />
              </div>
            );
          })}
        </div>
      ) : (
        <div
          className={styles.timelineContinuousTrack}
          style={{ height: barHeight }}
        >
          <div
            className={styles.timelineFill}
            style={{
              width: `${activeRatio * 100}%`,
              background: primaryColor,
            }}
          />
        </div>
      )}

      <div
        className={styles.timelineThumb}
        style={{
          left: `${activeRatio * 100}%`,
          background: thumbColor,
          transform: `translate(-50%, -50%) scale(${isDragging || hoverInfo ? 1.25 : 1})`,
        }}
      />
    </div>
  );
});

export const PlayerTimeDisplay = React.memo(function PlayerTimeDisplay({
  currentTime,
  duration,
}: {
  currentTime: number;
  duration: number;
}) {
  return (
    <span className={styles.timeText}>
      {formatTime(currentTime)} / {formatTime(duration)}
    </span>
  );
});
