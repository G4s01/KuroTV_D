import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  EyeOff,
  Info,
  Loader2,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmModal } from '@/components/ConfirmModal';
import {
  MalSyncService,
  addMalIgnoredAnimeIds,
  type MalDiffResult,
  type MalSyncApplyResult,
  type MalSyncProposal,
  type MalUnmappedLocalSeries,
} from '@/services/mal';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './mal.module.css';

export interface MalSyncDiffModalProps {
  isVisible: boolean;
  onClose: () => void;
  diff: MalDiffResult | null;
  isLoadingDiff: boolean;
  mappingProgress?: { completed: number; total: number } | null;
  onProposalsApplied: (result: MalSyncApplyResult) => void;
  onIgnoredChanged: () => void;
  onOpenUnmappedAnime?: (item: MalUnmappedLocalSeries) => void;
}

function formatProposalTransition(p: MalSyncProposal): string {
  const totalStr = p.totalEpisodes && p.totalEpisodes > 0 ? `/${p.totalEpisodes}` : '';
  if (p.reason === 'promote_ptw') {
    return `DA GUARDARE → IN CORSO (EP. ${p.targetEpisodes}${totalStr})`;
  }
  if (p.reason === 'complete_series') {
    const fromLabel =
      p.currentMalStatus === 'plan_to_watch'
        ? 'DA GUARDARE'
        : p.currentMalStatus === 'not_in_list'
        ? 'NUOVO'
        : 'IN CORSO';
    return `${fromLabel} → COMPLETATO (EP. ${p.targetEpisodes}${totalStr})`;
  }
  if (p.reason === 'add_to_list') {
    return `AGGIUNGI • IN CORSO (EP. ${p.targetEpisodes}${totalStr})`;
  }
  return `EP. ${p.currentMalEpisodes} → EP. ${p.targetEpisodes}${totalStr}`;
}

