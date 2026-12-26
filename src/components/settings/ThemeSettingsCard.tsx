import React from 'react';
import { CopyPlus, Moon, Pencil, Plus, Sun, Trash2 } from 'lucide-react';
import themeCustomIcon from '@/assets/icons/theme-custom.svg';
import themeOledIcon from '@/assets/icons/theme-oled.svg';
import themeOrchidIcon from '@/assets/icons/theme-orchid.svg';
import themePikachuIcon from '@/assets/icons/theme-pikachu.svg';
import themeRainbowIcon from '@/assets/icons/theme-rainbow.svg';
import { ConfirmModal } from '@/components/ConfirmModal';
import { AppStorage } from '@/services/storage/app-storage';
import {
  CUSTOM_THEME_PRESETS,
  DEFAULT_LIGHT_COLORS,
  DEFAULT_OLED_COLORS,
  MAX_CUSTOM_THEMES,
  THEME_PALETTES,
  getContrastTextColor,
  getUserCustomThemeById,
  normalizeColorInput,
  resolveTheme,
  sanitizeCustomThemeName,
  THEME_TOKEN_META,
  useTheme,
  type CustomThemeEntry,
  type ThemeColors,
  type ThemeFamily,
  type ThemeMode,
  type ThemeTokenKey,
} from '@/theme';
import { CustomThemeStudio } from './CustomThemeStudio';
import { SettingsHeader, SettingsToggleRow } from './SettingsChrome';
import { ThemeLivePreview } from './ThemeLivePreview';
import settingsStyles from './settings.module.css';
import styles from './appearance.module.css';

const THEME_ICONS: Record<ThemeFamily, string> = {
  oled: themeOledIcon,
  pikachu: themePikachuIcon,
  orchid: themeOrchidIcon,
  rainbow: themeRainbowIcon,
  custom: themeCustomIcon,
};

const TOKEN_ALPHA_MAP = new Map<ThemeTokenKey, boolean>(
  THEME_TOKEN_META.map((meta) => [meta.key, meta.allowAlpha])
);

interface UnifiedThemeCardProps {
  testId: string;
  label: string;
  ariaLabel: string;
  title: string;
  colors: ThemeColors;
  isActive: boolean;
  mode: 'dark' | 'light';
  iconSrc?: string;
  isCustomCard?: boolean;
  onClick: () => void;
}

const UnifiedThemeCard: React.FC<UnifiedThemeCardProps> = ({
  testId,
  label,
  ariaLabel,
  title,
  colors,
  isActive,
  mode,
  iconSrc,
  isCustomCard = false,
  onClick,
}) => {
  const badgeContrast = getContrastTextColor(colors.primary);

  return (
    <button
      type="button"
      className={`${styles.paletteCard} ${isActive ? styles.paletteCardActive : ''} ${
        isCustomCard && !isActive ? styles.paletteCardCustom : ''
      }`}
      onClick={onClick}
      title={title}
      aria-label={ariaLabel}
      aria-pressed={isActive}
      data-testid={testId}
    >
      <div
        className={styles.paletteMiniStage}
        style={{
          backgroundColor: colors.background,
          borderColor: colors.border,
        }}
        aria-hidden="true"
      >
        <div className={styles.paletteMiniTopRow}>
          {iconSrc ? (
            <img src={iconSrc} alt="" className={styles.paletteMiniIcon} />
          ) : (
            <span className={styles.palettePresetSwatches}>
              <span
                className={styles.palettePresetSwatchDot}
                style={{ backgroundColor: colors.surface }}
              />
              <span
                className={styles.palettePresetSwatchDot}
                style={{ backgroundColor: colors.accent }}
              />
              <span
                className={styles.palettePresetSwatchDot}
                style={{ backgroundColor: colors.primary }}
              />
            </span>
          )}
          <span
            className={styles.paletteMiniPill}
            style={{ backgroundColor: colors.primary }}
          />
        </div>
        <div className={styles.paletteMiniWireframe}>
          <span
            className={styles.paletteMiniRail}
            style={{
              backgroundColor: colors.surface,
              borderColor: colors.border,
            }}
          />
          <span
            className={styles.paletteMiniCard}
            style={{
              backgroundColor: colors.card,
              borderColor: colors.borderActive,
            }}
          >
            <span
              className={styles.paletteMiniDot}
              style={{ backgroundColor: colors.primary }}
            />
            <span
              className={styles.paletteMiniBar}
              style={{ backgroundColor: colors.textSecondary }}
            />
          </span>
        </div>

        {isActive && (
          <span
            className={styles.paletteModeBadge}
            style={{
              backgroundColor: colors.primary,
              color: badgeContrast,
            }}
          >
            {mode === 'dark' ? <Moon size={9} /> : <Sun size={9} />}
            <span>{mode === 'dark' ? 'DARK' : 'LIGHT'}</span>
          </span>
        )}
      </div>

      <div className={styles.paletteCardMeta}>
        <div className={styles.paletteCardText}>
          <span className={styles.paletteCardName}>{label}</span>
          <span className={styles.paletteCardHex}>{colors.primary.toUpperCase()}</span>
        </div>
      </div>
    </button>
  );
};

