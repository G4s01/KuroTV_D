import React from 'react';
import { useTheme } from '@/theme';
import styles from './anime.module.css';

export interface AnimeSynopsisProps {
  synopsis?: string;
}

export const AnimeSynopsis: React.FC<AnimeSynopsisProps> = ({ synopsis }) => {
  const { theme } = useTheme();
  const [expanded, setExpanded] = React.useState(false);
  const text = synopsis?.trim();

  if (!text) return null;

  const isLong = text.length > 210;

  return (
    <div className={styles.sectionCard}>
      <h2 className={styles.sectionHeading}>TRAMA</h2>
      <p
        className={`${styles.synopsisText} ${
          isLong && !expanded ? styles.synopsisClamped : ''
        }`}
      >
        {text}
      </p>
      {isLong && (
        <button
          type="button"
          className={styles.toggleSynopsisBtn}
          style={{ color: theme.colors.primary }}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? 'MOSTRA MENO' : 'LEGGI TUTTO'}
        </button>
      )}
    </div>
  );
};
