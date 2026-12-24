import { mixRgb, normalizeColorInput, parseColorToRgba, rgbToHex } from './colorUtils';
import { THEME_TOKEN_META } from './customPresets';

export type ThemeFamily = 'oled' | 'pikachu' | 'orchid' | 'rainbow' | 'custom';
export type ThemeMode = 'dark' | 'light';

export interface ThemeColors {
  background: string;
  card: string;
  surface: string;
  surfaceSubtle: string;
  border: string;
  borderActive: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  primary: string;
  primaryHover: string;
  accent: string;
  focusGlow: string;
  focusRing: string;
  focusCard: string;
  error: string;
  success: string;
  warning: string;
  overlay: string;
}

export interface AppTheme {
  family: ThemeFamily;
  mode: ThemeMode;
  colors: ThemeColors;
}

export interface ThemePaletteMeta {
  id: ThemeFamily;
  name: string;
  previewColor: string;
  darkPrimary: string;
  lightPrimary: string;
}

export const THEME_PALETTES: readonly ThemePaletteMeta[] = [
  {
    id: 'oled',
    name: 'OLED PURO',
    previewColor: '#E50914',
    darkPrimary: '#E50914',
    lightPrimary: '#E50914',
  },
  {
    id: 'pikachu',
    name: 'PIKACHU',
    previewColor: '#FAD61D',
    darkPrimary: '#FAD61D',
    lightPrimary: '#F62D14',
  },
  {
    id: 'orchid',
    name: 'ORCHIDEA',
    previewColor: '#E941FB',
    darkPrimary: '#E941FB',
    lightPrimary: '#9334C2',
  },
  {
    id: 'rainbow',
    name: 'RAINBOW',
    previewColor: '#73FEC8',
    darkPrimary: '#73FEC8',
    lightPrimary: '#FB6EFF',
  },
  {
    id: 'custom',
    name: 'PERSONALIZZATO',
    previewColor: '#3B82F6',
    darkPrimary: '#3B82F6',
    lightPrimary: '#2563EB',
  },
];

export const DEFAULT_OLED_DARK_COLORS: Readonly<ThemeColors> = Object.freeze({
  background: '#000000',
  card: '#0D0D0D',
  surface: '#171717',
  surfaceSubtle: '#262626',
  border: '#2A2A2A',
  borderActive: '#E50914',
  text: '#FFFFFF',
  textSecondary: '#A3A3A3',
  textMuted: '#737373',
  primary: '#E50914',
  primaryHover: '#F40612',
  accent: '#E50914',
  focusGlow: 'transparent',
  focusRing: '#E50914',
  focusCard: '#171717',
  error: '#EF4444',
  success: '#10B981',
  warning: '#F59E0B',
  overlay: 'rgba(0, 0, 0, 0.85)',
});

export const DEFAULT_OLED_LIGHT_COLORS: Readonly<ThemeColors> = Object.freeze({
  background: '#FFFFFF',
  card: '#F5F5F5',
  surface: '#EEEEEE',
  surfaceSubtle: '#E0E0E0',
  border: '#CCCCCC',
  borderActive: '#000000',
  text: '#000000',
  textSecondary: '#4A4A4A',
  textMuted: '#6B6B6B',
  primary: '#E50914',
  primaryHover: '#D00812',
  accent: '#E50914',
  focusGlow: 'rgba(0, 0, 0, 0.2)',
  focusRing: '#000000',
  focusCard: '#E2E2E2',
  error: '#DC2626',
  success: '#059669',
  warning: '#D97706',
  overlay: 'rgba(255, 255, 255, 0.85)',
});

export const PIKACHU_DARK_COLORS: Readonly<Partial<ThemeColors>> = Object.freeze({
  primary: '#FAD61D',
  primaryHover: '#E19720',
  accent: '#FAD61D',
  focusRing: '#FAD61D',
  focusCard: '#241E00',
  error: '#F62D14',
  warning: '#E19720',
  text: '#FFFFFF',
  textSecondary: '#D4D4D4',
  textMuted: '#A3A3A3',
  background: '#000000',
  card: '#0D0D0D',
  surface: '#171717',
  surfaceSubtle: '#262626',
  border: '#333333',
  borderActive: '#FAD61D',
});

export const PIKACHU_LIGHT_COLORS: Readonly<Partial<ThemeColors>> = Object.freeze({
  primary: '#F62D14',
  primaryHover: '#811E09',
  accent: '#F62D14',
  focusRing: '#811E09',
  focusCard: '#FEF3C7',
  error: '#F62D14',
  warning: '#E19720',
  text: '#000000',
  textSecondary: '#374151',
  textMuted: '#6B7280',
  background: '#FFFFFF',
  card: '#FFFBEB',
  surface: '#FEF3C7',
  surfaceSubtle: '#FDE68A',
  border: '#FAD61D',
  borderActive: '#811E09',
});

