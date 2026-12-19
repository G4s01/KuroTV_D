import React from 'react';
import {
  ListVideo,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AniSkipResult } from '@/types';
import { PlayerTimeDisplay, PlayerTimeline } from './PlayerTimeline';
import styles from './player.module.css';

export interface PlayerFooterProps {
  currentTime: number;
  duration: number;
  volumePercent: number;
  isMuted: boolean;
  playbackSpeed: number;
  isFullscreen: boolean;
  primaryColor: string;
  thumbnail?: string;
  previewVideoUrl?: string;
  isLocalSource?: boolean;
  aniSkipResults?: AniSkipResult[];
  onSeek: (targetTime: number) => void;
  onVolumeChange: (volumePercent: number) => void;
  onToggleMute: () => void;
  onCycleSpeed: () => void;
  onOpenOptions: () => void;
  onToggleFullscreen: () => void;
  onOpenEpisodes?: () => void;
  onScrubbingChange?: (isScrubbing: boolean) => void;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}

export const PlayerFooter = React.memo<PlayerFooterProps>(function PlayerFooter({
  currentTime,
  duration,
  volumePercent,
  isMuted,
  playbackSpeed,
  isFullscreen,
  primaryColor,
  thumbnail,
  previewVideoUrl,
  isLocalSource,
  aniSkipResults,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onCycleSpeed,
  onOpenOptions,
  onToggleFullscreen,
  onOpenEpisodes,
  onScrubbingChange,
  onPointerEnter,
  onPointerLeave,
}) {
  const effectiveVolume = isMuted ? 0 : volumePercent;

  return (
    <footer
      className={styles.osdFooter}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <PlayerTimeline
        duration={duration}
        currentTime={currentTime}
        primaryColor={primaryColor}
        onSeek={onSeek}
        thumbnail={thumbnail}
        previewVideoUrl={previewVideoUrl}
        isLocalSource={isLocalSource}
        onScrubbingChange={onScrubbingChange}
        aniSkipResults={aniSkipResults}
      />

      <div className={styles.footerControls}>
        <div className={styles.footerLeft}>
          <PlayerTimeDisplay currentTime={currentTime} duration={duration} />

          <div className={styles.volumeGroup}>
            <button
              type="button"
              className={styles.osdCircleBtn}
              style={{ width: 34, height: 34 }}
              onClick={onToggleMute}
              aria-label={isMuted || volumePercent === 0 ? 'RIATTIVA AUDIO' : 'MUTO'}
              title="MUTO (M)"
            >
              {isMuted || volumePercent === 0 ? (
                <VolumeX size={16} aria-hidden="true" />
              ) : (
                <Volume2 size={16} aria-hidden="true" />
              )}
            </button>

            <input
              type="range"
              min={0}
              max={100}
              value={effectiveVolume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              className={styles.volumeSlider}
              aria-label="VOLUME PLAYER"
            />
          </div>
        </div>

        <div className={styles.footerRight}>
          {onOpenEpisodes && (
            <button
              type="button"
              className={styles.osdCircleBtn}
              style={{ width: 36, height: 36 }}
              onClick={onOpenEpisodes}
              aria-label="LISTA EPISODI"
              title="LISTA EPISODI"
            >
              <ListVideo size={17} aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            className={styles.speedBtn}
            onClick={onCycleSpeed}
            onContextMenu={(e) => {
              e.preventDefault();
              onOpenOptions();
            }}
            aria-label={`VELOCITÀ ${playbackSpeed}X`}
            title="CLICCA PER CAMBIARE VELOCITÀ • CLICK DESTRO PER OPZIONI"
          >
            {playbackSpeed}X
          </button>

          <button
            type="button"
            className={styles.osdCircleBtn}
            style={{ width: 36, height: 36 }}
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'ESCI DA SCHERMO INTERO' : 'SCHERMO INTERO'}
            title="SCHERMO INTERO (F / DOPPIO CLICK)"
          >
            {isFullscreen ? (
              <Minimize2 size={16} aria-hidden="true" />
            ) : (
              <Maximize2 size={16} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </footer>
  );
});