export const MalSyncDiffModal: React.FC<MalSyncDiffModalProps> = ({
  isVisible,
  onClose,
  diff,
  isLoadingDiff,
  mappingProgress,
  onProposalsApplied,
  onIgnoredChanged,
  onOpenUnmappedAnime,
}) => {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  const [proposals, setProposals] = React.useState<MalSyncProposal[]>([]);
  const [unmappedItems, setUnmappedItems] = React.useState<MalUnmappedLocalSeries[]>([]);
  const [unmappedExpanded, setUnmappedExpanded] = React.useState(false);
  const [isConfirmVisible, setIsConfirmVisible] = React.useState(false);
  const [removeTarget, setRemoveTarget] = React.useState<
    | { type: 'proposal'; item: MalSyncProposal }
    | { type: 'unmapped'; item: MalUnmappedLocalSeries }
    | null
  >(null);
  const [isApplying, setIsApplying] = React.useState(false);
  const [applyError, setApplyError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (diff?.proposals) {
      setProposals(diff.proposals.map((p) => ({ ...p })));
    } else {
      setProposals([]);
    }
    if (diff?.unmapped) {
      setUnmappedItems(diff.unmapped.map((u) => ({ ...u })));
    } else {
      setUnmappedItems([]);
    }
    setRemoveTarget(null);
    setApplyError(null);
  }, [diff, isVisible]);

  React.useEffect(() => {
    if (!isVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isConfirmVisible && !removeTarget) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isVisible, isConfirmVisible, removeTarget, onClose]);

  const selectedCount = React.useMemo(
    () => proposals.filter((p) => p.selected).length,
    [proposals]
  );

  const allSelected = proposals.length > 0 && selectedCount === proposals.length;

  const toggleProposal = (malId: number) => {
    setProposals((prev) =>
      prev.map((p) => (p.malId === malId ? { ...p, selected: !p.selected } : p))
    );
  };

  const toggleSelectAll = () => {
    setProposals((prev) => {
      const nextVal = !prev.every((p) => p.selected);
      return prev.map((p) => ({ ...p, selected: nextVal }));
    });
  };

  const handleIgnoreProposal = (proposal: MalSyncProposal) => {
    addMalIgnoredAnimeIds(proposal.animeIds);
    setProposals((prev) => prev.filter((p) => p.malId !== proposal.malId));
    onIgnoredChanged();
  };

  const handleConfirmRemoveFromQueue = () => {
    const target = removeTarget;
    setRemoveTarget(null);
    if (!target) return;

    if (target.type === 'proposal') {
      MalSyncService.removeProposalFromQueue(target.item);
      setProposals((prev) => prev.filter((p) => p.malId !== target.item.malId));
    } else {
      MalSyncService.removeUnmappedSeriesFromQueue(target.item.animeId);
      setUnmappedItems((prev) => prev.filter((u) => u.animeId !== target.item.animeId));
    }
    onIgnoredChanged();
  };

  const handleApplyConfirmed = async () => {
    setIsConfirmVisible(false);
    if (selectedCount === 0 || isApplying) return;

    setIsApplying(true);
    setApplyError(null);
    try {
      const result = await MalSyncService.applyAppToMalProposals(proposals);
      if (result.failed > 0 && result.succeeded === 0) {
        setApplyError(
          result.errors[0]?.message?.toUpperCase() || 'AGGIORNAMENTO MYANIMELIST FALLITO.'
        );
      } else {
        onProposalsApplied(result);
        onClose();
      }
    } catch (err: unknown) {
      setApplyError(
        (err instanceof Error ? err.message : 'ERRORE DURANTE LA SINCRONIZZAZIONE.').toUpperCase()
      );
    } finally {
      setIsApplying(false);
    }
  };

  if (!isVisible) return null;

  return (
    <>
      <div
        className={styles.modalBackdrop}
        role="dialog"
        aria-modal="true"
        aria-label="SINCRONIZZA APP SU MYANIMELIST"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        data-testid="mal-diff-modal"
      >
        <div className={styles.modalDialog}>
          <div className={styles.modalHeader}>
            <div className={styles.modalHeaderLeft}>
              <CloudUpload size={18} color={theme.colors.primary} aria-hidden="true" />
              <h2 className={styles.modalTitle}>SINCRONIZZA APP → MAL</h2>
            </div>

            <button
              type="button"
              className={styles.iconCircleBtn}
              onClick={onClose}
              aria-label="CHIUDI SINCRONIZZAZIONE MAL"
            >
              <X size={18} />
            </button>
          </div>

          <div className={styles.modalBody}>
            {isLoadingDiff ? (
              <div className={styles.emptyState} style={{ padding: '28px 16px' }}>
                <Loader2 size={28} color={theme.colors.primary} className={styles.spin} />
                <p className={styles.emptySubtitle}>
                  {mappingProgress && mappingProgress.total > 0
                    ? `VERIFICA ID MAL IN CORSO (${mappingProgress.completed}/${mappingProgress.total})...`
                    : 'CALCOLO DIFFERENZE APP → MAL...'}
                </p>
              </div>
            ) : (
              <>
                {proposals.length > 0 ? (
                  <>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                      }}
                    >
                      <span className={styles.sectionLabel} style={{ marginBottom: 0 }}>
                        PROPOSTE PRONTE ({selectedCount}/{proposals.length})
                      </span>

                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        style={{ minHeight: 36, color: theme.colors.primary }}
                        onClick={toggleSelectAll}
                      >
                        {allSelected ? 'AZZERA' : 'TUTTE'}
                      </button>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        maxHeight: 300,
                        overflowY: 'auto',
                      }}
                    >
                      {proposals.map((item) => (
                        <div
                          key={item.malId}
                          className={styles.diffRow}
                          style={{
                            borderColor: item.selected ? theme.colors.primary : undefined,
                          }}
                        >
                          <button
                            type="button"
                            className={styles.clearInputBtn}
                            onClick={() => toggleProposal(item.malId)}
                            aria-label={`SELEZIONA ${item.title}`}
                            aria-pressed={item.selected}
                          >
                            {item.selected ? (
                              <CheckSquare size={18} color={theme.colors.primary} />
                            ) : (
                              <Square size={18} color={theme.colors.textMuted} />
                            )}
                          </button>

                          {item.thumbnail && (
                            <img
                              src={item.thumbnail}
                              alt=""
                              style={{
                                width: 36,
                                height: 52,
                                borderRadius: 6,
                                objectFit: 'cover',
                                flexShrink: 0,
                              }}
                            />
                          )}

                          <div
                            role="button"
                            tabIndex={0}
                            className={styles.diffBody}
                            style={{ cursor: 'pointer' }}
                            onClick={() => toggleProposal(item.malId)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleProposal(item.malId);
                              }
                            }}
                          >
                            <span className={styles.diffTitle}>{item.title}</span>
                            <span
                              className={styles.diffTransition}
                              style={{
                                color:
                                  item.targetStatus === 'completed'
                                    ? '#10B981'
                                    : theme.colors.primary,
                              }}
                            >
                              {formatProposalTransition(item)}
                            </span>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <button
                              type="button"
                              className={styles.clearInputBtn}
                              title="RIMUOVI DALLA CODA MAL"
                              aria-label={`RIMUOVI ${item.title} DALLA CODA MAL`}
                              onClick={() => setRemoveTarget({ type: 'proposal', item })}
                            >
                              <Trash2 size={16} color="#EF4444" />
                            </button>
                            <button
                              type="button"
                              className={styles.clearInputBtn}
                              title="IGNORA NELLA SINCRONIZZAZIONE"
                              aria-label={`IGNORA ${item.title} NELLA SINCRONIZZAZIONE`}
                              onClick={() => handleIgnoreProposal(item)}
                            >
                              <EyeOff size={16} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className={styles.emptyState} style={{ padding: '20px 12px' }}>
                    <CheckCircle2 size={34} color="#10B981" aria-hidden="true" />
                    <h3 className={styles.emptyTitle}>MYANIMELIST GIÀ ALLINEATO</h3>
                    <p className={styles.emptySubtitle}>
                      NESSUN EPISODIO O STATO DA INVIARE RISPETTO ALLE TUE VISIONI LOCALI.
                    </p>
                  </div>
                )}

                {unmappedItems.length > 0 && (
                  <div
                    style={{
                      borderRadius: 10,
                      border: '1px solid var(--kuro-border)',
                      backgroundColor: 'var(--kuro-surface)',
                      overflow: 'hidden',
                    }}
                  >
                    <button
                      type="button"
                      className={styles.guideToggleBtn}
                      style={{ border: 'none', borderRadius: 0 }}
                      onClick={() => setUnmappedExpanded((v) => !v)}
                      aria-expanded={unmappedExpanded}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <Info size={15} color={theme.colors.textMuted} />
                        <span style={{ fontSize: 11, fontWeight: 900 }}>
                          NON ASSOCIATI A MAL ({unmappedItems.length})
                        </span>
                      </span>
                      {unmappedExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>

                    {unmappedExpanded && (
                      <div
                        style={{
                          maxHeight: 150,
                          overflowY: 'auto',
                          borderTop: '1px solid var(--kuro-border)',
                        }}
                      >
                        {unmappedItems.map((u) => (
                          <div
                            key={u.animeId}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 8,
                              padding: '8px 12px',
                              borderBottom: '1px solid var(--kuro-border)',
                            }}
                          >
                            <button
                              type="button"
                              style={{
                                flex: 1,
                                border: 'none',
                                background: 'transparent',
                                color: 'var(--kuro-text)',
                                fontFamily: 'var(--kuro-font-mono)',
                                textAlign: 'left',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                                cursor: 'pointer',
                              }}
                              onClick={() => onOpenUnmappedAnime?.(u)}
                            >
                              <span className={styles.diffTitle}>
                                {u.title} (EP. {u.watchedEpisodes})
                              </span>
                              <span
                                style={{
                                  fontSize: 10,
                                  fontWeight: 900,
                                  color: theme.colors.primary,
                                }}
                              >
                                APRI
                              </span>
                            </button>
                            <button
                              type="button"
                              className={styles.clearInputBtn}
                              aria-label={`RIMUOVI ${u.title} DALLA CODA MAL`}
                              onClick={() => setRemoveTarget({ type: 'unmapped', item: u })}
                            >
                              <Trash2 size={15} color="#EF4444" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {applyError && (
                  <div
                    className={styles.inlineBanner}
                    style={{
                      backgroundColor: 'rgba(239, 68, 68, 0.1)',
                      borderColor: '#EF4444',
                      color: '#EF4444',
                    }}
                  >
                    <AlertCircle size={16} aria-hidden="true" />
                    <span>{applyError}</span>
                  </div>
                )}

                {proposals.length > 0 && (
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    style={{
                      backgroundColor:
                        selectedCount > 0 ? theme.colors.primary : 'var(--kuro-surface-subtle)',
                      color: selectedCount > 0 ? primaryContrast : theme.colors.textMuted,
                    }}
                    disabled={selectedCount === 0 || isApplying}
                    onClick={() => setIsConfirmVisible(true)}
                    data-testid="mal-diff-apply-btn"
                  >
                    {isApplying ? (
                      <Loader2 size={17} className={styles.spin} />
                    ) : (
                      <>
                        <CloudUpload size={17} />
                        <span>INVIA A MYANIMELIST ({selectedCount})</span>
                      </>
                    )}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <ConfirmModal
        visible={isConfirmVisible}
        title="CONFERMA INVIO A MAL"
        message={`VUOI AGGIORNARE ${selectedCount} ${
          selectedCount === 1 ? 'TITOLO' : 'TITOLI'
        } SU MYANIMELIST? LO STORICO LOCALE DI KUROTV NON VERRÀ MODIFICATO.`}
        variant="primary"
        confirmText="SINCRONIZZA"
        cancelText="ANNULLA"
        onConfirm={() => void handleApplyConfirmed()}
        onCancel={() => setIsConfirmVisible(false)}
      />

      <ConfirmModal
        visible={Boolean(removeTarget)}
        title="RIMUOVI DALLA CODA MAL"
        message={
          removeTarget?.type === 'proposal' && removeTarget.item.currentMalEpisodes > 0
            ? `VUOI RIMUOVERE "${removeTarget.item.title}" DALLA CODA DI SINCRONIZZAZIONE? I PROGRESSI LOCALI OLTRE L'EP. ${removeTarget.item.currentMalEpisodes} VERRANNO AZZERATI SENZA IGNORARE LA SERIE.`
            : `VUOI RIMUOVERE "${removeTarget?.item.title || ''}" DALLA CODA DI SINCRONIZZAZIONE? L'EPISODIO REGISTRATO IN LOCALE VERRÀ RIMOSSO SENZA IGNORARE LA SERIE.`
        }
        variant="danger"
        confirmText="RIMUOVI"
        cancelText="ANNULLA"
        onConfirm={handleConfirmRemoveFromQueue}
        onCancel={() => setRemoveTarget(null)}
      />
    </>
  );
};
