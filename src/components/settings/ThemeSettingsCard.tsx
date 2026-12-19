import React from 'react';
import { Moon, Sun } from 'lucide-react';
import themeCustomIcon from '@/assets/icons/theme-custom.svg';
import themeOledIcon from '@/assets/icons/theme-oled.svg';
import themeOrchidIcon from '@/assets/icons/theme-orchid.svg';
import themePikachuIcon from '@/assets/icons/theme-pikachu.svg';
import themeRainbowIcon from '@/assets/icons/theme-rainbow.svg';
import { AppStorage } from '@/services/storage/app-storage';
import {
  THEME_PALETTES,
  getContrastTextColor,
  useTheme,
  type ThemeFamily,
} from '@/theme';
import { SettingsHeader, SettingsToggleRow } from './SettingsChrome';
import styles from './settings.module.css';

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
  const { theme, family, mode, customColor, selectThemeFamily, setCustomColor, toggleThemeMode } =
    useTheme();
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

  const primaryContrast = getContrastTextColor(theme.colors.primary);

  return (
    <section aria-label="ASPETTO E TEMI" className={styles.pageContainer}>
      <SettingsHeader
        title="ASPETTO & TEMI"
        subtitle="PALETTE OLED PURA, CONTRASTO YIQ E FINESTRA DESKTOP"
        onBack={onBack}
      />

      <div className={styles.cardsGrid}>
        <div className={styles.card}>
          <h2 className={styles.cardTitle}>TEMA OLED &amp; PALETTE DINAMICA</h2>
          <p className={styles.cardDesc}>
            SELEZIONA UNA PALETTE. CLICCA DI NUOVO SUL TEMA ATTIVO PER INVERTIRE DARK OLED / LIGHT ALTO CONTRASTO.
          </p>

          <div className={styles.themeGrid}>
            {THEME_PALETTES.map((palette) => {
              const isActive = family === palette.id;
              return (
                <button
                  key={palette.id}
                  type="button"
                  className={`${styles.themeBtn} ${isActive ? styles.themeBtnActive : ''}`}
                  onClick={() => selectThemeFamily(palette.id)}
                  title={palette.name}
                  aria-label={`TEMA ${palette.name}`}
                  aria-pressed={isActive}
                  data-testid={`theme-palette-${palette.id}`}
                >
                  <img
                    src={THEME_ICONS[palette.id]}
                    alt=""
                    className={styles.themeIcon}
                    aria-hidden="true"
                  />
                  <span className={styles.themeLabel}>{palette.name.split(' ')[0]}</span>
                  {isActive && (
                    <span className={styles.modeBadge} aria-hidden="true">
                      {mode === 'dark' ? <Moon size={11} /> : <Sun size={11} />}
                    </span>
                  )}
                </button>
              );
            })}

            {family === 'custom' && (
              <label className={styles.colorPickerLabel} title="COLORE PERSONALIZZATO">
                <span>COLORE HEX</span>
                <input
                  type="color"
                  value={customColor}
                  onChange={(e) => setCustomColor(e.target.value)}
                  aria-label="COLORE TEMA PERSONALIZZATO"
                  data-testid="theme-custom-color-input"
                />
              </label>
            )}
          </div>

          <div className={`${styles.inputRow} ${styles.cardFooter}`}>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={toggleThemeMode}
              data-testid="theme-toggle-mode-btn"
            >
              {mode === 'dark' ? <Moon size={14} aria-hidden="true" /> : <Sun size={14} aria-hidden="true" />}
              <span>MODALITÀ: {mode === 'dark' ? 'DARK OLED' : 'LIGHT ALTO CONTRASTO'}</span>
            </button>

            <span
              className={styles.contrastPreview}
              style={{ backgroundColor: theme.colors.primary, color: primaryContrast }}
            >
              ACCENTO ATTIVO ({theme.colors.primary.toUpperCase()}) • YIQ {primaryContrast.toUpperCase()}
            </span>
          </div>
        </div>

        <div className={styles.card}>
          <h2 className={styles.cardTitle}>OPZIONI FINESTRA DESKTOP</h2>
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
