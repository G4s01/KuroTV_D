import React from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Info,
  MessageSquare,
  PictureInPicture2,
  SlidersHorizontal,
  Tv,
} from 'lucide-react';
import styles from './player.module.css';

export interface PlayerHeaderProps {
  animeTitle: string;
  episodeNumber: number;
  isOffline?: boolean;
  onBack: () => void;
  onStartPiP: () => void;
  onOpenOptions: () => void;
  onOpenInfo?: () => void;
  onOpenComments?: () => void;
  onOpenSeriesDetail?: () => void;
  onOpenExternalPlayer?: () => void;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}

export const PlayerHeader = React.memo<PlayerHeaderProps>(function PlayerHeader({
  animeTitle,
  episodeNumber,
  isOffline = false,
  onBack,
  onStartPiP,
  onOpenOptions,
  onOpenInfo,
  onOpenComments,
  onOpenSeriesDetail,
  onOpenExternalPlayer,
  onPointerEnter,
  onPointerLeave,
}) {
  return (
    <header
      className={styles.osdHeader}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <div className={styles.osdHeaderLeft}>
        <button
          type="button"
          className={styles.osdCircleBtn}
          onClick={onBack}
          aria-label="ESCI DAL PLAYER"
          title="ESCI DAL PLAYER (ESC)"
        >
          <ArrowLeft size={20} aria-hidden="true" />
        </button>

        <div className={styles.osdTitleWrap}>
          <h1 className={styles.osdTitle}>{animeTitle}</h1>
          <span className={styles.osdSubtitle}>
            EPISODIO {episodeNumber}
            {isOffline ? ' • LOCALE / OFFLINE' : ''}
          </span>
        </div>
      </div>

      <div className={styles.osdHeaderActions}>
        {onOpenSeriesDetail && (
          <button
            type="button"
            className={styles.osdDetailBtn}
            onClick={onOpenSeriesDetail}
            aria-label="VAI ALLA SCHEDA DETTAGLI SERIE"
            title="SCHEDA DETTAGLI SERIE"
          >
            <Tv size={15} aria-hidden="true" />
            <span>DETTAGLI</span>
          </button>
        )}

        {onOpenExternalPlayer && (
          <button
            type="button"
            className={styles.osdCircleBtn}
            onClick={onOpenExternalPlayer}
            aria-label="APRI IN PLAYER ESTERNO"
            title="APRI IN PLAYER ESTERNO (MPV / VLC)"
          >
            <ExternalLink size={18} aria-hidden="true" />
          </button>
        )}

        {onOpenComments && (
          <button
            type="button"
            className={styles.osdCircleBtn}
            onClick={onOpenComments}
            aria-label="COMMENTI EPISODIO E ANIME"
            title="COMMENTI (C)"
            data-testid="player-comments-btn"
          >
            <MessageSquare size={18} aria-hidden="true" />
          </button>
        )}

        {onOpenInfo && (
          <button
            type="button"
            className={styles.osdCircleBtn}
            onClick={onOpenInfo}
            aria-label="INFORMAZIONI EPISODIO E ANIME"
            title="INFORMAZIONI ANIME"
          >
            <Info size={18} aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          className={styles.osdCircleBtn}
          onClick={onStartPiP}
          aria-label="PICTURE IN PICTURE"
          title="PICTURE IN PICTURE"
        >
          <PictureInPicture2 size={18} aria-hidden="true" />
        </button>

        <button
          type="button"
          className={styles.osdCircleBtn}
          onClick={onOpenOptions}
          aria-label="OPZIONI RIPRODUZIONE E VELOCITÀ"
          title="OPZIONI E VELOCITÀ"
        >
          <SlidersHorizontal size={18} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
});