export const ORCHID_DARK_COLORS: Readonly<Partial<ThemeColors>> = Object.freeze({
  primary: '#E941FB',
  primaryHover: '#6A26F2',
  accent: '#E941FB',
  focusRing: '#E941FB',
  focusCard: '#1E0F3D',
  error: '#E8114E',
  warning: '#F59E0B',
  text: '#F5F1E6',
  textSecondary: '#D4CEE8',
  textMuted: '#8B82A8',
  background: '#000000',
  card: '#0D0D0D',
  surface: '#171717',
  surfaceSubtle: '#331A84',
  border: '#331A84',
  borderActive: '#E941FB',
});

export const ORCHID_LIGHT_COLORS: Readonly<Partial<ThemeColors>> = Object.freeze({
  primary: '#9334C2',
  primaryHover: '#BB55D3',
  accent: '#DB6ED6',
  focusRing: '#9334C2',
  focusCard: '#C1E6EC',
  error: '#E8114E',
  warning: '#D97706',
  text: '#1A0B2E',
  textSecondary: '#4A3E56',
  textMuted: '#6B6278',
  background: '#E9EDF0',
  card: '#FFFFFF',
  surface: '#F4F8FA',
  surfaceSubtle: '#C1E6EC',
  border: '#DB6ED6',
  borderActive: '#9334C2',
});

export const RAINBOW_DARK_COLORS: Readonly<Partial<ThemeColors>> = Object.freeze({
  primary: '#73FEC8',
  primaryHover: '#81DBFF',
  accent: '#73FEC8',
  focusRing: '#73FEC8',
  focusCard: '#132B25',
  error: '#FF575B',
  warning: '#FEA55D',
  text: '#FAFEDD',
  textSecondary: '#81DBFF',
  textMuted: '#64B5D6',
  background: '#000000',
  card: '#0D0D0D',
  surface: '#171717',
  surfaceSubtle: '#1A2936',
  border: '#1E3A4B',
  borderActive: '#73FEC8',
});

export const RAINBOW_LIGHT_COLORS: Readonly<Partial<ThemeColors>> = Object.freeze({
  primary: '#FB6EFF',
  primaryHover: '#FF575B',
  accent: '#FB6EFF',
  focusRing: '#FB6EFF',
  focusCard: '#EAF8FF',
  error: '#FF575B',
  warning: '#FEA55D',
  text: '#1A202C',
  textSecondary: '#4A5568',
  textMuted: '#5A6577',
  background: '#FAFEDD',
  card: '#FFFFFF',
  surface: '#F4F9EA',
  surfaceSubtle: '#E2FBEF',
  border: '#81DBFF',
  borderActive: '#FB6EFF',
});

/**
 * Computes high-contrast foreground text color (#000000 or #FFFFFF)
 * from a hex background color using YIQ perceptual luminance.
 */
export function getContrastTextColor(hexColor?: string): string {
  if (!hexColor || typeof hexColor !== 'string') return '#FFFFFF';
  const clean = hexColor.replace('#', '').trim();
  if (clean.length === 6) {
    const r = parseInt(clean.substring(0, 2), 16);
    const g = parseInt(clean.substring(2, 4), 16);
    const b = parseInt(clean.substring(4, 6), 16);
    if ([r, g, b].some(Number.isNaN)) return '#FFFFFF';
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq >= 150 ? '#000000' : '#FFFFFF';
  }
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if ([r, g, b].some(Number.isNaN)) return '#FFFFFF';
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq >= 150 ? '#000000' : '#FFFFFF';
  }
  return '#FFFFFF';
}

export function normalizeHexColor(input?: string | null, fallback = '#3B82F6'): string {
  if (!input || typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^[0-9A-Fa-f]{6}$/.test(trimmed)) return `#${trimmed.toUpperCase()}`;
  return fallback;
}

const TOKEN_ALPHA_MAP = new Map<keyof ThemeColors, boolean>(
  THEME_TOKEN_META.map((meta) => [meta.key, meta.allowAlpha])
);

export function sanitizeCustomThemeColors(raw: unknown): Partial<ThemeColors> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const source = raw as Record<string, unknown>;
  const result: Partial<ThemeColors> = {};

  for (const [key, value] of Object.entries(source)) {
    if (typeof value !== 'string') continue;
    const tokenKey = key as keyof ThemeColors;
    const allowAlpha = TOKEN_ALPHA_MAP.get(tokenKey);
    if (allowAlpha === undefined) continue;

    const parsed = parseColorToRgba(value);
    if (!parsed) continue;
    if (!allowAlpha && parsed.a < 1) continue;

    result[tokenKey] = normalizeColorInput(value, { allowAlpha });
  }

  return result;
}

export function resolveTheme(
  family: ThemeFamily,
  mode: ThemeMode,
  customOverridesOrPrimary: string | Partial<ThemeColors> = '#3B82F6'
): AppTheme {
  const base = mode === 'light' ? DEFAULT_OLED_LIGHT_COLORS : DEFAULT_OLED_DARK_COLORS;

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
