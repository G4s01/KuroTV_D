import React from 'react';
import {
  ChevronRight,
  Film,
  GitBranch,
  Loader2,
  RefreshCw,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import {
  clearMalPrimaryMapping,
  getMappingByMalId,
  searchAnimeWorldCandidatesForMalPicker,
  setManualAnimeMalMapping,
  type MalAnimeListEntry,
  type MalPickerCandidate,
} from '@/services/mal';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './mal.module.css';

export interface MalMatchPickerModalProps {
  isVisible: boolean;
  entry: MalAnimeListEntry | null;
  reason?: 'multiple_variants' | 'no_exact_match' | 'manual_remap';
  initialCandidates: MalPickerCandidate[];
  onClose: () => void;
  onSelectCandidate: (candidate: MalPickerCandidate) => void;
  onMappingCleared?: (malId: number) => void;
}

export const MalMatchPickerModal: React.FC<MalMatchPickerModalProps> = ({
  isVisible,
  entry,
  reason = 'multiple_variants',
  initialCandidates,
  onClose,
  onSelectCandidate,
  onMappingCleared,
}) => {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  const [candidates, setCandidates] = React.useState<MalPickerCandidate[]>(initialCandidates);
  const [isSearching, setIsSearching] = React.useState(false);
  const [searchError, setSearchError] = React.useState<string | null>(null);
  const [inputKey, setInputKey] = React.useState(0);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const lastQueryRef = React.useRef('');
  const [hasSearchText, setHasSearchText] = React.useState(false);

  React.useEffect(() => {
    if (isVisible && entry) {
      setCandidates(initialCandidates);
      setSearchError(null);
      const q = entry.title || '';
      lastQueryRef.current = q;
      setHasSearchText(q.trim().length > 0);
      setInputKey((k) => k + 1);
    }
  }, [isVisible, entry, initialCandidates]);

  React.useEffect(() => {
    if (!isVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isVisible, onClose]);

  const handleSearch = async () => {
    const q = (searchInputRef.current?.value ?? lastQueryRef.current).trim();
    if (!q || isSearching) return;
    setIsSearching(true);
    setSearchError(null);
    try {
      const results = await searchAnimeWorldCandidatesForMalPicker(q);
      setCandidates(results);
      if (results.length === 0) {
        setSearchError('NESSUN RISULTATO TROVATO SU ANIMEWORLD.');
      }
    } catch (err: unknown) {
      setSearchError(
        (err instanceof Error ? err.message : 'RICERCA FALLITA.').toUpperCase()
      );
    } finally {
      setIsSearching(false);
    }
  };

  const handleClearSearch = () => {
    lastQueryRef.current = '';
    setHasSearchText(false);
    setInputKey((k) => k + 1);
  };

  const handlePick = (cand: MalPickerCandidate) => {
    if (!entry) return;
    setManualAnimeMalMapping({
      malId: entry.malId,
      animeId: cand.id,
      title: cand.title,
      totalEpisodes: cand.totalEpisodes,
      status: cand.status,
      state: cand.state,
      audio: cand.audio,
    });
    onSelectCandidate(cand);
  };

  if (!isVisible) return null;

  const currentMapping = entry ? getMappingByMalId(entry.malId) : null;
  const subtitleText =
    reason === 'multiple_variants'
      ? 'TROVATE PIÙ VERSIONI (SUB / ITA). SCEGLI QUALE APRIRE:'
      : reason === 'manual_remap'
      ? 'SCEGLI O CERCA LA SCHEDA ANIMEWORLD DA ASSOCIARE:'
      : 'NESSUN ID MAL ESATTO TROVATO. SELEZIONA O CERCA MANUALMENTE:';

  return (
    <div
      className={styles.modalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-label={entry?.title || 'ASSOCIA ANIMEWORLD'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid="mal-match-picker-modal"
    >
      <div className={styles.modalDialog}>
        <div className={styles.modalHeader}>
          <div className={styles.modalHeaderLeft}>
            <GitBranch size={18} color={theme.colors.primary} aria-hidden="true" />
            <h2 className={styles.modalTitle}>{entry?.title || 'ASSOCIA ANIMEWORLD'}</h2>
          </div>

          <button
            type="button"
            className={styles.iconCircleBtn}
            onClick={onClose}
            aria-label="CHIUDI SELEZIONE ANIMEWORLD"
          >
            <X size={18} />
          </button>
        </div>

        <div className={styles.modalBody}>
          <p className={styles.emptySubtitle} style={{ textAlign: 'left', maxWidth: '100%' }}>
            {subtitleText}
          </p>

          <div className={styles.searchAndSortRow}>
            <div className={styles.searchBox}>
              <Search size={15} color={theme.colors.textMuted} aria-hidden="true" />
              <input
                key={inputKey}
                ref={searchInputRef}
                type="text"
                className={styles.searchInput}
                placeholder="CERCA SU ANIMEWORLD..."
                defaultValue={lastQueryRef.current}
                onChange={(e) => {
                  lastQueryRef.current = e.target.value;
                  setHasSearchText(e.target.value.trim().length > 0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSearch();
                  }
                }}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
              {hasSearchText && (
                <button
                  type="button"
                  className={styles.clearInputBtn}
                  onClick={handleClearSearch}
                  aria-label="CANCELLA TESTO RICERCA"
                >
                  <XCircle size={15} />
                </button>
              )}
            </div>

            <button
              type="button"
              className={styles.primaryBtn}
              style={{
                backgroundColor: theme.colors.primary,
                color: primaryContrast,
                minHeight: 42,
              }}
              onClick={() => void handleSearch()}
              disabled={isSearching}
            >
              {isSearching ? <Loader2 size={16} className={styles.spin} /> : <span>CERCA</span>}
            </button>
          </div>

          {searchError && (
            <span style={{ fontSize: 11, fontWeight: 800, color: '#F59E0B' }}>
              {searchError}
            </span>
          )}

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              maxHeight: 300,
              overflowY: 'auto',
            }}
          >
            {candidates.length === 0 ? (
              <div className={styles.emptyState} style={{ padding: '24px 12px' }}>
                <Search size={26} color={theme.colors.textMuted} aria-hidden="true" />
                <p className={styles.emptySubtitle}>
                  {isSearching
                    ? 'RICERCA SU ANIMEWORLD IN CORSO...'
                    : 'NESSUN RISULTATO. MODIFICA IL TITOLO E PREMI CERCA.'}
                </p>
              </div>
            ) : (
              candidates.map((item) => {
                const isCurrentPrimary = currentMapping?.primaryAnimeId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={styles.diffRow}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      cursor: 'pointer',
                      fontFamily: 'var(--kuro-font-mono)',
                      borderColor: isCurrentPrimary ? theme.colors.primary : undefined,
                    }}
                    onClick={() => handlePick(item)}
                  >
                    {item.thumbnail ? (
                      <img
                        src={item.thumbnail}
                        alt=""
                        style={{
                          width: 40,
                          height: 56,
                          borderRadius: 6,
                          objectFit: 'cover',
                          flexShrink: 0,
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: 40,
                          height: 56,
                          borderRadius: 6,
                          backgroundColor: 'var(--kuro-card)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <Film size={16} color={theme.colors.textMuted} />
                      </div>
                    )}

                    <div className={styles.diffBody}>
                      <span className={styles.diffTitle}>{item.title}</span>
                      <div className={styles.cardMetaRow}>
                        <span
                          className={styles.metaChip}
                          style={{
                            borderColor: item.audio === 'ita' ? theme.colors.primary : undefined,
                            color: item.audio === 'ita' ? theme.colors.primary : undefined,
                          }}
                        >
                          {item.audio.toUpperCase()}
                        </span>

                        {item.exactMalMatch && (
                          <span
                            className={styles.metaChip}
                            style={{
                              borderColor: '#10B981',
                              color: '#10B981',
                              backgroundColor: 'rgba(16, 185, 129, 0.12)',
                            }}
                          >
                            ID MAL ESATTO
                          </span>
                        )}

                        {isCurrentPrimary && (
                          <span
                            className={styles.metaChip}
                            style={{
                              backgroundColor: theme.colors.primary,
                              borderColor: theme.colors.primary,
                              color: primaryContrast,
                            }}
                          >
                            ATTUALE
                          </span>
                        )}
                      </div>
                    </div>

                    <ChevronRight size={17} color={theme.colors.textMuted} />
                  </button>
                );
              })
            )}
          </div>

          {currentMapping?.primaryAnimeId && entry && (
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => {
                clearMalPrimaryMapping(entry.malId);
                onMappingCleared?.(entry.malId);
                onClose();
              }}
            >
              <RefreshCw size={15} />
              <span>RESETTA ASSOCIAZIONE SALVATA</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
