import React from 'react';
import {
  CheckCircle2,
  CloudUpload,
  Edit3,
  Film,
  GitBranch,
  Link2,
  Loader2,
  Star,
} from 'lucide-react';
import type { MalAnimeListEntry, MalSyncProposal } from '@/services/mal';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './mal.module.css';

export interface MalAnimeCardProps {
  entry: MalAnimeListEntry;
  mappedAnimeId?: string | null;
  mappedAudio?: 'sub' | 'ita';
  pendingProposal?: MalSyncProposal;
  isResolving?: boolean;
  onPress: (entry: MalAnimeListEntry) => void;
  onRemapPress: (entry: MalAnimeListEntry) => void;
  onEditPress?: (entry: MalAnimeListEntry) => void;
}

export const MalAnimeCard: React.FC<MalAnimeCardProps> = React.memo(function MalAnimeCard({
  entry,
  mappedAnimeId,
  mappedAudio,
  pendingProposal,
  isResolving = false,
  onPress,
  onRemapPress,
  onEditPress,
}) {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);
  const posterUri = entry.mainPicture?.large || entry.mainPicture?.medium;

  const totalLabel = entry.numEpisodes > 0 ? String(entry.numEpisodes) : '?';
  const epLabel = `EP. ${entry.watchedEpisodes} / ${totalLabel}`;

  let syncHintText: string | null = null;
  if (pendingProposal) {
    if (pendingProposal.targetStatus === 'completed') {
      syncHintText = '→ COMPLETATO';
    } else if (pendingProposal.reason === 'promote_ptw') {
      syncHintText = `→ IN CORSO (${pendingProposal.targetEpisodes})`;
    } else {
      const diff = Math.max(0, pendingProposal.targetEpisodes - entry.watchedEpisodes);
      syncHintText = diff > 0 ? `+${diff} EP DA INVIARE` : 'DA SINCRONIZZARE';
    }
  }

  return (
    <div
      role="button"
      tabIndex={0}
      className={styles.card}
      style={{
        borderColor: pendingProposal ? theme.colors.primary : undefined,
      }}
      onClick={() => onPress(entry)}
      onContextMenu={(e) => {
        e.preventDefault();
        onRemapPress(entry);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPress(entry);
        }
      }}
      aria-label={`${entry.title}, ${epLabel}`}
      data-testid={`mal-card-${entry.malId}`}
    >
      <div className={styles.cardPosterBox}>
        {posterUri ? (
          <img
            src={posterUri}
            alt={entry.title}
            className={styles.cardPoster}
            loading="lazy"
          />
        ) : (
          <div className={styles.cardPosterFallback}>
            <Film size={20} aria-hidden="true" />
          </div>
        )}

        {isResolving && (
          <div className={styles.cardResolvingOverlay}>
            <Loader2 size={18} color={theme.colors.primary} className={styles.spin} />
          </div>
        )}
      </div>

      <div className={styles.cardBody}>
        <h3 className={styles.cardTitle}>{entry.title}</h3>

        <div className={styles.cardMetaRow}>
          <span className={styles.metaChip}>{epLabel}</span>

          {entry.score > 0 && (
            <span className={styles.metaChip}>
              <Star size={11} color="#FBBF24" fill="#FBBF24" aria-hidden="true" />
              <span>{entry.score}</span>
            </span>
          )}

          {entry.mediaType && (
            <span className={styles.metaChip} style={{ color: 'var(--kuro-text-muted)' }}>
              {entry.mediaType}
            </span>
          )}
        </div>

        <div className={styles.cardMetaRow}>
          {syncHintText && (
            <span
              className={styles.metaChip}
              style={{
                backgroundColor: theme.colors.primary,
                borderColor: theme.colors.primary,
                color: primaryContrast,
              }}
            >
              <CloudUpload size={11} aria-hidden="true" />
              <span>{syncHintText}</span>
            </span>
          )}

          {mappedAnimeId ? (
            <span
              className={styles.metaChip}
              style={{
                backgroundColor: 'rgba(16, 185, 129, 0.12)',
                borderColor: '#10B981',
                color: '#10B981',
              }}
            >
              <CheckCircle2 size={11} aria-hidden="true" />
              <span>{mappedAudio ? `PRONTO • ${mappedAudio.toUpperCase()}` : 'PRONTO'}</span>
            </span>
          ) : (
            <span className={styles.metaChip} style={{ color: 'var(--kuro-text-muted)' }}>
              <Link2 size={11} aria-hidden="true" />
              <span>CLICCA PER ANIMEWORLD</span>
            </span>
          )}
        </div>
      </div>

      <div className={styles.cardActions}>
        <button
          type="button"
          className={styles.cardActionBtn}
          title="ASSOCIA SCHEDA ANIMEWORLD"
          aria-label={`ASSOCIA ANIMEWORLD PER ${entry.title}`}
          onClick={(e) => {
            e.stopPropagation();
            onRemapPress(entry);
          }}
        >
          <GitBranch size={16} />
        </button>

        {onEditPress && (
          <button
            type="button"
            className={styles.cardActionBtn}
            title="MODIFICA STATO MAL"
            aria-label={`MODIFICA STATO MAL PER ${entry.title}`}
            onClick={(e) => {
              e.stopPropagation();
              onEditPress(entry);
            }}
          >
            <Edit3 size={16} />
          </button>
        )}
      </div>
    </div>
  );
});
