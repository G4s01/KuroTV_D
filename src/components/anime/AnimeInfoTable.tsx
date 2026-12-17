import React from 'react';
import anilistIcon from '@/assets/icons/anilist.svg';
import myanimelistIcon from '@/assets/icons/myanimelist.svg';
import youtubeIcon from '@/assets/icons/youtube.svg';
import { openExternalUrl } from '@/services/tauri/platform';
import type { AnimeDetail } from '@/types';
import styles from './anime.module.css';

export interface AnimeInfoTableProps {
  anime: AnimeDetail;
}

export const AnimeInfoTable: React.FC<AnimeInfoTableProps> = ({ anime }) => {
  const trailerHref = anime.trailerUrl || anime.trailer;
  const malHref =
    anime.myanimelistLink ||
    (anime.malId ? `https://myanimelist.net/anime/${anime.malId}` : undefined);
  const anilistHref =
    anime.anilistLink ||
    (anime.anilistId
      ? `https://anilist.co/anime/${anime.anilistId}`
      : undefined);

  const infoEntries: Array<{ label: string; value: string }> = [
    {
      label: 'AUDIO',
      value: (anime.audio || anime.subOrDub || 'SUB ITA').toUpperCase(),
    },
    {
      label: 'STATO',
      value: String(anime.state || anime.status || 'SCONOSCIUTO').toUpperCase(),
    },
    {
      label: 'USCITA',
      value: String(anime.releaseDate || anime.releaseYear || 'N/D').toUpperCase(),
    },
    {
      label: 'DURATA',
      value: String(anime.duration || '24 MIN').toUpperCase(),
    },
    {
      label: 'STUDIO',
      value: String(
        anime.studio || anime.studios?.join(', ') || 'N/D'
      ).toUpperCase(),
    },
    {
      label: 'EPISODI',
      value: String(
        anime.totalEpisodes || anime.episodes.length || 'N/D'
      ).toUpperCase(),
    },
    {
      label: 'VOTO',
      value:
        typeof anime.score === 'number' && anime.score > 0
          ? `${anime.score.toFixed(2)} / 10`
          : String(anime.rating || 'N/D').toUpperCase(),
    },
    {
      label: 'TIPO',
      value: String(anime.type || anime.category || 'ANIME').toUpperCase(),
    },
  ];

  const hasLinks = Boolean(trailerHref || malHref || anilistHref);

  return (
    <div className={styles.infoCard}>
      <div className={styles.infoGrid}>
        {infoEntries.map((entry) => (
          <div key={entry.label} className={styles.infoCell}>
            <span className={styles.infoLabel}>{entry.label}</span>
            <span className={styles.infoValue} title={entry.value}>
              {entry.value}
            </span>
          </div>
        ))}
      </div>

      {hasLinks && (
        <div className={styles.linksRow}>
          {trailerHref && (
            <button
              type="button"
              className={styles.externalLinkBtn}
              onClick={() => void openExternalUrl(trailerHref)}
            >
              <img
                src={youtubeIcon}
                alt=""
                className={styles.externalLinkIcon}
                aria-hidden="true"
              />
              <span>TRAILER</span>
            </button>
          )}
          {malHref && (
            <button
              type="button"
              className={styles.externalLinkBtn}
              onClick={() => void openExternalUrl(malHref)}
            >
              <img
                src={myanimelistIcon}
                alt=""
                className={styles.externalLinkIcon}
                aria-hidden="true"
              />
              <span>MAL</span>
            </button>
          )}
          {anilistHref && (
            <button
              type="button"
              className={styles.externalLinkBtn}
              onClick={() => void openExternalUrl(anilistHref)}
            >
              <img
                src={anilistIcon}
                alt=""
                className={styles.externalLinkIcon}
                aria-hidden="true"
              />
              <span>ANILIST</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
