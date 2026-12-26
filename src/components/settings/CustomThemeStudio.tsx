import React from 'react';
import {
  Check,
  Code2,
  Copy,
  Moon,
  RotateCcw,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ConfirmModal } from '@/components/ConfirmModal';
import {
  THEME_TOKEN_GROUPS,
  THEME_TOKEN_META,
  deriveAccentTokens,
  getContrastBadge,
  getContrastRatio,
  getContrastTextColor,
  parseThemePaletteJson,
  serializeThemePaletteJson,
  useTheme,
  type ThemeColors,
  type ThemeMode,
  type ThemeTokenGroupId,
  type ThemeTokenKey,
} from '@/theme';
import { CustomColorPicker } from './CustomColorPicker';
import settingsStyles from './settings.module.css';
import styles from './appearance.module.css';

type FilterGroup = 'all' | ThemeTokenGroupId;

export interface CustomThemeStudioProps {
  /** Optional named user-created custom theme being edited */
  editingCustomTheme?: {
    id: string;
    name: string;
    mode: ThemeMode;
  } | null;
  resolvedColorsOverride?: ThemeColors;
  customOverridesOverride?: Partial<ThemeColors>;
  effectiveModeOverride?: ThemeMode;
  onRenameCustomTheme?: (nextName: string) => void;
  onRequestDeleteCustomTheme?: () => void;
  onCloseStudio?: () => void;
  onSetTokenOverride?: (
    key: ThemeTokenKey,
    value: string,
    options?: { commit?: boolean }
  ) => void;
  onSetPaletteOverride?: (colors: Partial<ThemeColors>, targetMode?: ThemeMode) => void;
  onImportDualOverride?: (palettes: {
    dark: Partial<ThemeColors>;
    light: Partial<ThemeColors>;
  }) => void;
  onResetTokenOverride?: (key: ThemeTokenKey) => void;
  onResetPaletteOverride?: (targetMode: ThemeMode) => void;
  onCommitOverride?: () => void;
}

