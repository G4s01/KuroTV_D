import { getContrastTextColor, mixRgb, parseColorToRgba, rgbToHex } from './colorUtils';
import {
  DEFAULT_LIGHT_COLORS,
  DEFAULT_OLED_COLORS,
  ORCHID_DARK_COLORS,
  ORCHID_LIGHT_COLORS,
  PIKACHU_DARK_COLORS,
  PIKACHU_LIGHT_COLORS,
  RAINBOW_DARK_COLORS,
  RAINBOW_LIGHT_COLORS,
  THEME_PALETTES,
  sanitizeCustomThemeColors,
  type ThemeColors,
  type ThemeFamily,
  type ThemeMode,
  type ThemePaletteMeta,
} from './customPresets';

export {
  DEFAULT_LIGHT_COLORS,
  DEFAULT_LIGHT_COLORS as DEFAULT_OLED_LIGHT_COLORS,
  DEFAULT_OLED_COLORS,
  DEFAULT_OLED_COLORS as DEFAULT_OLED_DARK_COLORS,
  ORCHID_DARK_COLORS,
  ORCHID_LIGHT_COLORS,
  PIKACHU_DARK_COLORS,
  PIKACHU_LIGHT_COLORS,
  RAINBOW_DARK_COLORS,
  RAINBOW_LIGHT_COLORS,
  THEME_PALETTES,
  getContrastTextColor,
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

export function normalizeHexColor(input?: string | null, fallback = '#3B82F6'): string {
  if (!input || typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^[0-9A-Fa-f]{6}$/.test(trimmed)) return `#${trimmed.toUpperCase()}`;
  return fallback;
}

export function resolveTheme(
  family: ThemeFamily,
  mode: ThemeMode,
  customOverridesOrPrimary: string | Partial<ThemeColors> = '#3B82F6'
): AppTheme {
  const base = mode === 'light' ? DEFAULT_LIGHT_COLORS : DEFAULT_OLED_COLORS;

  let override: Partial<ThemeColors> = {};
  switch (family) {
    case 'pikachu':
      override = mode === 'light' ? PIKACHU_LIGHT_COLORS : PIKACHU_DARK_COLORS;
      break;
    case 'orchid':
      override = mode === 'light' ? ORCHID_LIGHT_COLORS : ORCHID_DARK_COLORS;
      break;
    case 'rainbow':
      override = mode === 'light' ? RAINBOW_LIGHT_COLORS : RAINBOW_DARK_COLORS;
      break;
    case 'custom': {
      const defaultCustomPrimary = mode === 'light' ? '#2563EB' : '#3B82F6';
      if (typeof customOverridesOrPrimary === 'string') {
        const hex = normalizeHexColor(customOverridesOrPrimary, defaultCustomPrimary);
        override = {
          primary: hex,
          primaryHover: hex,
          accent: hex,
          focusRing: hex,
          borderActive: hex,
        };
      } else {
        const sanitized = sanitizeCustomThemeColors(customOverridesOrPrimary);
        const effectivePrimary = sanitized.primary ?? defaultCustomPrimary;
        override = {
          primary: effectivePrimary,
          primaryHover: sanitized.primaryHover ?? effectivePrimary,
          accent: sanitized.accent ?? effectivePrimary,
          focusRing: sanitized.focusRing ?? effectivePrimary,
          borderActive: sanitized.borderActive ?? effectivePrimary,
          ...sanitized,
        };
      }
      break;
    }
    case 'oled':
    default:
      override = {};
      break;
  }

  return {
    family,
    mode,
    colors: {
      ...base,
      ...override,
    },
  };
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
