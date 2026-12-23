import React from 'react';
import type { AnimeDetail } from '@/types';
import styles from './anime.module.css';

export interface AnimeInfoTableProps {
  anime: AnimeDetail;
}

export const AnimeInfoTable: React.FC<AnimeInfoTableProps> = ({ anime }) => {
  const genresValue =
    anime.genres && anime.genres.length > 0
      ? anime.genres.map((genre) => genre.toUpperCase()).join(', ')
      : 'N/D';

  const infoEntries: Array<{ label: string; value: string; wrap?: boolean }> = [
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
      label: 'GENERI',
      value: genresValue,
      wrap: true,
    },
  ];

  return (
    <div className={styles.infoCard} data-testid="anime-info-table">
      <div className={styles.infoGrid}>
        {infoEntries.map((entry) => (
          <div key={entry.label} className={styles.infoCell}>
            <span className={styles.infoLabel}>{entry.label}</span>
            <span
              className={`${styles.infoValue} ${
                entry.wrap ? styles.infoValueWrap : ''
              }`}
              title={entry.value}
            >
              {entry.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
