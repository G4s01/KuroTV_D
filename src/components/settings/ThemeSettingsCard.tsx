import React from 'react';
import { CopyPlus, Moon, Sun } from 'lucide-react';
import themeCustomIcon from '@/assets/icons/theme-custom.svg';
import themeOledIcon from '@/assets/icons/theme-oled.svg';
import themeOrchidIcon from '@/assets/icons/theme-orchid.svg';
import themePikachuIcon from '@/assets/icons/theme-pikachu.svg';
import themeRainbowIcon from '@/assets/icons/theme-rainbow.svg';
import { AppStorage } from '@/services/storage/app-storage';
import {
  CUSTOM_THEME_PRESETS,
  THEME_PALETTES,
  getContrastTextColor,
  resolveTheme,
  useTheme,
  type ThemeColors,
  type ThemeFamily,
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
    customPalettes,
    selectThemeFamily,
    selectPresetTheme,
    toggleThemeMode,
    cloneCurrentThemeToCustom,
  } = useTheme();
  const [compactMode, setCompactMode] = React.useState<boolean>(() =>
    Boolean(AppStorage.getSettings().compactMode)
  );
  const [launchFullscreen, setLaunchFullscreen] = React.useState<boolean>(() =>
    Boolean(AppStorage.getSettings().launchPlayerFullscreen)
  );

  React.useEffect(() => {
    return AppStorage.addSettingsListener((next) => {
      setCompactMode(Boolean(next.compactMode));
      setLaunchFullscreen(Boolean(next.launchPlayerFullscreen));
    });
  }, []);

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

  const customPreviewTheme = resolveTheme('custom', mode, customPalettes[mode]);

  return (
    <section aria-label="ASPETTO E TEMI" className={settingsStyles.pageContainer}>
      <SettingsHeader
        title="ASPETTO & TEMI"
        subtitle="GALLERIA TEMI, STUDIO COLORI PERSONALIZZATO & FINESTRA DESKTOP"
        onBack={onBack}
      />

      {/* Top Row: Unified Theme Gallery + Sticky Live Preview */}
      <div className={styles.topGrid}>
        <div className={settingsStyles.card}>
          <h2 className={settingsStyles.cardTitle}>TEMI &amp; PALETTE DINAMICA</h2>
          <p className={settingsStyles.cardDesc}>
            SELEZIONA UN TEMA. CLICCA DI NUOVO SUL TEMA ATTIVO PER INVERTIRE MODALITÀ DARK / LIGHT.
          </p>

          <div className={styles.paletteCardsGrid}>
            {corePalettes.map((palette) => {
              const isActive = family === palette.id && !activePresetId;
              const previewTheme = resolveTheme(palette.id, mode);

              return (
                <UnifiedThemeCard
                  key={palette.id}
                  testId={`theme-palette-${palette.id}`}
                  label={palette.name.split(' ')[0]}
                  ariaLabel={`TEMA ${palette.name}`}
                  title={palette.name}
                  colors={previewTheme.colors}
                  isActive={isActive}
                  mode={mode}
                  iconSrc={THEME_ICONS[palette.id]}
                  onClick={() => selectThemeFamily(palette.id)}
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
                  onClick={() => selectPresetTheme(preset.id)}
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
              onClick={() => selectThemeFamily('custom')}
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

            {family !== 'custom' && (
              <button
                type="button"
                className={styles.cloneBtn}
                onClick={cloneCurrentThemeToCustom}
                data-testid="theme-clone-to-custom-btn"
              >
                <CopyPlus size={14} aria-hidden="true" />
                <span>PERSONALIZZA COPIA</span>
              </button>
            )}
          </div>
        </div>

        <div className={styles.previewStickyWrap}>
          <ThemeLivePreview theme={theme} />
        </div>
      </div>

      {/* Expandable Full Custom Theme Studio (only when CUSTOM is selected) */}
      {family === 'custom' && <CustomThemeStudio />}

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
    </section>
  );
};
