import React from 'react';
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmModal } from '@/components/ConfirmModal';
import {
  MalClient,
  findEntryInMalListCache,
  getLocalCompletedEpisodesForAnime,
  parsePositiveTotalEpisodes,
  type MalAnimeListEntry,
  type MalEditableStatus,
} from '@/services/mal';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './mal.module.css';

export interface MalEntrySheetProps {
  isVisible: boolean;
  malId: number | null;
  animeId?: string;
  animeTitle: string;
  totalEpisodesHint?: number | string | null;
  thumbnail?: string;
  initialEntry?: MalAnimeListEntry | null;
  onClose: () => void;
  onUpdated?: (entry: MalAnimeListEntry | null) => void;
}

const STATUS_OPTIONS: Array<{ value: MalEditableStatus; label: string }> = [
  { value: 'watching', label: 'IN CORSO' },
  { value: 'plan_to_watch', label: 'DA GUARDARE' },
  { value: 'completed', label: 'COMPLETATI' },
  { value: 'on_hold', label: 'IN PAUSA' },
  { value: 'dropped', label: 'ABBANDONATO' },
];

export const MalEntrySheet: React.FC<MalEntrySheetProps> = ({
  isVisible,
  malId,
  animeId,
  animeTitle,
  totalEpisodesHint,
  thumbnail,
  initialEntry,
  onClose,
  onUpdated,
}) => {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  const [isLoadingDetails, setIsLoadingDetails] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [isRemoving, setIsRemoving] = React.useState(false);
  const [isConfirmRemoveVisible, setIsConfirmRemoveVisible] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [existsOnMal, setExistsOnMal] = React.useState(false);
  const [knownTotalEpisodes, setKnownTotalEpisodes] = React.useState<number>(0);
  const [mediaStatus, setMediaStatus] = React.useState<string | undefined>(undefined);
  const [status, setStatus] = React.useState<MalEditableStatus>('plan_to_watch');
  const [watchedEpisodes, setWatchedEpisodes] = React.useState<number>(0);
  const [score, setScore] = React.useState<number>(0);
  const [localCompletedCount, setLocalCompletedCount] = React.useState<number>(0);

  const initialEntryRef = React.useRef(initialEntry);
  initialEntryRef.current = initialEntry;
  const cachedMetadataRef = React.useRef<Partial<MalAnimeListEntry> | null>(null);

  React.useEffect(() => {
    if (!isVisible || !malId || malId <= 0) return;

    let cancelled = false;
    setErrorMsg(null);

    const freshLocalCompleted = animeId
      ? getLocalCompletedEpisodesForAnime(animeId, malId)
      : 0;
    setLocalCompletedCount(freshLocalCompleted);

    const cached = initialEntryRef.current || findEntryInMalListCache(malId);
    cachedMetadataRef.current = cached || null;
    const parsedHintTotal = parsePositiveTotalEpisodes(totalEpisodesHint) || 0;
    if (cached) {
      setExistsOnMal(true);
      setStatus(cached.status);
      setWatchedEpisodes(cached.watchedEpisodes);
      setScore(cached.score);
      setKnownTotalEpisodes(cached.numEpisodes > 0 ? cached.numEpisodes : parsedHintTotal);
      setMediaStatus(cached.mediaStatus);
    } else {
      setExistsOnMal(false);
      setStatus(freshLocalCompleted > 0 ? 'watching' : 'plan_to_watch');
      setWatchedEpisodes(freshLocalCompleted > 0 ? freshLocalCompleted : 0);
      setScore(0);
      setKnownTotalEpisodes(parsedHintTotal);
      setMediaStatus(undefined);
    }

    setIsLoadingDetails(true);
    MalClient.getAnimeUserStatus(malId)
      .then((details) => {
        if (cancelled) return;
        const resolvedTotal = details.numEpisodes > 0 ? details.numEpisodes : parsedHintTotal;
        setKnownTotalEpisodes(resolvedTotal);
        setMediaStatus(details.mediaStatus);
        cachedMetadataRef.current = {
          ...(cachedMetadataRef.current || {}),
          mainPicture: details.mainPicture || cachedMetadataRef.current?.mainPicture,
          alternativeTitles:
            details.alternativeTitles || cachedMetadataRef.current?.alternativeTitles,
          mediaType: details.mediaType || cachedMetadataRef.current?.mediaType,
          mean: details.mean ?? cachedMetadataRef.current?.mean,
        };
        if (details.listEntry) {
          setExistsOnMal(true);
          setStatus(details.listEntry.status);
          setWatchedEpisodes(details.listEntry.watchedEpisodes);
          setScore(details.listEntry.score);
        } else {
          setExistsOnMal(false);
        }
      })
      .catch(() => {
        // Keep cached / local preview safely offline
      })
      .finally(() => {
        if (!cancelled) setIsLoadingDetails(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isVisible, animeId, malId, totalEpisodesHint]);

  React.useEffect(() => {
    if (!isVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isConfirmRemoveVisible) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isVisible, isConfirmRemoveVisible, onClose]);

  const clampEp = React.useCallback(
    (val: number) => {
      const nonNeg = Math.max(0, Math.floor(val));
      return knownTotalEpisodes > 0 ? Math.min(knownTotalEpisodes, nonNeg) : nonNeg;
    },
    [knownTotalEpisodes]
  );

  const handleSelectStatus = (nextStatus: MalEditableStatus) => {
    setStatus(nextStatus);
    if (nextStatus === 'completed' && knownTotalEpisodes > 0) {
      setWatchedEpisodes(knownTotalEpisodes);
    }
  };

  const handleAlignFromApp = () => {
    if (localCompletedCount <= 0) return;
    const clamped = clampEp(localCompletedCount);
    setWatchedEpisodes(clamped);
    const isOngoing =
      mediaStatus === 'currently_airing' || mediaStatus === 'not_yet_aired';
    if (knownTotalEpisodes > 0 && clamped >= knownTotalEpisodes && !isOngoing) {
      setStatus('completed');
    } else if (status === 'plan_to_watch') {
      setStatus('watching');
    }
  };

  const handleSave = async () => {
    if (!malId || malId <= 0 || isSaving || isRemoving) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const meta = cachedMetadataRef.current || findEntryInMalListCache(malId);
      const resolvedPicture =
        meta?.mainPicture || (thumbnail ? { medium: thumbnail, large: thumbnail } : undefined);
      const result = await MalClient.updateAnimeListStatus(malId, {
        status,
        numWatchedEpisodes: clampEp(watchedEpisodes),
        score,
        animeSnapshot: {
          malId,
          title: animeTitle,
          numEpisodes: knownTotalEpisodes,
          mediaStatus,
          mediaType: meta?.mediaType,
          mean: meta?.mean,
          alternativeTitles: meta?.alternativeTitles,
          mainPicture: resolvedPicture,
        },
      });
      setExistsOnMal(true);
      onUpdated?.({
        malId,
        title: animeTitle,
        mainPicture: resolvedPicture,
        status: result.status,
        score: result.score,
        watchedEpisodes: result.watchedEpisodes,
        numEpisodes: knownTotalEpisodes,
        mediaStatus,
        mediaType: meta?.mediaType,
        mean: meta?.mean,
        alternativeTitles: meta?.alternativeTitles,
        updatedAt: result.updatedAt,
      });
      onClose();
    } catch (err: unknown) {
      setErrorMsg(
        (err instanceof Error ? err.message : 'IMPOSSIBILE SALVARE SU MYANIMELIST.').toUpperCase()
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmRemove = async () => {
    setIsConfirmRemoveVisible(false);
    if (!malId || malId <= 0 || isRemoving) return;
    setIsRemoving(true);
    setErrorMsg(null);
    try {
      await MalClient.deleteAnimeListEntry(malId);
      setExistsOnMal(false);
      onUpdated?.(null);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(
        (err instanceof Error ? err.message : 'IMPOSSIBILE RIMUOVERE DA MYANIMELIST.').toUpperCase()
      );
    } finally {
      setIsRemoving(false);
    }
  };

  if (!isVisible) return null;

  return (
    <>
      <div
        className={styles.modalBackdrop}
        role="dialog"
        aria-modal="true"
        aria-label={`GESTIONE MYANIMELIST ${animeTitle}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        data-testid="mal-entry-sheet"
      >
        <div className={styles.modalDialog}>
          <div className={styles.modalHeader}>
            <div className={styles.modalHeaderLeft}>
              <Bookmark size={18} color={theme.colors.primary} aria-hidden="true" />
              <div style={{ minWidth: 0 }}>
                <h2 className={styles.modalTitle}>{animeTitle}</h2>
                <div className={styles.modalSubtitle}>
                  {knownTotalEpisodes > 0
                    ? `MYANIMELIST • ${knownTotalEpisodes} EPISODI TOTALI`
                    : 'MYANIMELIST • EPISODI TOTALI SCONOSCIUTI'}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {isLoadingDetails && (
                <Loader2 size={16} color={theme.colors.primary} className={styles.spin} />
              )}
              <button
                type="button"
                className={styles.iconCircleBtn}
                onClick={onClose}
                aria-label="CHIUDI GESTIONE MYANIMELIST"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div className={styles.modalBody}>
            <div>
              <p className={styles.sectionLabel}>STATO LISTA</p>
              <div className={styles.statusGrid}>
                {STATUS_OPTIONS.map((opt) => {
                  const active = status === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      className={styles.statusChip}
                      style={{
                        backgroundColor: active ? theme.colors.primary : undefined,
                        borderColor: active ? theme.colors.primary : undefined,
                        color: active ? primaryContrast : undefined,
                      }}
                      aria-pressed={active}
                      onClick={() => handleSelectStatus(opt.value)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <p className={styles.sectionLabel} style={{ marginBottom: 0 }}>
                EPISODI VISTI
              </p>
              <div className={styles.episodeStepperCard}>
                <button
                  type="button"
                  className={styles.stepperBtn}
                  disabled={watchedEpisodes <= 0}
                  onClick={() => setWatchedEpisodes((v) => clampEp(v - 1))}
                  aria-label="DIMINUISCI EPISODI VISTI"
                >
                  <Minus size={18} />
                </button>

                <span className={styles.stepperValueText}>
                  {watchedEpisodes}
                  {knownTotalEpisodes > 0 ? ` / ${knownTotalEpisodes}` : ' / ?'}
                </span>

                <button
                  type="button"
                  className={styles.stepperBtn}
                  disabled={knownTotalEpisodes > 0 && watchedEpisodes >= knownTotalEpisodes}
                  onClick={() => setWatchedEpisodes((v) => clampEp(v + 1))}
                  aria-label="AUMENTA EPISODI VISTI"
                >
                  <Plus size={18} />
                </button>
              </div>

              {localCompletedCount > 0 && (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  style={{
                    borderColor: theme.colors.primary,
                    color: theme.colors.primary,
                    backgroundColor: 'rgba(229, 9, 20, 0.08)',
                  }}
                  onClick={handleAlignFromApp}
                >
                  <RefreshCw size={15} />
                  <span>ALLINEA DA APP (EP. {clampEp(localCompletedCount)})</span>
                </button>
              )}
            </div>

            <div>
              <p className={styles.sectionLabel}>
                VOTO PERSONALE ({score > 0 ? `★ ${score}/10` : 'NESSUNO'})
              </p>
              <div className={styles.scoreGrid}>
                <button
                  type="button"
                  className={styles.scoreChip}
                  style={{
                    backgroundColor: score === 0 ? theme.colors.primary : undefined,
                    borderColor: score === 0 ? theme.colors.primary : undefined,
                    color: score === 0 ? primaryContrast : undefined,
                  }}
                  onClick={() => setScore(0)}
                  aria-label="RIMUOVI VOTO"
                >
                  —
                </button>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => {
                  const active = score === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      className={styles.scoreChip}
                      style={{
                        backgroundColor: active ? theme.colors.primary : undefined,
                        borderColor: active ? theme.colors.primary : undefined,
                        color: active ? primaryContrast : undefined,
                      }}
                      onClick={() => setScore(val)}
                      aria-label={`VOTO ${val}`}
                    >
                      {val}
                    </button>
                  );
                })}
              </div>
            </div>

            {errorMsg && (
              <div
                className={styles.inlineBanner}
                style={{
                  backgroundColor: 'rgba(239, 68, 68, 0.1)',
                  borderColor: '#EF4444',
                  color: '#EF4444',
                }}
              >
                <AlertCircle size={16} aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                type="button"
                className={styles.primaryBtn}
                style={{
                  backgroundColor: theme.colors.primary,
                  color: primaryContrast,
                }}
                disabled={isSaving || isRemoving}
                onClick={() => void handleSave()}
                data-testid="mal-entry-save-btn"
              >
                {isSaving ? (
                  <Loader2 size={17} className={styles.spin} />
                ) : (
                  <>
                    <CheckCircle2 size={17} />
                    <span>SALVA SU MAL</span>
                  </>
                )}
              </button>

              {existsOnMal && (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  style={{
                    borderColor: '#EF4444',
                    color: '#EF4444',
                    backgroundColor: 'rgba(239, 68, 68, 0.08)',
                  }}
                  disabled={isSaving || isRemoving}
                  onClick={() => setIsConfirmRemoveVisible(true)}
                  data-testid="mal-entry-delete-btn"
                >
                  {isRemoving ? (
                    <Loader2 size={16} className={styles.spin} />
                  ) : (
                    <>
                      <Trash2 size={16} />
                      <span>RIMUOVI DA LISTA MAL</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <ConfirmModal
        visible={isConfirmRemoveVisible}
        title="RIMUOVI DA MYANIMELIST"
        message={`VUOI RIMUOVERE "${animeTitle.toUpperCase()}" DALLA TUA LISTA SU MYANIMELIST?`}
        variant="danger"
        confirmText="RIMUOVI"
        cancelText="ANNULLA"
        onConfirm={() => void handleConfirmRemove()}
        onCancel={() => setIsConfirmRemoveVisible(false)}
      />
    </>
  );
};
