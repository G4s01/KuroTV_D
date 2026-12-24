import React from 'react';
import { CopyPlus, Moon, Sun } from 'lucide-react';
import themeCustomIcon from '@/assets/icons/theme-custom.svg';
import themeOledIcon from '@/assets/icons/theme-oled.svg';
import themeOrchidIcon from '@/assets/icons/theme-orchid.svg';
import themePikachuIcon from '@/assets/icons/theme-pikachu.svg';
import themeRainbowIcon from '@/assets/icons/theme-rainbow.svg';
import { AppStorage } from '@/services/storage/app-storage';
import {
  THEME_PALETTES,
  getContrastTextColor,
  resolveTheme,
  useTheme,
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

export interface AppearanceSettingsViewProps {
  onBack: () => void;
}

export const AppearanceSettingsView: React.FC<AppearanceSettingsViewProps> = ({ onBack }) => {
  const {
    theme,
    family,
    mode,
    customPalettes,
    selectThemeFamily,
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

  return (
    <section aria-label="ASPETTO E TEMI" className={settingsStyles.pageContainer}>
      <SettingsHeader
        title="ASPETTO & TEMI"
        subtitle="PALETTE OLED PURA, STUDIO COLORI PERSONALIZZATO & FINESTRA DESKTOP"
        onBack={onBack}
      />

      {/* Top Row: Modern Palette Selector + Live Interface Preview */}
      <div className={styles.topGrid}>
        <div className={settingsStyles.card}>
          <h2 className={settingsStyles.cardTitle}>TEMA OLED &amp; PALETTE DINAMICA</h2>
          <p className={settingsStyles.cardDesc}>
            SELEZIONA UNA PALETTE. CLICCA DI NUOVO SUL TEMA ATTIVO PER INVERTIRE DARK OLED / LIGHT ALTO CONTRASTO.
          </p>

          <div className={styles.paletteCardsGrid}>
            {THEME_PALETTES.map((palette) => {
              const isActive = family === palette.id;
              const cardMode = isActive ? mode : 'dark';
              const previewTheme = resolveTheme(
                palette.id,
                cardMode,
                palette.id === 'custom' ? customPalettes[cardMode] : undefined
              );
              const badgeContrast = getContrastTextColor(previewTheme.colors.primary);

              return (
                <button
                  key={palette.id}
                  type="button"
                  className={`${styles.paletteCard} ${isActive ? styles.paletteCardActive : ''}`}
                  onClick={() => selectThemeFamily(palette.id)}
                  title={palette.name}
                  aria-label={`TEMA ${palette.name}`}
                  aria-pressed={isActive}
                  data-testid={`theme-palette-${palette.id}`}
                >
                  <div
                    className={styles.paletteMiniStage}
                    style={{
                      backgroundColor: previewTheme.colors.background,
                      borderColor: previewTheme.colors.border,
                    }}
                    aria-hidden="true"
                  >
                    <div className={styles.paletteMiniTopRow}>
                      <img
                        src={THEME_ICONS[palette.id]}
                        alt=""
                        className={styles.paletteMiniIcon}
                      />
                      <span
                        className={styles.paletteMiniPill}
                        style={{ backgroundColor: previewTheme.colors.primary }}
                      />
                    </div>
                    <div className={styles.paletteMiniWireframe}>
                      <span
                        className={styles.paletteMiniRail}
                        style={{
                          backgroundColor: previewTheme.colors.surface,
                          borderColor: previewTheme.colors.border,
                        }}
                      />
                      <span
                        className={styles.paletteMiniCard}
                        style={{
                          backgroundColor: previewTheme.colors.card,
                          borderColor: previewTheme.colors.borderActive,
                        }}
                      >
                        <span
                          className={styles.paletteMiniDot}
                          style={{ backgroundColor: previewTheme.colors.primary }}
                        />
                        <span
                          className={styles.paletteMiniBar}
                          style={{ backgroundColor: previewTheme.colors.textSecondary }}
                        />
                      </span>
                    </div>

                    {isActive && (
                      <span
                        className={styles.paletteModeBadge}
                        style={{
                          backgroundColor: previewTheme.colors.primary,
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
                      <span className={styles.paletteCardName}>
                        {palette.id === 'custom' ? 'CUSTOM' : palette.name.split(' ')[0]}
                      </span>
                      <span className={styles.paletteCardHex}>
                        {previewTheme.colors.primary.toUpperCase()}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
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
              <span>MODALITÀ: {mode === 'dark' ? 'DARK OLED' : 'LIGHT ALTO CONTRASTO'}</span>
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

        <ThemeLivePreview theme={theme} />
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
