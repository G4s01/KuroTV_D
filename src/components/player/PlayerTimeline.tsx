import React from 'react';
import type { AniSkipResult } from '@/types';
import styles from './player.module.css';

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
  onScrubbingChange?: (isScrubbing: boolean) => void;
  aniSkipResults?: AniSkipResult[];
}

export const PlayerTimeline = React.memo<PlayerTimelineProps>(function PlayerTimeline({
  duration,
  currentTime,
  primaryColor,
  onSeek,
  thumbnail,
  onScrubbingChange,
  aniSkipResults,
}) {
  const trackRef = React.useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const [hoverInfo, setHoverInfo] = React.useState<{ time: number; ratio: number } | null>(null);
  const scrubBaseTimeRef = React.useRef(currentTime);
  const lastThrottleRef = React.useRef(0);

  const chapters = React.useMemo(
    () => computeTimelineChapters(duration, aniSkipResults, primaryColor),
    [duration, aniSkipResults, primaryColor]
  );

  const computeAtClientX = (clientX: number): { time: number; ratio: number } => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || duration <= 0) {
      return { time: currentTime, ratio: 0 };
    }
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return { time: ratio * duration, ratio };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const { time, ratio } = computeAtClientX(e.clientX);
    scrubBaseTimeRef.current = currentTime;
    setIsDragging(true);
    setHoverInfo({ time, ratio });
    onScrubbingChange?.(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    onSeek(time);
    lastThrottleRef.current = Date.now();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    const { time, ratio } = computeAtClientX(e.clientX);
    setHoverInfo({ time, ratio });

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
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onPointerLeave={() => {
        if (!isDragging) setHoverInfo(null);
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
      {previewTarget && duration > 0 && (
        <div
          className={styles.previewBubble}
          style={{
            left: `clamp(78px, ${previewTarget.ratio * 100}%, calc(100% - 78px))`,
          }}
        >
          {thumbnail && (
            <img src={thumbnail} alt="" className={styles.previewImg} />
          )}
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
