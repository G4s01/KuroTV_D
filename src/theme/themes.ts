import {
  DEFAULT_DARK_COLORS,
  DEFAULT_LIGHT_COLORS,
  DEFAULT_OLED_COLORS,
  DEFAULT_OLED_DARK_COLORS,
  DEFAULT_OLED_LIGHT_COLORS,
  ORCHID_DARK_COLORS,
  ORCHID_LIGHT_COLORS,
  PIKACHU_DARK_COLORS,
  PIKACHU_LIGHT_COLORS,
  RAINBOW_DARK_COLORS,
  RAINBOW_LIGHT_COLORS,
  THEME_PALETTES,
  getContrastTextColor,
  mixRgb,
  normalizeHexColor,
  parseColorToRgba,
  resolveTheme,
  rgbToHex,
  sanitizeCustomThemeColors,
  type ThemeColors,
  type ThemeFamily,
  type ThemeMode,
  type ThemePaletteMeta,
} from '@kurotv/common/themes';

export {
  DEFAULT_DARK_COLORS,
  DEFAULT_LIGHT_COLORS,
  DEFAULT_OLED_COLORS,
  DEFAULT_OLED_DARK_COLORS,
  DEFAULT_OLED_LIGHT_COLORS,
  ORCHID_DARK_COLORS,
  ORCHID_LIGHT_COLORS,
  PIKACHU_DARK_COLORS,
  PIKACHU_LIGHT_COLORS,
  RAINBOW_DARK_COLORS,
  RAINBOW_LIGHT_COLORS,
  THEME_PALETTES,
  getContrastTextColor,
  normalizeHexColor,
  resolveTheme,
  sanitizeCustomThemeColors,
  type ThemeColors,
  type ThemeFamily,
  type ThemeMode,
  type ThemePaletteMeta,
};

export interface AppTheme {
  family: ThemeFamily;
  mode: ThemeMode;
  colors: ThemeColors;
}

export function syncThemeCssVariables(theme: AppTheme): void {
  if (typeof document === 'undefined') return;

  const root = document.documentElement;
  const { colors, mode, family } = theme;

  root.setAttribute('data-theme-mode', mode);
  root.setAttribute('data-theme-family', family);
  root.style.backgroundColor = colors.background;

  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', mode);
  }

  const surfaceRgb = parseColorToRgba(colors.surface) ?? { r: 23, g: 23, b: 23, a: 1 };
  const textRgb = parseColorToRgba(colors.text) ?? { r: 255, g: 255, b: 255, a: 1 };
  const surfaceElevated = rgbToHex(mixRgb(surfaceRgb, textRgb, mode === 'dark' ? 0.08 : 0.05));

  const vars: Record<string, string> = {
    '--kuro-bg': colors.background,
    '--kuro-card': colors.card,
    '--kuro-surface': colors.surface,
    '--kuro-surface-subtle': colors.surfaceSubtle,
    '--kuro-surface-elevated': surfaceElevated,
    '--kuro-border': colors.border,
    '--kuro-border-active': colors.borderActive,
    '--kuro-text': colors.text,
    '--kuro-text-secondary': colors.textSecondary,
    '--kuro-text-muted': colors.textMuted,
    '--kuro-primary': colors.primary,
    '--kuro-primary-hover': colors.primaryHover,
    '--kuro-primary-contrast': getContrastTextColor(colors.primary),
    '--kuro-accent': colors.accent,
    '--kuro-focus-ring': colors.focusRing,
    '--kuro-focus-card': colors.focusCard,
    '--kuro-focus-glow': colors.focusGlow,
    '--kuro-error': colors.error,
    '--kuro-success': colors.success,
    '--kuro-warning': colors.warning,
    '--kuro-overlay': colors.overlay,
  };

  for (const [key, value] of Object.entries(vars)) {
    root.style.setProperty(key, value);
  }
}