export const CustomThemeStudio: React.FC<CustomThemeStudioProps> = ({
  editingCustomTheme = null,
  resolvedColorsOverride,
  customOverridesOverride,
  effectiveModeOverride,
  onRenameCustomTheme,
  onRequestDeleteCustomTheme,
  onCloseStudio,
  onSetTokenOverride,
  onSetPaletteOverride,
  onImportDualOverride,
  onResetTokenOverride,
  onResetPaletteOverride,
  onCommitOverride,
}) => {
  const {
    theme,
    mode: ctxMode,
    customColors: ctxCustomColors,
    customPalettes,
    setCustomToken,
    commitCustomPalette,
    setCustomPalette,
    resetCustomToken,
    resetCustomPalette,
  } = useTheme();

  const effectiveMode: ThemeMode =
    editingCustomTheme?.mode ?? effectiveModeOverride ?? ctxMode;
  const effectiveColors: ThemeColors = resolvedColorsOverride ?? theme.colors;
  const effectiveOverrides: Partial<ThemeColors> =
    customOverridesOverride ??
    (editingCustomTheme ? effectiveColors : ctxCustomColors);

  const [selectedTokenKey, setSelectedTokenKey] = React.useState<ThemeTokenKey>('primary');
  const [activeGroup, setActiveGroup] = React.useState<FilterGroup>('all');
  const [showJsonDrawer, setShowJsonDrawer] = React.useState(false);
  const [jsonDraft, setJsonDraft] = React.useState('');
  const [jsonError, setJsonError] = React.useState<string | null>(null);
  const [jsonNotice, setJsonNotice] = React.useState<string | null>(null);
  const [copiedJson, setCopiedJson] = React.useState<'single' | 'dual' | null>(null);
  const [showResetConfirm, setShowResetConfirm] = React.useState(false);

  const primaryContrast = getContrastTextColor(effectiveColors.primary);
  const overriddenKeys = React.useMemo(
    () => new Set(Object.keys(effectiveOverrides) as ThemeTokenKey[]),
    [effectiveOverrides]
  );

  const filteredTokens = React.useMemo(() => {
    if (activeGroup === 'all') return THEME_TOKEN_META;
    return THEME_TOKEN_META.filter((token) => token.group === activeGroup);
  }, [activeGroup]);

  const selectedMeta = React.useMemo(
    () =>
      THEME_TOKEN_META.find((token) => token.key === selectedTokenKey) ?? THEME_TOKEN_META[0],
    [selectedTokenKey]
  );

  const paletteColors = React.useMemo(
    () => [
      effectiveColors.primary,
      effectiveColors.accent,
      effectiveColors.background,
      effectiveColors.card,
      effectiveColors.surface,
      effectiveColors.border,
      effectiveColors.text,
      effectiveColors.success,
    ],
    [effectiveColors]
  );

  const handleSetToken = (
    key: ThemeTokenKey,
    value: string,
    options?: { commit?: boolean }
  ) => {
    if (onSetTokenOverride) {
      onSetTokenOverride(key, value, options);
    } else {
      setCustomToken(key, value, options);
    }
  };

  const handleSetPalette = (colors: Partial<ThemeColors>, targetMode?: ThemeMode) => {
    if (onSetPaletteOverride) {
      onSetPaletteOverride(colors, targetMode ?? effectiveMode);
    } else {
      setCustomPalette(colors, targetMode ?? effectiveMode);
    }
  };

  const handleResetToken = (key: ThemeTokenKey) => {
    if (onResetTokenOverride) {
      onResetTokenOverride(key);
    } else {
      resetCustomToken(key);
    }
  };

  const handleResetPalette = () => {
    if (onResetPaletteOverride) {
      onResetPaletteOverride(effectiveMode);
    } else {
      resetCustomPalette(effectiveMode);
    }
  };

  const handleCommit = () => {
    if (onCommitOverride) {
      onCommitOverride();
    } else {
      commitCustomPalette();
    }
  };

  const handleAutoDerive = () => {
    const derived = deriveAccentTokens(effectiveColors.primary, effectiveMode);
    handleSetPalette(
      {
        ...effectiveOverrides,
        ...derived,
      },
      effectiveMode
    );
  };

  const openJsonDrawer = () => {
    const nextOpen = !showJsonDrawer;
    setShowJsonDrawer(nextOpen);
    setJsonError(null);
    setJsonNotice(null);
    setCopiedJson(null);
    if (nextOpen) {
      setJsonDraft(
        serializeThemePaletteJson({
          kind: 'single',
          mode: effectiveMode,
          colors: effectiveColors,
        })
      );
    }
  };

  const handleCopyJson = async (kind: 'single' | 'dual') => {
    const payload =
      kind === 'dual'
        ? serializeThemePaletteJson({
            kind: 'dual',
            customPalettes,
          })
        : serializeThemePaletteJson({
            kind: 'single',
            mode: effectiveMode,
            colors: effectiveColors,
          });
    setJsonDraft(payload);
    try {
      await navigator.clipboard?.writeText(payload);
      setCopiedJson(kind);
      setJsonNotice(
        kind === 'dual'
          ? 'PALETTE DUAL-MODE JSON COPIATA NEGLI APPUNTI.'
          : 'PALETTE JSON COPIATA NEGLI APPUNTI.'
      );
      setJsonError(null);
      window.setTimeout(() => setCopiedJson(null), 1600);
    } catch {
      setJsonNotice('COPIA IL TESTO JSON QUI SOPRA MANUALMENTE.');
    }
  };

  const handleImportJson = () => {
    setJsonError(null);
    setJsonNotice(null);
    const parsed = parseThemePaletteJson(jsonDraft, effectiveMode);
    if (!parsed.ok) {
      setJsonError(parsed.error);
      return;
    }

    if (parsed.kind === 'dual') {
      if (onImportDualOverride) {
        onImportDualOverride(parsed.customPalettes);
      } else {
        setCustomPalette(parsed.customPalettes.dark, 'dark');
        setCustomPalette(parsed.customPalettes.light, 'light');
      }
      setJsonNotice(
        `IMPORTATI ${parsed.darkCount} COLORI DARK E ${parsed.lightCount} COLORI LIGHT.`
      );
      return;
    }

    handleSetPalette(parsed.colors, parsed.mode);
    setJsonNotice(
      editingCustomTheme
        ? `IMPORTATI ${parsed.tokenCount} COLORI NEL TEMA ${editingCustomTheme.name}.`
        : `IMPORTATI ${parsed.tokenCount} COLORI IN CUSTOM ${parsed.mode.toUpperCase()}.`
    );
  };

  const getTokenContrastBadge = (tokenKey: ThemeTokenKey) => {
    const meta = THEME_TOKEN_META.find((t) => t.key === tokenKey);
    if (!meta?.contrastAgainst) return null;
    if (meta.contrastAgainst === 'primaryContrast') {
      const ratio = getContrastRatio(
        getContrastTextColor(effectiveColors.primary),
        effectiveColors.primary
      );
      return getContrastBadge(ratio);
    }
    const bgColor = effectiveColors[meta.contrastAgainst];
    return getContrastBadge(getContrastRatio(effectiveColors[tokenKey], bgColor));
  };

  return (
    <section
      className={styles.studioCard}
      aria-label="STUDIO TEMA PERSONALIZZATO"
      data-testid="custom-theme-studio"
    >
      {/* Header & Quick Actions */}
      <div className={styles.studioHeader}>
        <div className={styles.studioTitleGroup}>
          <div className={styles.studioTitleRow}>
            <h2 className={styles.studioTitle}>
              {editingCustomTheme
                ? `MODIFICA: ${editingCustomTheme.name}`
                : 'STUDIO TEMA PERSONALIZZATO'}
            </h2>
            <span
              className={styles.studioModePill}
              style={{
                backgroundColor: effectiveColors.primary,
                color: primaryContrast,
              }}
            >
              {effectiveMode === 'dark' ? (
                <Moon size={11} aria-hidden="true" />
              ) : (
                <Sun size={11} aria-hidden="true" />
              )}
              <span>{effectiveMode === 'dark' ? 'MODIFICA DARK' : 'MODIFICA LIGHT'}</span>
            </span>
          </div>

          {editingCustomTheme && onRenameCustomTheme && (
            <div className={styles.studioRenameRow}>
              <label
                htmlFor="studio-custom-theme-name"
                className={styles.studioRenameLabel}
              >
                NOME TEMA:
              </label>
              <input
                id="studio-custom-theme-name"
                type="text"
                value={editingCustomTheme.name}
                onChange={(e) => onRenameCustomTheme(e.target.value)}
                maxLength={32}
                placeholder="ES. MIDNIGHT GOLD"
                className={styles.studioRenameInput}
                data-testid="studio-custom-theme-name-input"
              />
            </div>
          )}

          <p className={styles.studioSubtitle}>
            {overriddenKeys.size} / {THEME_TOKEN_META.length} TOKEN PERSONALIZZATI • TUTTE LE
            VARIABILI CSS SONO MODIFICABILI LIVE
          </p>
        </div>

        <div className={styles.studioActions}>
          <button
            type="button"
            className={styles.studioActionBtn}
            onClick={handleAutoDerive}
            title="GENERA HOVER, ACCENTO, FOCUS E BORDO ATTIVO DAL PRIMARIO"
            data-testid="custom-auto-derive-btn"
          >
            <Sparkles size={13} aria-hidden="true" />
            <span>AUTO-DERIVA ACCENTI</span>
          </button>

          <button
            type="button"
            className={styles.studioActionBtn}
            onClick={openJsonDrawer}
            aria-expanded={showJsonDrawer}
            data-testid="custom-json-toggle-btn"
          >
            <Code2 size={13} aria-hidden="true" />
            <span>JSON</span>
          </button>

          <button
            type="button"
            className={`${styles.studioActionBtn} ${styles.studioDangerBtn}`}
            onClick={() => setShowResetConfirm(true)}
            disabled={overriddenKeys.size === 0}
            data-testid="custom-reset-all-btn"
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>RESET</span>
          </button>

          {editingCustomTheme && onRequestDeleteCustomTheme && (
            <button
              type="button"
              className={`${styles.studioActionBtn} ${styles.studioDangerBtn}`}
              onClick={onRequestDeleteCustomTheme}
              data-testid="studio-delete-custom-theme-btn"
            >
              <Trash2 size={13} aria-hidden="true" />
              <span>ELIMINA</span>
            </button>
          )}

          {onCloseStudio && (
            <button
              type="button"
              className={styles.studioActionBtn}
              onClick={onCloseStudio}
              data-testid="custom-close-studio-btn"
            >
              <X size={13} aria-hidden="true" />
              <span>CHIUDI STUDIO</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline JSON Export / Import Panel (Single, Flat & Dual-Mode) */}
      {showJsonDrawer && (
        <div className={styles.jsonDrawer} data-testid="custom-json-drawer">
          <span className={styles.sectionMicroLabel}>
            ESPORTA O IMPORTA PALETTE (SINGLE-MODE, FLAT O DUAL-MODE JSON)
          </span>
          <textarea
            className={styles.jsonTextarea}
            value={jsonDraft}
            onChange={(e) => setJsonDraft(e.target.value)}
            spellCheck={false}
            aria-label="JSON PALETTE TEMA PERSONALIZZATO"
            data-testid="custom-json-textarea"
          />
          {jsonError && (
            <div
              className={settingsStyles.errorBox}
              role="alert"
              data-testid="custom-json-error"
            >
              {jsonError}
            </div>
          )}
          {jsonNotice && (
            <div
              className={`${settingsStyles.noticeBox} ${settingsStyles.noticeBoxSuccess}`}
              data-testid="custom-json-notice"
            >
              {jsonNotice}
            </div>
          )}
          <div className={styles.jsonActions}>
            <button
              type="button"
              className={styles.studioActionBtn}
              onClick={() => void handleCopyJson('single')}
              data-testid="custom-json-copy-btn"
            >
              {copiedJson === 'single' ? (
                <Check size={13} aria-hidden="true" />
              ) : (
                <Copy size={13} aria-hidden="true" />
              )}
              <span>{copiedJson === 'single' ? 'COPIATO' : 'COPIA JSON'}</span>
            </button>
            {!editingCustomTheme && (
              <button
                type="button"
                className={styles.studioActionBtn}
                onClick={() => void handleCopyJson('dual')}
                data-testid="custom-json-copy-dual-btn"
              >
                {copiedJson === 'dual' ? (
                  <Check size={13} aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )}
                <span>{copiedJson === 'dual' ? 'COPIATO DUAL' : 'COPIA DUAL-MODE'}</span>
              </button>
            )}
            <button
              type="button"
              className={settingsStyles.primaryBtn}
              style={{
                backgroundColor: effectiveColors.primary,
                color: primaryContrast,
                minHeight: '36px',
              }}
              onClick={handleImportJson}
              data-testid="custom-json-import-btn"
            >
              <Upload size={13} aria-hidden="true" />
              <span>APPLICA JSON</span>
            </button>
          </div>
        </div>
      )}

      {/* Master-Detail Editor */}
      <div className={styles.studioBody}>
        {/* Left: All 19 Tokens List */}
        <div className={styles.tokenListPane}>
          <div className={styles.groupTabs} role="tablist" aria-label="GRUPPI COLORI TEMA">
            <button
              type="button"
              role="tab"
              aria-selected={activeGroup === 'all'}
              className={styles.groupTab}
              style={
                activeGroup === 'all'
                  ? {
                      backgroundColor: effectiveColors.primary,
                      borderColor: effectiveColors.primary,
                      color: primaryContrast,
                    }
                  : undefined
              }
              onClick={() => setActiveGroup('all')}
              data-testid="custom-group-all"
            >
              TUTTI ({THEME_TOKEN_META.length})
            </button>
            {THEME_TOKEN_GROUPS.map((group) => {
              const count = THEME_TOKEN_META.filter((t) => t.group === group.id).length;
              const isSelected = activeGroup === group.id;
              return (
                <button
                  key={group.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={styles.groupTab}
                  style={
                    isSelected
                      ? {
                          backgroundColor: effectiveColors.primary,
                          borderColor: effectiveColors.primary,
                          color: primaryContrast,
                        }
                      : undefined
                  }
                  onClick={() => setActiveGroup(group.id)}
                  data-testid={`custom-group-${group.id}`}
                >
                  {group.shortLabel} ({count})
                </button>
              );
            })}
          </div>

          <div className={styles.tokenRows} data-testid="custom-token-list">
            {filteredTokens.map((token) => {
              const tokenValue = effectiveColors[token.key];
              const isSelected = selectedMeta.key === token.key;
              const isOverridden = overriddenKeys.has(token.key);
              const contrastBadge = getTokenContrastBadge(token.key);
              const badgeColor =
                contrastBadge?.level === 'AAA' || contrastBadge?.level === 'AA'
                  ? effectiveColors.success
                  : contrastBadge?.level === 'AA*'
                    ? effectiveColors.warning
                    : effectiveColors.error;

              return (
                <div key={token.key} className={styles.tokenRowWrap}>
                  <button
                    type="button"
                    className={`${styles.tokenRow} ${isSelected ? styles.tokenRowSelected : ''}`}
                    onClick={() => setSelectedTokenKey(token.key)}
                    aria-pressed={isSelected}
                    data-testid={`custom-token-row-${token.key}`}
                  >
                    <div className={styles.tokenRowLeft}>
                      <span className={`${styles.tokenSwatch} ${styles.checkerboard}`}>
                        <span
                          className={styles.tokenSwatchFill}
                          style={{ backgroundColor: tokenValue }}
                        />
                      </span>
                      <div className={styles.tokenTextGroup}>
                        <span className={styles.tokenLabelLine}>
                          <span className={styles.tokenLabel}>{token.label}</span>
                          {isOverridden && (
                            <span
                              className={styles.tokenModifiedDot}
                              style={{ backgroundColor: effectiveColors.primary }}
                              title="PERSONALIZZATO"
                              aria-label="PERSONALIZZATO"
                            />
                          )}
                        </span>
                        <span className={styles.tokenVar}>{token.cssVar}</span>
                      </div>
                    </div>

                    <div className={styles.tokenRowRight}>
                      {contrastBadge && (
                        <span
                          className={styles.tokenContrastMini}
                          style={{ color: badgeColor, borderColor: badgeColor }}
                        >
                          {contrastBadge.level}
                        </span>
                      )}
                      <span className={styles.tokenValueChip} title={tokenValue}>
                        {tokenValue.toUpperCase()}
                      </span>
                    </div>
                  </button>

                  {isOverridden && (
                    <button
                      type="button"
                      className={styles.tokenResetBtn}
                      onClick={() => handleResetToken(token.key)}
                      title={`RIPRISTINA ${token.label}`}
                      aria-label={`RIPRISTINA ${token.label}`}
                      data-testid={`custom-token-reset-${token.key}`}
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Sticky Gradient Color Picker */}
        <CustomColorPicker
          meta={selectedMeta}
          value={effectiveColors[selectedMeta.key]}
          isOverridden={overriddenKeys.has(selectedMeta.key)}
          paletteColors={paletteColors}
          onChange={(nextVal, options) => handleSetToken(selectedMeta.key, nextVal, options)}
          onCommit={handleCommit}
          onReset={() => handleResetToken(selectedMeta.key)}
        />
      </div>

      <ConfirmModal
        visible={showResetConfirm}
        title="RIPRISTINA TEMA PERSONALIZZATO"
        message={
          editingCustomTheme
            ? `VUOI AZZERARE TUTTI I COLORI DEL TEMA ${editingCustomTheme.name} E TORNARE AI VALORI PREDEFINITI ${effectiveMode === 'dark' ? 'DARK' : 'LIGHT'}?`
            : `VUOI AZZERARE TUTTI I COLORI PERSONALIZZATI DELLA MODALITÀ ${effectiveMode === 'dark' ? 'DARK' : 'LIGHT'} E TORNARE AI VALORI PREDEFINITI?`
        }
        variant="danger"
        confirmText="RIPRISTINA"
        onConfirm={() => {
          handleResetPalette();
          setShowResetConfirm(false);
        }}
        onCancel={() => setShowResetConfirm(false)}
      />
    </section>
  );
};
