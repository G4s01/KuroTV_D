import React from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  MessageSquare,
  RefreshCw,
  X,
} from 'lucide-react';
import { useAnimeComments } from '@/services/queries';
import { openExternalUrl } from '@/services/tauri/platform';
import { useTheme } from '@/theme';
import type {
  AnimeCommentInfo,
  CommentScope,
  CommentSortOrder,
  Episode,
} from '@/types';
import {
  extractCommentAuthors,
  filterAndSortComments,
  matchesAuthorFilter,
  type CommentAuthorFilter,
} from './comment-filters';
import { CommentCard } from './CommentCard';
import { CommentsToolbar } from './CommentsToolbar';
import styles from './comments.module.css';

export interface CommentsDrawerProps {
  isVisible: boolean;
  onClose: () => void;
  animeId: string;
  animeTitle: string;
  animeCommentInfo?: AnimeCommentInfo | null;
  initialScope?: CommentScope;
  episode?: Episode | null;
  episodes?: Episode[];
  onSelectEpisode?: (episode: Episode) => void;
}

export const CommentsDrawer: React.FC<CommentsDrawerProps> = ({
  isVisible,
  onClose,
  animeId,
  animeTitle,
  animeCommentInfo,
  initialScope = 'anime',
  episode,
  episodes = [],
  onSelectEpisode,
}) => {
  const { theme } = useTheme();
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const listScrollRef = React.useRef<HTMLDivElement>(null);
  const pointerDownOutsideRef = React.useRef(false);

  const hasEpisodeScope = Boolean(episode);
  const [scope, setScope] = React.useState<CommentScope>(
    initialScope === 'episode' && hasEpisodeScope ? 'episode' : 'anime'
  );
  const [searchDraft, setSearchDraft] = React.useState('');
  const [appliedSearch, setAppliedSearch] = React.useState('');
  const [authorFilter, setAuthorFilter] =
    React.useState<CommentAuthorFilter | null>(null);
  const [sortOrder, setSortOrder] = React.useState<CommentSortOrder>('newest');

  // Reset filters when switching to a different anime
  React.useEffect(() => {
    setSearchDraft('');
    setAppliedSearch('');
    setAuthorFilter(null);
    setSortOrder('newest');
  }, [animeId]);

  const prevVisibleRef = React.useRef(false);

  // Align active scope only when opening the drawer or switching anime
  React.useEffect(() => {
    const justOpened = isVisible && !prevVisibleRef.current;
    prevVisibleRef.current = isVisible;
    if (justOpened) {
      setScope(initialScope === 'episode' && episode ? 'episode' : 'anime');
    }
  }, [isVisible, initialScope, episode]);

  React.useEffect(() => {
    if (!isVisible) return;
    setScope(initialScope === 'episode' && episode ? 'episode' : 'anime');
  }, [animeId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync native modal <dialog> open/close lifecycle
  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isVisible) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', 'true');
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [isVisible]);

  const effectiveScope: CommentScope =
    scope === 'episode' && episode ? 'episode' : 'anime';

  const {
    data: comments = [],
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useAnimeComments({
    animeId,
    scope: effectiveScope,
    episodeNumber: episode?.number ?? null,
    episodeCommentId: episode?.commentId ?? null,
    commentInfo: animeCommentInfo ?? null,
    enabled: isVisible,
  });

  const authors = React.useMemo(
    () => extractCommentAuthors(comments),
    [comments]
  );

  const filteredComments = React.useMemo(
    () =>
      filterAndSortComments(comments, {
        searchQuery: appliedSearch,
        authorFilter,
        sortOrder,
      }),
    [comments, appliedSearch, authorFilter, sortOrder]
  );

  const rowVirtualizer = useVirtualizer({
    count: filteredComments.length,
    getScrollElement: () => listScrollRef.current,
    estimateSize: () => 126,
    overscan: 6,
  });

  React.useEffect(() => {
    if (listScrollRef.current) {
      listScrollRef.current.scrollTop = 0;
    }
    rowVirtualizer.measure();
  }, [
    effectiveScope,
    episode?.number,
    appliedSearch,
    authorFilter,
    sortOrder,
    comments.length,
    rowVirtualizer,
  ]);

  const episodeIdx = React.useMemo(() => {
    if (!episode || episodes.length === 0) return -1;
    return episodes.findIndex(
      (ep) => ep.id === episode.id || ep.number === episode.number
    );
  }, [episode, episodes]);

  const prevEp =
    episodeIdx > 0 ? episodes[episodeIdx - 1] : undefined;
  const nextEp =
    episodeIdx >= 0 && episodeIdx < episodes.length - 1
      ? episodes[episodeIdx + 1]
      : undefined;

  const externalTargetUrl =
    effectiveScope === 'episode' && episode?.referer
      ? episode.referer
      : animeCommentInfo?.referer;

  if (!isVisible) return null;

  const hasActiveFilters = Boolean(appliedSearch.trim() || authorFilter);
  const virtualItems = rowVirtualizer.getVirtualItems();

  const handleSearchDraftChange = (val: string) => {
    setSearchDraft(val);
    if (val === '' && appliedSearch !== '') {
      setAppliedSearch('');
    }
  };

  const handleSubmitSearch = () => {
    setAppliedSearch(searchDraft.trim());
  };

  const handleClearSearch = () => {
    setSearchDraft('');
    setAppliedSearch('');
  };

  const handleResetAllFilters = () => {
    setSearchDraft('');
    setAppliedSearch('');
    setAuthorFilter(null);
  };

  const isOutsideDialog = (clientX: number, clientY: number): boolean => {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const rect = dialog.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    return (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    );
  };

  const dialogProps = {
    closedby: 'any',
  } as React.DialogHTMLAttributes<HTMLDialogElement>;

  return (
    <dialog
      ref={dialogRef}
      {...dialogProps}
      className={styles.drawerDialog}
      aria-labelledby="comments-drawer-title"
      data-testid="comments-drawer"
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
        }
      }}
      onPointerDown={(e) => {
        pointerDownOutsideRef.current = isOutsideDialog(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (
          pointerDownOutsideRef.current &&
          isOutsideDialog(e.clientX, e.clientY)
        ) {
          onClose();
        }
        pointerDownOutsideRef.current = false;
      }}
      onClick={(e) => {
        e.stopPropagation();
      }}
    >
      <header className={styles.header}>
        <div className={styles.headerTitleWrap}>
          <MessageSquare
            size={18}
            color={theme.colors.primary}
            aria-hidden="true"
          />
          <div className={styles.headerTextGroup}>
            <div className={styles.headerTopLine}>
              <h2 id="comments-drawer-title" className={styles.headerTitle}>
                COMMENTI
              </h2>
              <span className={styles.readOnlyBadge}>SOLA LETTURA</span>
            </div>
            <span className={styles.headerSubtitle}>
              {animeTitle.toUpperCase()}
              {effectiveScope === 'episode' && episode
                ? ` • EP. ${episode.number}`
                : ' • SERIE'}
            </span>
          </div>
        </div>

        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-label="AGGIORNA COMMENTI"
            title="AGGIORNA COMMENTI"
            data-testid="comments-refresh-btn"
          >
            <RefreshCw
              size={15}
              className={isFetching ? styles.spin : undefined}
              aria-hidden="true"
            />
          </button>

          {externalTargetUrl && (
            <button
              type="button"
              className={styles.iconBtn}
              onClick={() => void openExternalUrl(externalTargetUrl)}
              aria-label="APRI SU ANIMEWORLD"
              title="APRI SU ANIMEWORLD"
              data-testid="comments-open-external-btn"
            >
              <ExternalLink size={15} aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            className={styles.iconBtn}
            onClick={onClose}
            autoFocus
            aria-label="CHIUDI COMMENTI"
            title="CHIUDI (ESC)"
            data-testid="comments-close-btn"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      <CommentsToolbar
        scope={effectiveScope}
        hasEpisodeScope={hasEpisodeScope}
        episodeNumber={episode?.number}
        canSwitchPrevEpisode={Boolean(prevEp && onSelectEpisode)}
        canSwitchNextEpisode={Boolean(nextEp && onSelectEpisode)}
        onScopeChange={setScope}
        onPrevEpisode={
          prevEp && onSelectEpisode ? () => onSelectEpisode(prevEp) : undefined
        }
        onNextEpisode={
          nextEp && onSelectEpisode ? () => onSelectEpisode(nextEp) : undefined
        }
        searchDraft={searchDraft}
        appliedSearch={appliedSearch}
        onSearchDraftChange={handleSearchDraftChange}
        onSubmitSearch={handleSubmitSearch}
        onClearSearch={handleClearSearch}
        authors={authors}
        authorFilter={authorFilter}
        onAuthorFilterChange={setAuthorFilter}
        sortOrder={sortOrder}
        onToggleSort={() =>
          setSortOrder((prev) => (prev === 'newest' ? 'oldest' : 'newest'))
        }
        totalCount={comments.length}
        filteredCount={filteredComments.length}
        onResetAllFilters={handleResetAllFilters}
      />

      <div ref={listScrollRef} className={styles.listArea}>
        {isLoading ? (
          <div className={styles.stateBox} role="status" aria-live="polite">
            <Loader2
              size={26}
              className={styles.spin}
              color={theme.colors.primary}
              aria-hidden="true"
            />
            <span className={styles.stateTitle}>CARICAMENTO COMMENTI...</span>
          </div>
        ) : isError ? (
          <div className={styles.stateBox} role="alert">
            <AlertTriangle
              size={26}
              color={theme.colors.error}
              aria-hidden="true"
            />
            <span className={styles.stateTitle}>
              IMPOSSIBILE CARICARE I COMMENTI
            </span>
            <p className={styles.stateText}>
              {error instanceof Error
                ? error.message
                : 'Errore di rete durante il recupero dei commenti.'}
            </p>
            <button
              type="button"
              className={styles.stateActionBtn}
              onClick={() => void refetch()}
            >
              <RefreshCw size={13} aria-hidden="true" />
              <span>RIPROVA</span>
            </button>
          </div>
        ) : comments.length === 0 ? (
          <div className={styles.stateBox}>
            <MessageSquare
              size={28}
              className={styles.stateMutedIcon}
              aria-hidden="true"
            />
            <span className={styles.stateTitle}>
              NESSUN COMMENTO PRESENTE
            </span>
            <p className={styles.stateText}>
              {effectiveScope === 'episode' && episode
                ? `Non ci sono ancora commenti per l'episodio ${episode.number}.`
                : 'Non ci sono ancora commenti per questa serie.'}
            </p>
          </div>
        ) : filteredComments.length === 0 ? (
          <div className={styles.stateBox}>
            <MessageSquare
              size={26}
              className={styles.stateMutedIcon}
              aria-hidden="true"
            />
            <span className={styles.stateTitle}>
              NESSUN RISULTATO PER I FILTRI ATTIVI
            </span>
            <p className={styles.stateText}>
              Prova a cambiare parola chiave o rimuovere il filtro utente.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                className={styles.stateActionBtn}
                onClick={handleResetAllFilters}
              >
                AZZERA FILTRI
              </button>
            )}
          </div>
        ) : virtualItems.length > 0 ? (
          <div
            className={styles.virtualListInner}
            style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
          >
            {virtualItems.map((vItem) => {
              const comment = filteredComments[vItem.index];
              if (!comment) return null;
              return (
                <div
                  key={comment.id}
                  data-index={vItem.index}
                  ref={rowVirtualizer.measureElement}
                  className={styles.virtualRow}
                  style={{ transform: `translateY(${vItem.start}px)` }}
                >
                  <CommentCard
                    comment={comment}
                    searchQuery={appliedSearch}
                    isAuthorFiltered={Boolean(
                      authorFilter && matchesAuthorFilter(comment, authorFilter)
                    )}
                    onFilterAuthor={(next) => setAuthorFilter(next)}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className={styles.fallbackList}>
            {filteredComments.map((comment) => (
              <CommentCard
                key={comment.id}
                comment={comment}
                searchQuery={appliedSearch}
                isAuthorFiltered={Boolean(
                  authorFilter && matchesAuthorFilter(comment, authorFilter)
                )}
                onFilterAuthor={(next) => setAuthorFilter(next)}
              />
            ))}
          </div>
        )}
      </div>
    </dialog>
  );
};
