import React from 'react';
import { Crown } from 'lucide-react';
import type { AnimeComment } from '@/types';
import {
  splitHighlightMatches,
  type CommentAuthorFilter,
} from './comment-filters';
import styles from './comments.module.css';

export interface CommentCardProps {
  comment: AnimeComment;
  searchQuery: string;
  isAuthorFiltered: boolean;
  onFilterAuthor: (author: CommentAuthorFilter) => void;
}

function renderHighlighted(text: string, query: string): React.ReactNode {
  if (!query.trim()) return text;
  const parts = splitHighlightMatches(text, query);
  return parts.map((part, idx) =>
    part.isMatch ? (
      <mark key={idx} className={styles.highlightMark}>
        {part.text}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part.text}</React.Fragment>
    )
  );
}

export const CommentCard: React.FC<CommentCardProps> = React.memo(
  function CommentCard({
    comment,
    searchQuery,
    isAuthorFiltered,
    onFilterAuthor,
  }) {
    const [avatarFailed, setAvatarFailed] = React.useState(false);

    React.useEffect(() => {
      setAvatarFailed(false);
    }, [comment.avatarUrl]);

    const initial =
      (comment.authorName.trim().charAt(0) || '?').toUpperCase();

    return (
      <article
        className={`${styles.commentCard} ${
          isAuthorFiltered ? styles.commentCardActiveAuthor : ''
        }`}
        data-testid={`comment-card-${comment.id}`}
      >
        <div className={styles.commentHead}>
          <div className={styles.avatarWrap} aria-hidden="true">
            {comment.avatarUrl && !avatarFailed ? (
              <img
                src={comment.avatarUrl}
                alt=""
                className={styles.avatarImg}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              <span className={styles.avatarFallback}>{initial}</span>
            )}
          </div>

          <div className={styles.commentMeta}>
            <div className={styles.authorRow}>
              <button
                type="button"
                className={styles.authorBtn}
                onClick={() =>
                  onFilterAuthor({
                    name: comment.authorName,
                    id: comment.authorId,
                  })
                }
                title={`FILTRA PER ${comment.authorName.toUpperCase()}`}
                aria-label={`FILTRA COMMENTI DI ${comment.authorName.toUpperCase()}`}
              >
                {renderHighlighted(comment.authorName, searchQuery)}
              </button>

              {comment.isSupporter && (
                <span
                  className={styles.supporterBadge}
                  title={comment.supporterLabel || 'SUPPORTER'}
                >
                  <Crown size={11} aria-hidden="true" />
                  <span>SUPPORTER</span>
                </span>
              )}
            </div>

            {comment.dateText && (
              <time className={styles.commentDate}>{comment.dateText}</time>
            )}
          </div>
        </div>

        <p className={`${styles.commentBody} kuro-raw-text`}>
          {comment.segments.map((seg, idx) => {
            if (seg.type === 'mention') {
              const targetName =
                seg.username.trim().replace(/^@+/, '') || seg.username;
              return (
                <button
                  key={`${comment.id}-m-${idx}`}
                  type="button"
                  className={styles.mentionBtn}
                  onClick={() =>
                    onFilterAuthor({
                      name: targetName,
                      id: seg.userId,
                    })
                  }
                  title={`FILTRA PER ${seg.username.toUpperCase()}`}
                >
                  {renderHighlighted(seg.username, searchQuery)}
                </button>
              );
            }
            return (
              <React.Fragment key={`${comment.id}-t-${idx}`}>
                {renderHighlighted(seg.text, searchQuery)}
              </React.Fragment>
            );
          })}
        </p>
      </article>
    );
  }
);
