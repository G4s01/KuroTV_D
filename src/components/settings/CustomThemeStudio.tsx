import React from 'react';
import {
  Check,
  Code2,
  Copy,
  Moon,
  RotateCcw,
  Sparkles,
  Sun,
  Upload,
} from 'lucide-react';
import { ConfirmModal } from '@/components/ConfirmModal';
import {
  CUSTOM_THEME_PRESETS,
  THEME_TOKEN_GROUPS,
  THEME_TOKEN_META,
  deriveAccentTokens,
  getContrastBadge,
  getContrastRatio,
  getContrastTextColor,
  sanitizeCustomThemeColors,
  useTheme,
  type ThemeTokenGroupId,
  type ThemeTokenKey,
} from '@/theme';
import { CustomColorPicker } from './CustomColorPicker';
import settingsStyles from './settings.module.css';
import styles from './appearance.module.css';

type FilterGroup = 'all' | ThemeTokenGroupId;

export const CustomThemeStudio: React.FC = () => {
  const {
    theme,
    mode,
    customColors,
    setCustomToken,
    commitCustomPalette,
    setCustomPalette,
    applyCustomPreset,
    resetCustomToken,
    resetCustomPalette,
  } = useTheme();

  const [selectedTokenKey, setSelectedTokenKey] = React.useState<ThemeTokenKey>('primary');
  const [activeGroup, setActiveGroup] = React.useState<FilterGroup>('all');
  const [showJsonDrawer, setShowJsonDrawer] = React.useState(false);
  const [jsonDraft, setJsonDraft] = React.useState('');
  const [jsonError, setJsonError] = React.useState<string | null>(null);
  const [jsonNotice, setJsonNotice] = React.useState<string | null>(null);
  const [copiedJson, setCopiedJson] = React.useState(false);
  const [showResetConfirm, setShowResetConfirm] = React.useState(false);

  const primaryContrast = getContrastTextColor(theme.colors.primary);
  const overriddenKeys = React.useMemo(
    () => new Set(Object.keys(customColors) as ThemeTokenKey[]),
    [customColors]
  );

  const matchingPresets = React.useMemo(
    () => CUSTOM_THEME_PRESETS.filter((preset) => preset.mode === mode),
    [mode]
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
      theme.colors.primary,
      theme.colors.accent,
      theme.colors.background,
      theme.colors.card,
      theme.colors.surface,
      theme.colors.border,
      theme.colors.text,
      theme.colors.success,
    ],
    [theme.colors]
  );

  const handleAutoDerive = () => {
    const derived = deriveAccentTokens(theme.colors.primary, mode);
    setCustomPalette(
      {
        ...customColors,
        ...derived,
      },
      mode
    );
  };

  const openJsonDrawer = () => {
    const nextOpen = !showJsonDrawer;
    setShowJsonDrawer(nextOpen);
    setJsonError(null);
    setJsonNotice(null);
    if (nextOpen) {
      setJsonDraft(JSON.stringify({ version: 1, mode, colors: theme.colors }, null, 2));
    }
  };

  const handleCopyJson = async () => {
    const payload = JSON.stringify({ version: 1, mode, colors: theme.colors }, null, 2);
    setJsonDraft(payload);
    try {
      await navigator.clipboard?.writeText(payload);
      setCopiedJson(true);
      setJsonNotice('PALETTE JSON COPIATA NEGLI APPUNTI.');
      setJsonError(null);
      window.setTimeout(() => setCopiedJson(false), 1600);
    } catch {
      setJsonNotice('COPIA IL TESTO JSON QUI SOPRA MANUALMENTE.');
    }
  };

  const handleImportJson = () => {
    setJsonError(null);
    setJsonNotice(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonDraft);
    } catch {
      setJsonError('JSON NON VALIDO. CONTROLLA PARENTESI E VIRGOLE.');
      return;
    }

    const rawObj =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    if (!rawObj) {
      setJsonError('IL JSON DEVE ESSERE UN OGGETTO CON I COLORI DEL TEMA.');
      return;
    }

    const candidateColors =
      rawObj.colors && typeof rawObj.colors === 'object' && !Array.isArray(rawObj.colors)
        ? rawObj.colors
        : rawObj;
    const sanitized = sanitizeCustomThemeColors(candidateColors);
    const count = Object.keys(sanitized).length;
    if (count === 0) {
      setJsonError('NESSUN TOKEN COLORE VALIDO TROVATO NEL JSON.');
      return;
    }

    const targetMode =
      rawObj.mode === 'light' || rawObj.mode === 'dark' ? rawObj.mode : mode;
    setCustomPalette(sanitized, targetMode);
    setJsonNotice(`IMPORTATI ${count} COLORI IN CUSTOM ${targetMode.toUpperCase()}.`);
  };

  const getTokenContrastBadge = (tokenKey: ThemeTokenKey) => {
    const meta = THEME_TOKEN_META.find((t) => t.key === tokenKey);
    if (!meta?.contrastAgainst) return null;
    if (meta.contrastAgainst === 'primaryContrast') {
      const ratio = getContrastRatio(getContrastTextColor(theme.colors.primary), theme.colors.primary);
      return getContrastBadge(ratio);
    }
    const bgColor = theme.colors[meta.contrastAgainst];
    return getContrastBadge(getContrastRatio(theme.colors[tokenKey], bgColor));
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
            <h2 className={styles.studioTitle}>STUDIO TEMA PERSONALIZZATO</h2>
            <span
              className={styles.studioModePill}
              style={{
                backgroundColor: theme.colors.primary,
                color: primaryContrast,
              }}
            >
              {mode === 'dark' ? <Moon size={11} aria-hidden="true" /> : <Sun size={11} aria-hidden="true" />}
              <span>{mode === 'dark' ? 'MODIFICA DARK' : 'MODIFICA LIGHT'}</span>
            </span>
          </div>
          <p className={styles.studioSubtitle}>
            {overriddenKeys.size} / {THEME_TOKEN_META.length} TOKEN PERSONALIZZATI • TUTTE LE VARIABILI CSS SONO MODIFICABILI LIVE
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
        </div>
      </div>

      {/* Inline JSON Export / Import Panel */}
      {showJsonDrawer && (
        <div className={styles.jsonDrawer} data-testid="custom-json-drawer">
          <span className={styles.sectionMicroLabel}>
            ESPORTA O IMPORTA LA PALETTE COMPLETA (JSON)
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
            <div className={settingsStyles.errorBox} role="alert" data-testid="custom-json-error">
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
              onClick={handleCopyJson}
              data-testid="custom-json-copy-btn"
            >
              {copiedJson ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              <span>{copiedJson ? 'COPIATO' : 'COPIA JSON'}</span>
            </button>
            <button
              type="button"
              className={settingsStyles.primaryBtn}
              style={{
                backgroundColor: theme.colors.primary,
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

      {/* Curated Presets Strip */}
      <div className={styles.presetSection}>
        <span className={styles.sectionMicroLabel}>
          PRESET RAPIDI ({mode === 'dark' ? 'SCURI' : 'CHIARI'})
        </span>
        <div className={styles.presetStrip}>
          {matchingPresets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={styles.presetChip}
              onClick={() => applyCustomPreset(preset)}
              data-testid={`custom-preset-${preset.id}`}
            >
              <span className={styles.presetDots} aria-hidden="true">
                <span className={styles.presetDot} style={{ backgroundColor: preset.colors.background }} />
                <span className={styles.presetDot} style={{ backgroundColor: preset.colors.surface }} />
                <span className={styles.presetDot} style={{ backgroundColor: preset.colors.primary }} />
              </span>
              <span>{preset.name}</span>
            </button>
          ))}
        </div>
      </div>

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
                      backgroundColor: theme.colors.primary,
                      borderColor: theme.colors.primary,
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
                          backgroundColor: theme.colors.primary,
                          borderColor: theme.colors.primary,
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
              const tokenValue = theme.colors[token.key];
              const isSelected = selectedMeta.key === token.key;
              const isOverridden = overriddenKeys.has(token.key);
              const contrastBadge = getTokenContrastBadge(token.key);
              const badgeColor =
                contrastBadge?.level === 'AAA' || contrastBadge?.level === 'AA'
                  ? theme.colors.success
                  : contrastBadge?.level === 'AA*'
                    ? theme.colors.warning
                    : theme.colors.error;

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
                              style={{ backgroundColor: theme.colors.primary }}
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
                      onClick={() => resetCustomToken(token.key)}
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
          value={theme.colors[selectedMeta.key]}
          isOverridden={overriddenKeys.has(selectedMeta.key)}
          paletteColors={paletteColors}
          onChange={(nextVal, options) => setCustomToken(selectedMeta.key, nextVal, options)}
          onCommit={commitCustomPalette}
          onReset={() => resetCustomToken(selectedMeta.key)}
        />
      </div>

      <ConfirmModal
        visible={showResetConfirm}
        title="RIPRISTINA TEMA PERSONALIZZATO"
        message={`VUOI AZZERARE TUTTI I COLORI PERSONALIZZATI DELLA MODALITÀ ${mode === 'dark' ? 'DARK' : 'LIGHT'} E TORNARE AI VALORI PREDEFINITI?`}
        variant="danger"
        confirmText="RIPRISTINA"
        onConfirm={() => {
          resetCustomPalette(mode);
          setShowResetConfirm(false);
        }}
        onCancel={() => setShowResetConfirm(false)}
      />
    </section>
  );
};