export interface AppearanceSettingsViewProps {
  onBack: () => void;
}

export const AppearanceSettingsView: React.FC<AppearanceSettingsViewProps> = ({ onBack }) => {
  const {
    theme,
    family,
    mode,
    activePresetId,
    activeThemeName,
    customPalettes,
    customThemes,
    selectThemeFamily,
    selectPresetTheme,
    selectCustomTheme,
    createCustomTheme,
    updateCustomTheme,
    renameCustomTheme,
    deleteCustomTheme,
    toggleThemeMode,
    cloneCurrentThemeToCustom,
    setCustomPalette,
  } = useTheme();

  const [compactMode, setCompactMode] = React.useState<boolean>(() =>
    Boolean(AppStorage.getSettings().compactMode)
  );
  const [launchFullscreen, setLaunchFullscreen] = React.useState<boolean>(() =>
    Boolean(AppStorage.getSettings().launchPlayerFullscreen)
  );

  // Studio appears ONLY while explicitly customizing (`CUSTOM`, `PERSONALIZZA COPIA`, `NUOVO TEMA`, `MODIFICA`)
  const [studioOpen, setStudioOpen] = React.useState<boolean>(() => family === 'custom');
  const [editingCustomThemeId, setEditingCustomThemeId] = React.useState<string | null>(null);

  // Create new custom theme modal
  const [isCreateModalOpen, setIsCreateModalOpen] = React.useState(false);
  const [newThemeName, setNewThemeName] = React.useState('');
  const [newThemeMode, setNewThemeMode] = React.useState<ThemeMode>(mode);
  const [newThemeBase, setNewThemeBase] = React.useState<'active' | 'blank'>('active');
  const [createError, setCreateError] = React.useState<string | null>(null);

  // ConfirmModal for deleting a user-created custom theme
  const [themePendingDelete, setThemePendingDelete] =
    React.useState<CustomThemeEntry | null>(null);

  React.useEffect(() => {
    return AppStorage.addSettingsListener((next) => {
      setCompactMode(Boolean(next.compactMode));
      setLaunchFullscreen(Boolean(next.launchPlayerFullscreen));
    });
  }, []);

  // Close editing studio gracefully if active custom theme is deleted via remote sync
  React.useEffect(() => {
    if (editingCustomThemeId && !getUserCustomThemeById(customThemes, editingCustomThemeId)) {
      setEditingCustomThemeId(null);
      if (family !== 'custom') {
        setStudioOpen(false);
      }
    }
  }, [customThemes, editingCustomThemeId, family]);

  const corePalettes = React.useMemo(
    () => THEME_PALETTES.filter((palette) => palette.id !== 'custom'),
    []
  );
  const customPaletteMeta = React.useMemo(
    () => THEME_PALETTES.find((palette) => palette.id === 'custom')!,
    []
  );
  const modePresets = React.useMemo(
    () => CUSTOM_THEME_PRESETS.filter((preset) => preset.mode === mode),
    [mode]
  );

  const editingCustomTheme = React.useMemo(
    () =>
      editingCustomThemeId
        ? getUserCustomThemeById(customThemes, editingCustomThemeId) ?? null
        : null,
    [customThemes, editingCustomThemeId]
  );

  const activeUserTheme = React.useMemo(
    () =>
      family !== 'custom' && activePresetId
        ? getUserCustomThemeById(customThemes, activePresetId) ?? null
        : null,
    [customThemes, family, activePresetId]
  );

  const customPreviewTheme = resolveTheme('custom', mode, customPalettes[mode]);
  const isStudioVisible =
    studioOpen && (family === 'custom' || Boolean(editingCustomTheme));

  const previewTheme = React.useMemo(() => {
    if (editingCustomTheme) {
      return {
        family: 'oled' as const,
        mode: editingCustomTheme.mode,
        colors: editingCustomTheme.colors,
      };
    }
    return theme;
  }, [editingCustomTheme, theme]);

  const previewLabel = editingCustomTheme
    ? `${editingCustomTheme.name} • ${editingCustomTheme.mode.toUpperCase()}`
    : `${activeThemeName} • ${mode.toUpperCase()}`;

  const closeStudio = () => {
    setStudioOpen(false);
    setEditingCustomThemeId(null);
  };

  const handleSelectCore = (id: ThemeFamily) => {
    closeStudio();
    selectThemeFamily(id);
  };

  const handleSelectPreset = (id: string) => {
    closeStudio();
    selectPresetTheme(id);
  };

  const handleSelectCustomScratchpad = () => {
    setEditingCustomThemeId(null);
    setStudioOpen(true);
    if (family !== 'custom') {
      selectThemeFamily('custom');
    }
  };

  const handleCloneCurrent = () => {
    setEditingCustomThemeId(null);
    setStudioOpen(true);
    cloneCurrentThemeToCustom();
  };

  const handleSelectUserTheme = (entry: CustomThemeEntry) => {
    setEditingCustomThemeId(null);
    setStudioOpen(false);
    selectCustomTheme(entry.id);
  };

  const handleEditUserTheme = (entry: CustomThemeEntry) => {
    selectCustomTheme(entry.id);
    setEditingCustomThemeId(entry.id);
    setStudioOpen(true);
  };

  const handleOpenCreateModal = () => {
    setNewThemeName('');
    setNewThemeMode(mode);
    setNewThemeBase('active');
    setCreateError(null);
    setIsCreateModalOpen(true);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (customThemes.length >= MAX_CUSTOM_THEMES) {
      setCreateError(`LIMITE MASSIMO RAGGIUNTO (${MAX_CUSTOM_THEMES} TEMI).`);
      return;
    }
    const cleanName = sanitizeCustomThemeName(newThemeName);
    if (!cleanName) {
      setCreateError('INSERISCI UN NOME VALIDO PER IL TEMA.');
      return;
    }

    const baseColors: ThemeColors =
      newThemeBase === 'active'
        ? { ...theme.colors }
        : newThemeMode === 'light'
          ? { ...DEFAULT_LIGHT_COLORS }
          : { ...DEFAULT_OLED_COLORS };

    const created = createCustomTheme({
      name: cleanName,
      mode: newThemeMode,
      colors: baseColors,
      activate: true,
    });
    if (!created) {
      setCreateError('IMPOSSIBILE CREARE IL TEMA.');
      return;
    }
    setEditingCustomThemeId(created.id);
    setStudioOpen(true);
    setIsCreateModalOpen(false);
  };

  const handleConfirmDelete = () => {
    if (!themePendingDelete) return;
    const targetId = themePendingDelete.id;
    setThemePendingDelete(null);
    if (editingCustomThemeId === targetId) {
      closeStudio();
    }
    deleteCustomTheme(targetId);
  };

  const handleImportDual = (palettes: {
    dark: Partial<ThemeColors>;
    light: Partial<ThemeColors>;
  }) => {
    setEditingCustomThemeId(null);
    setStudioOpen(true);
    setCustomPalette(palettes.dark, 'dark');
    setCustomPalette(palettes.light, 'light');
  };

  const handleEditingTokenChange = (key: ThemeTokenKey, value: string) => {
    if (!editingCustomTheme) return;
    const allowAlpha = Boolean(TOKEN_ALPHA_MAP.get(key));
    const fallback = editingCustomTheme.colors[key];
    const normalized = normalizeColorInput(value, { allowAlpha, fallback });
    updateCustomTheme(editingCustomTheme.id, {
      colors: { [key]: normalized },
    });
  };

  const handleEditingTokenReset = (key: ThemeTokenKey) => {
    if (!editingCustomTheme) return;
    const base =
      editingCustomTheme.mode === 'light' ? DEFAULT_LIGHT_COLORS : DEFAULT_OLED_COLORS;
    updateCustomTheme(editingCustomTheme.id, {
      colors: { [key]: base[key] },
    });
  };

  const handleEditingPaletteReset = () => {
    if (!editingCustomTheme) return;
    const base =
      editingCustomTheme.mode === 'light' ? DEFAULT_LIGHT_COLORS : DEFAULT_OLED_COLORS;
    updateCustomTheme(editingCustomTheme.id, {
      colors: { ...base },
    });
  };

  return (
    <section aria-label="ASPETTO E TEMI" className={settingsStyles.pageContainer}>
      <SettingsHeader
        title="ASPETTO & TEMI"
        subtitle="GALLERIA TEMI, TEMI AGGIUNTIVI SINCRONIZZATI & STUDIO COLORI"
        onBack={onBack}
      />

      {/* Persistent Workspace Grid: Main Pane (Gallery + Custom Themes + Conditional Studio) + Always-Visible Sticky Preview */}
      <div className={styles.workspaceGrid}>
        <div className={styles.mainPane}>
          <div className={settingsStyles.card}>
            <h2 className={settingsStyles.cardTitle}>TEMI &amp; PALETTE DINAMICA</h2>
            <p className={settingsStyles.cardDesc}>
              SELEZIONA UN TEMA. CLICCA DI NUOVO SUL TEMA ATTIVO PER INVERTIRE MODALITÀ DARK /
              LIGHT.
            </p>

            <div className={styles.paletteCardsGrid}>
              {corePalettes.map((palette) => {
                const isActive = family === palette.id && !activePresetId;
                const previewCore = resolveTheme(palette.id, mode);

                return (
                  <UnifiedThemeCard
                    key={palette.id}
                    testId={`theme-palette-${palette.id}`}
                    label={palette.name.split(' ')[0]}
                    ariaLabel={`TEMA ${palette.name}`}
                    title={palette.name}
                    colors={previewCore.colors}
                    isActive={isActive}
                    mode={mode}
                    iconSrc={THEME_ICONS[palette.id]}
                    onClick={() => handleSelectCore(palette.id)}
                  />
                );
              })}

              {modePresets.map((preset) => {
                const isActive = family !== 'custom' && activePresetId === preset.id;

                return (
                  <UnifiedThemeCard
                    key={preset.id}
                    testId={`theme-palette-${preset.id}`}
                    label={preset.name}
                    ariaLabel={`TEMA ${preset.name}`}
                    title={preset.name}
                    colors={preset.colors}
                    isActive={isActive}
                    mode={preset.mode}
                    onClick={() => handleSelectPreset(preset.id)}
                  />
                );
              })}

              <UnifiedThemeCard
                testId="theme-palette-custom"
                label="CUSTOM"
                ariaLabel={`TEMA ${customPaletteMeta.name}`}
                title={customPaletteMeta.name}
                colors={customPreviewTheme.colors}
                isActive={family === 'custom'}
                mode={mode}
                iconSrc={THEME_ICONS.custom}
                isCustomCard
                onClick={handleSelectCustomScratchpad}
              />
            </div>

            <div className={styles.themeActionBar}>
              <button
                type="button"
                className={styles.modeToggleBtn}
                onClick={toggleThemeMode}
                data-testid="theme-toggle-mode-btn"
              >
                {mode === 'dark' ? (
                  <Moon size={14} aria-hidden="true" />
                ) : (
                  <Sun size={14} aria-hidden="true" />
                )}
                <span>MODALITÀ: {mode === 'dark' ? 'DARK' : 'LIGHT'}</span>
              </button>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={styles.createThemeBtn}
                  onClick={handleOpenCreateModal}
                  disabled={customThemes.length >= MAX_CUSTOM_THEMES}
                  data-testid="theme-create-custom-btn"
                >
                  <Plus size={14} aria-hidden="true" />
                  <span>+ NUOVO TEMA</span>
                </button>

                {activeUserTheme && (
                  <button
                    type="button"
                    className={styles.cloneBtn}
                    onClick={() => handleEditUserTheme(activeUserTheme)}
                    data-testid="theme-edit-active-custom-btn"
                  >
                    <Pencil size={13} aria-hidden="true" />
                    <span>MODIFICA TEMA</span>
                  </button>
                )}

                {family !== 'custom' && !activeUserTheme && (
                  <button
                    type="button"
                    className={styles.cloneBtn}
                    onClick={handleCloneCurrent}
                    data-testid="theme-clone-to-custom-btn"
                  >
                    <CopyPlus size={14} aria-hidden="true" />
                    <span>PERSONALIZZA COPIA</span>
                  </button>
                )}
              </div>
            </div>

            {/* User-Created Additional Themes Section (Synced via KuroSync) */}
            <div
              className={styles.customThemesSection}
              data-testid="user-custom-themes-section"
            >
              <div className={styles.customThemesHeader}>
                <span className={styles.customThemesTitle}>
                  TEMI AGGIUNTIVI CREATI ({customThemes.length} / {MAX_CUSTOM_THEMES})
                </span>
                <span className={styles.customThemesHint}>
                  SINCRONIZZATI CON KUROSYNC SU DESKTOP, MOBILE &amp; TV
                </span>
              </div>

              {customThemes.length === 0 ? (
                <div
                  className={styles.customThemesEmpty}
                  data-testid="user-custom-themes-empty"
                >
                  <span>
                    NESSUN TEMA AGGIUNTIVO CREATO. CREA IL TUO PRIMO TEMA PERSONALIZZATO.
                  </span>
                  <button
                    type="button"
                    className={styles.createThemeBtn}
                    onClick={handleOpenCreateModal}
                    data-testid="theme-create-custom-empty-btn"
                  >
                    <Plus size={13} aria-hidden="true" />
                    <span>CREA TEMA</span>
                  </button>
                </div>
              ) : (
                <div
                  className={styles.paletteCardsGrid}
                  role="group"
                  aria-label="TEMI AGGIUNTIVI CREATI"
                >
                  {customThemes.map((entry) => {
                    const isActive = family !== 'custom' && activePresetId === entry.id;
                    const badgeContrast = getContrastTextColor(entry.colors.primary);

                    return (
                      <div
                        key={entry.id}
                        className={`${styles.userThemeCard} ${
                          isActive ? styles.userThemeCardActive : ''
                        }`}
                        data-testid={`user-theme-card-${entry.id}`}
                      >
                        <button
                          type="button"
                          className={styles.userThemeSelectBtn}
                          onClick={() => handleSelectUserTheme(entry)}
                          aria-pressed={isActive}
                          aria-label={`TEMA AGGIUNTIVO ${entry.name} (${entry.mode.toUpperCase()})`}
                          data-testid={`user-theme-select-${entry.id}`}
                        >
                          <div
                            className={styles.paletteMiniStage}
                            style={{
                              backgroundColor: entry.colors.background,
                              borderColor: entry.colors.border,
                            }}
                            aria-hidden="true"
                          >
                            <div className={styles.paletteMiniTopRow}>
                              <span className={styles.palettePresetSwatches}>
                                <span
                                  className={styles.palettePresetSwatchDot}
                                  style={{ backgroundColor: entry.colors.surface }}
                                />
                                <span
                                  className={styles.palettePresetSwatchDot}
                                  style={{ backgroundColor: entry.colors.accent }}
                                />
                                <span
                                  className={styles.palettePresetSwatchDot}
                                  style={{ backgroundColor: entry.colors.primary }}
                                />
                              </span>
                              <span
                                className={styles.paletteModeBadge}
                                style={{
                                  position: 'static',
                                  backgroundColor: isActive
                                    ? entry.colors.primary
                                    : entry.colors.surface,
                                  color: isActive
                                    ? badgeContrast
                                    : entry.colors.textSecondary,
                                }}
                              >
                                {entry.mode === 'dark' ? (
                                  <Moon size={8} />
                                ) : (
                                  <Sun size={8} />
                                )}
                                <span>{entry.mode === 'dark' ? 'DARK' : 'LIGHT'}</span>
                              </span>
                            </div>
                            <div className={styles.paletteMiniWireframe}>
                              <span
                                className={styles.paletteMiniRail}
                                style={{
                                  backgroundColor: entry.colors.surface,
                                  borderColor: entry.colors.border,
                                }}
                              />
                              <span
                                className={styles.paletteMiniCard}
                                style={{
                                  backgroundColor: entry.colors.card,
                                  borderColor: entry.colors.borderActive,
                                }}
                              >
                                <span
                                  className={styles.paletteMiniDot}
                                  style={{ backgroundColor: entry.colors.primary }}
                                />
                                <span
                                  className={styles.paletteMiniBar}
                                  style={{ backgroundColor: entry.colors.textSecondary }}
                                />
                              </span>
                            </div>
                          </div>

                          <div className={styles.paletteCardMeta}>
                            <div className={styles.paletteCardText}>
                              <span className={styles.paletteCardName}>{entry.name}</span>
                              <span className={styles.paletteCardHex}>
                                {entry.colors.primary.toUpperCase()}
                              </span>
                            </div>
                          </div>
                        </button>

                        <div className={styles.userThemeActions}>
                          <button
                            type="button"
                            className={styles.userThemeEditBtn}
                            onClick={() => handleEditUserTheme(entry)}
                            aria-label={`MODIFICA TEMA ${entry.name}`}
                            data-testid={`user-theme-edit-${entry.id}`}
                          >
                            <Pencil size={10} aria-hidden="true" />
                            <span>MODIFICA</span>
                          </button>
                          <button
                            type="button"
                            className={styles.userThemeDeleteBtn}
                            onClick={() => setThemePendingDelete(entry)}
                            aria-label={`ELIMINA TEMA ${entry.name}`}
                            data-testid={`user-theme-delete-${entry.id}`}
                          >
                            <Trash2 size={11} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Conditional Custom Theme Studio — visible ONLY while customizing or editing a custom theme */}
          {isStudioVisible && (
            <CustomThemeStudio
              editingCustomTheme={
                editingCustomTheme
                  ? {
                      id: editingCustomTheme.id,
                      name: editingCustomTheme.name,
                      mode: editingCustomTheme.mode,
                    }
                  : null
              }
              resolvedColorsOverride={editingCustomTheme?.colors}
              customOverridesOverride={editingCustomTheme?.colors}
              effectiveModeOverride={editingCustomTheme?.mode}
              onRenameCustomTheme={
                editingCustomTheme
                  ? (nextName) => renameCustomTheme(editingCustomTheme.id, nextName)
                  : undefined
              }
              onRequestDeleteCustomTheme={
                editingCustomTheme
                  ? () => setThemePendingDelete(editingCustomTheme)
                  : undefined
              }
              onCloseStudio={closeStudio}
              onSetTokenOverride={
                editingCustomTheme
                  ? (key, value) => handleEditingTokenChange(key, value)
                  : undefined
              }
              onSetPaletteOverride={
                editingCustomTheme
                  ? (colors) =>
                      updateCustomTheme(editingCustomTheme.id, { colors })
                  : undefined
              }
              onImportDualOverride={handleImportDual}
              onResetTokenOverride={
                editingCustomTheme ? handleEditingTokenReset : undefined
              }
              onResetPaletteOverride={
                editingCustomTheme ? handleEditingPaletteReset : undefined
              }
            />
          )}
        </div>

        {/* Always-Visible Sticky Live Preview & WCAG Contrast Sidebar */}
        <aside className={styles.previewStickyWrap} aria-label="ANTEPRIMA TEMA FISSA">
          <ThemeLivePreview theme={previewTheme} activeLabel={previewLabel} />
        </aside>
      </div>

      {/* Desktop Window Options */}
      <div className={settingsStyles.card}>
        <h2 className={settingsStyles.cardTitle}>OPZIONI FINESTRA DESKTOP</h2>
        <div className={settingsStyles.cardsGrid}>
          <SettingsToggleRow
            title="MODALITÀ GRIGLIA COMPATTA"
            description="AUMENTA LA DENSITÀ DELLE LOCANDINE NELLE GRIGLIE SU SCHERMI DESKTOP AMPI"
            checked={compactMode}
            testId="appearance-compact-toggle"
            onChange={(next) => {
              setCompactMode(next);
              AppStorage.saveSettings({ compactMode: next });
            }}
          />
          <SettingsToggleRow
            title="AVVIA PLAYER A SCHERMO INTERO"
            description="PORTA AUTOMATICAMENTE LA FINESTRA IN FULLSCREEN QUANDO AVVII UN EPISODIO"
            checked={launchFullscreen}
            testId="appearance-fullscreen-toggle"
            onChange={(next) => {
              setLaunchFullscreen(next);
              AppStorage.saveSettings({ launchPlayerFullscreen: next });
            }}
          />
        </div>
      </div>

      {/* Create New Custom Theme Modal */}
      {isCreateModalOpen && (
        <div
          className={styles.modalBackdrop}
          role="presentation"
          onClick={() => setIsCreateModalOpen(false)}
        >
          <div
            className={styles.modalDialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-custom-theme-title"
            data-testid="create-custom-theme-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="create-custom-theme-title" className={styles.modalTitle}>
              CREA NUOVO TEMA
            </h2>

            <form
              onSubmit={handleCreateSubmit}
              style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              {createError && (
                <div
                  className={settingsStyles.errorBox}
                  role="alert"
                  data-testid="create-custom-theme-error"
                >
                  {createError}
                </div>
              )}

              <div className={styles.modalField}>
                <label htmlFor="new-custom-theme-name" className={styles.modalLabel}>
                  NOME TEMA
                </label>
                <input
                  id="new-custom-theme-name"
                  type="text"
                  value={newThemeName}
                  onChange={(e) => setNewThemeName(e.target.value)}
                  placeholder="ES. MIDNIGHT GOLD, ARDESIA..."
                  maxLength={32}
                  autoFocus
                  className={styles.modalInput}
                  data-testid="create-custom-theme-name-input"
                />
              </div>

              <div className={styles.modalField}>
                <span className={styles.modalLabel}>MODALITÀ TEMA</span>
                <div
                  className={styles.modalChoiceRow}
                  role="group"
                  aria-label="MODALITÀ NUOVO TEMA"
                >
                  {(['dark', 'light'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={newThemeMode === m}
                      className={`${styles.modalChoiceBtn} ${
                        newThemeMode === m ? styles.modalChoiceBtnActive : ''
                      }`}
                      onClick={() => setNewThemeMode(m)}
                      data-testid={`create-custom-theme-mode-${m}`}
                    >
                      {m === 'dark' ? (
                        <Moon size={13} aria-hidden="true" />
                      ) : (
                        <Sun size={13} aria-hidden="true" />
                      )}
                      <span>{m.toUpperCase()}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.modalField}>
                <span className={styles.modalLabel}>COLORI INIZIALI</span>
                <div
                  className={styles.modalChoiceRow}
                  role="group"
                  aria-label="COLORI INIZIALI NUOVO TEMA"
                >
                  <button
                    type="button"
                    aria-pressed={newThemeBase === 'active'}
                    className={`${styles.modalChoiceBtn} ${
                      newThemeBase === 'active' ? styles.modalChoiceBtnActive : ''
                    }`}
                    onClick={() => setNewThemeBase('active')}
                    data-testid="create-custom-theme-base-active"
                  >
                    COPIA TEMA ATTIVO
                  </button>
                  <button
                    type="button"
                    aria-pressed={newThemeBase === 'blank'}
                    className={`${styles.modalChoiceBtn} ${
                      newThemeBase === 'blank' ? styles.modalChoiceBtnActive : ''
                    }`}
                    onClick={() => setNewThemeBase('blank')}
                    data-testid="create-custom-theme-base-blank"
                  >
                    BASE {newThemeMode.toUpperCase()}
                  </button>
                </div>
              </div>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  className={styles.studioActionBtn}
                  onClick={() => setIsCreateModalOpen(false)}
                >
                  ANNULLA
                </button>
                <button
                  type="submit"
                  className={settingsStyles.primaryBtn}
                  style={{
                    backgroundColor: theme.colors.primary,
                    color: getContrastTextColor(theme.colors.primary),
                    minHeight: '36px',
                  }}
                  data-testid="create-custom-theme-submit-btn"
                >
                  CREA E APRI STUDIO
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Custom Theme ConfirmModal */}
      <ConfirmModal
        visible={Boolean(themePendingDelete)}
        title="ELIMINA TEMA PERSONALIZZATO"
        message={
          themePendingDelete
            ? `VUOI ELIMINARE DEFINITIVAMENTE IL TEMA "${themePendingDelete.name}"? L'ELIMINAZIONE SI PROPAGHERÀ ANCHE SU KUROSYNC.`
            : ''
        }
        variant="danger"
        confirmText="ELIMINA"
        cancelText="ANNULLA"
        onConfirm={handleConfirmDelete}
        onCancel={() => setThemePendingDelete(null)}
      />
    </section>
  );
};
