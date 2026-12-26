import { normalizeColorInput, parseColorToRgba } from './colorUtils';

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

export type ThemeFamily = 'oled' | 'pikachu' | 'orchid' | 'rainbow' | 'custom';
export type ThemeMode = 'dark' | 'light';
export type AppThemeFamily = ThemeFamily;
export type AppThemeMode = ThemeMode;

export type ThemeTokenKey = keyof ThemeColors;
export type ThemeTokenGroupId = 'accent' | 'surfaces' | 'textBorder' | 'semantic';

export interface ThemeTokenMeta {
  key: ThemeTokenKey;
  label: string;
  description: string;
  cssVar: string;
  tokenPath: string;
  group: ThemeTokenGroupId;
  allowAlpha: boolean;
  contrastAgainst?: ThemeTokenKey | 'primaryContrast';
}

export interface ThemeTokenGroupMeta {
  id: ThemeTokenGroupId;
  label: string;
  shortLabel: string;
}

export interface ThemePaletteMeta {
  id: ThemeFamily;
  name: string;
  previewColor: string;
  darkPrimary: string;
  lightPrimary: string;
}

export interface CustomThemePreset {
  id: string;
  name: string;
  mode: ThemeMode;
  pairedPresetId?: string;
  colors: ThemeColors;
}

export interface CustomThemeEntry {
  id: string;
  name: string;
  mode: ThemeMode;
  colors: ThemeColors;
  createdAt: number;
  updatedAt: number;
}

export const MAX_CUSTOM_THEMES = 24;
const CUSTOM_THEME_ID_REGEX = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export interface ThemeSettings {
  family: ThemeFamily;
  mode: ThemeMode;
  presetId: string | null;
  modes: Record<ThemeFamily, ThemeMode>;
  customPalettes: {
    dark: Partial<ThemeColors>;
    light: Partial<ThemeColors>;
  };
  customThemes: CustomThemeEntry[];
}

export const APP_THEME_FAMILIES: readonly ThemeFamily[] = [
  'oled',
  'pikachu',
  'orchid',
  'rainbow',
  'custom',
];

export const THEME_TOKEN_GROUPS: readonly ThemeTokenGroupMeta[] = [
  { id: 'accent', label: 'ACCENTO & FOCUS', shortLabel: 'ACCENTO' },
  { id: 'surfaces', label: 'SUPERFICI & SFONDO', shortLabel: 'SUPERFICI' },
  { id: 'textBorder', label: 'TESTI & BORDI', shortLabel: 'TESTI' },
  { id: 'semantic', label: 'STATI SEMANTICI', shortLabel: 'STATI' },
];

export const THEME_TOKEN_META: readonly ThemeTokenMeta[] = [
  // ACCENTO & FOCUS (6)
  {
    key: 'primary',
    label: 'ACCENTO PRIMARIO',
    description: 'Pulsanti CTA, tab attive, switch attivi, barre di progresso e indicatori principali.',
    cssVar: '--kuro-primary',
    tokenPath: 'theme.colors.primary',
    group: 'accent',
    allowAlpha: false,
    contrastAgainst: 'primaryContrast',
  },
  {
    key: 'primaryHover',
    label: 'PRIMARIO HOVER',
    description: 'Variante evidenziata del colore primario al passaggio del mouse.',
    cssVar: '--kuro-primary-hover',
    tokenPath: 'theme.colors.primaryHover',
    group: 'accent',
    allowAlpha: false,
  },
  {
    key: 'accent',
    label: 'ACCENTO SECONDARIO',
    description: 'Highlight complementari, badge speciali e dettagli decorativi.',
    cssVar: '--kuro-accent',
    tokenPath: 'theme.colors.accent',
    group: 'accent',
    allowAlpha: false,
  },
  {
    key: 'focusRing',
    label: 'ANELLO FOCUS',
    description: 'Outline visibile quando navighi con tastiera (Tab / frecce).',
    cssVar: '--kuro-focus-ring',
    tokenPath: 'theme.colors.focusRing',
    group: 'accent',
    allowAlpha: false,
  },
  {
    key: 'focusCard',
    label: 'SFONDO CARD FOCUS',
    description: 'Sfondo delicato applicato agli elementi o card in stato attivo/focus.',
    cssVar: '--kuro-focus-card',
    tokenPath: 'theme.colors.focusCard',
    group: 'accent',
    allowAlpha: false,
  },
  {
    key: 'focusGlow',
    label: 'ALONE FOCUS',
    description: 'Bagliore morbido attorno a controlli e card focalizzati (supporta trasparenza).',
    cssVar: '--kuro-focus-glow',
    tokenPath: 'theme.colors.focusGlow',
    group: 'accent',
    allowAlpha: true,
  },

  // SUPERFICI & SFONDO (5)
  {
    key: 'background',
    label: 'SFONDO PRINCIPALE',
    description: 'Sfondo base di tutta l’applicazione e della navigation rail.',
    cssVar: '--kuro-bg',
    tokenPath: 'theme.colors.background',
    group: 'surfaces',
    allowAlpha: false,
  },
  {
    key: 'card',
    label: 'SFONDO CARD',
    description: 'Sfondo di card interne, campi di input, chip e sezioni incassate.',
    cssVar: '--kuro-card',
    tokenPath: 'theme.colors.card',
    group: 'surfaces',
    allowAlpha: false,
  },
  {
    key: 'surface',
    label: 'SUPERFICIE ELEVATA',
    description: 'Pannelli Impostazioni, modali, schede e barra superiore.',
    cssVar: '--kuro-surface',
    tokenPath: 'theme.colors.surface',
    group: 'surfaces',
    allowAlpha: false,
  },
  {
    key: 'surfaceSubtle',
    label: 'SUPERFICIE ATTENUATA',
    description: 'Hover secondari, separatori soft e pill di contorno.',
    cssVar: '--kuro-surface-subtle',
    tokenPath: 'theme.colors.surfaceSubtle',
    group: 'surfaces',
    allowAlpha: false,
  },
  {
    key: 'overlay',
    label: 'OVERLAY MODALI',
    description: 'Oscuramento semitrasparente dietro modali, drawer e dialoghi.',
    cssVar: '--kuro-overlay',
    tokenPath: 'theme.colors.overlay',
    group: 'surfaces',
    allowAlpha: true,
  },

  // TESTI & BORDI (5)
  {
    key: 'text',
    label: 'TESTO PRINCIPALE',
    description: 'Titoli, etichette attive e contenuti testuali primari.',
    cssVar: '--kuro-text',
    tokenPath: 'theme.colors.text',
    group: 'textBorder',
    allowAlpha: false,
    contrastAgainst: 'background',
  },
  {
    key: 'textSecondary',
    label: 'TESTO SECONDARIO',
    description: 'Descrizioni, sinossi e sottotitoli.',
    cssVar: '--kuro-text-secondary',
    tokenPath: 'theme.colors.textSecondary',
    group: 'textBorder',
    allowAlpha: false,
    contrastAgainst: 'card',
  },
  {
    key: 'textMuted',
    label: 'TESTO ATTENUATO',
    description: 'Didascalie, placeholder, icone secondarie e metadati compatti.',
    cssVar: '--kuro-text-muted',
    tokenPath: 'theme.colors.textMuted',
    group: 'textBorder',
    allowAlpha: false,
    contrastAgainst: 'surface',
  },
  {
    key: 'border',
    label: 'BORDO STANDARD',
    description: 'Linee divisorie, cornici di card, pulsanti secondari e input.',
    cssVar: '--kuro-border',
    tokenPath: 'theme.colors.border',
    group: 'textBorder',
    allowAlpha: false,
  },
  {
    key: 'borderActive',
    label: 'BORDO ATTIVO',
    description: 'Bordo evidenziato su tab, filtri selezionati e card attive.',
    cssVar: '--kuro-border-active',
    tokenPath: 'theme.colors.borderActive',
    group: 'textBorder',
    allowAlpha: false,
  },

  // STATI SEMANTICI (3)
  {
    key: 'success',
    label: 'SUCCESSO',
    description: 'Stato connesso, download completato e conferme positive.',
    cssVar: '--kuro-success',
    tokenPath: 'theme.colors.success',
    group: 'semantic',
    allowAlpha: false,
  },
  {
    key: 'warning',
    label: 'AVVISO',
    description: 'Stati di attesa, sincronizzazione in pausa o attenzione non bloccante.',
    cssVar: '--kuro-warning',
    tokenPath: 'theme.colors.warning',
    group: 'semantic',
    allowAlpha: false,
  },
  {
    key: 'error',
    label: 'ERRORE / PERICOLO',
    description: 'Azioni distruttive, errori di rete o rimozioni permanenti.',
    cssVar: '--kuro-error',
    tokenPath: 'theme.colors.error',
    group: 'semantic',
    allowAlpha: false,
  },
];

export const THEME_TOKEN_KEYS: readonly ThemeTokenKey[] = THEME_TOKEN_META.map((m) => m.key);

const TOKEN_ALPHA_MAP = new Map<ThemeTokenKey, boolean>(
  THEME_TOKEN_META.map((meta) => [meta.key, meta.allowAlpha])
);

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

export const DEFAULT_OLED_COLORS: Readonly<ThemeColors> = Object.freeze({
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

export const DEFAULT_LIGHT_COLORS: Readonly<ThemeColors> = Object.freeze({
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

export const CUSTOM_THEME_PRESETS: readonly CustomThemePreset[] = [
  // DARK PRESETS (8 total: 6 dark-only + 2 dual-mode pairs)
  {
    id: 'tokyo-night',
    name: 'TOKYO NIGHT',
    mode: 'dark',
    colors: {
      background: '#0A0E17',
      card: '#111827',
      surface: '#161E31',
      surfaceSubtle: '#222D45',
      border: '#2A3550',
      borderActive: '#7AA2F7',
      text: '#E6ECFF',
      textSecondary: '#A9B8DC',
      textMuted: '#7382A6',
      primary: '#7AA2F7',
      primaryHover: '#96B6FF',
      accent: '#BB9AF7',
      focusGlow: 'rgba(122, 162, 247, 0.25)',
      focusRing: '#7AA2F7',
      focusCard: '#1B2640',
      error: '#F7768E',
      success: '#73DACA',
      warning: '#E0AF68',
      overlay: 'rgba(5, 8, 16, 0.85)',
    },
  },
  {
    id: 'catppuccin-mocha',
    name: 'CATPPUCCIN',
    mode: 'dark',
    colors: {
      background: '#11111B',
      card: '#181825',
      surface: '#1E1E2E',
      surfaceSubtle: '#313244',
      border: '#3B3D54',
      borderActive: '#CBA6F7',
      text: '#CDD6F4',
      textSecondary: '#BAC2DE',
      textMuted: '#8990AC',
      primary: '#CBA6F7',
      primaryHover: '#DDBEFF',
      accent: '#F5C2E7',
      focusGlow: 'rgba(203, 166, 247, 0.25)',
      focusRing: '#CBA6F7',
      focusCard: '#29223B',
      error: '#F38BA8',
      success: '#A6E3A1',
      warning: '#F9E2AF',
      overlay: 'rgba(11, 11, 18, 0.86)',
    },
  },
  {
    id: 'nord-dark',
    name: 'NORD',
    mode: 'dark',
    pairedPresetId: 'nord-light',
    colors: {
      background: '#12161D',
      card: '#1A2029',
      surface: '#222A36',
      surfaceSubtle: '#2E3949',
      border: '#394659',
      borderActive: '#88C0D0',
      text: '#ECEFF4',
      textSecondary: '#C5CEDD',
      textMuted: '#8A98AE',
      primary: '#88C0D0',
      primaryHover: '#A3D4E2',
      accent: '#81A1C1',
      focusGlow: 'rgba(136, 192, 208, 0.22)',
      focusRing: '#88C0D0',
      focusCard: '#1F313D',
      error: '#BF616A',
      success: '#A3BE8C',
      warning: '#EBCB8B',
      overlay: 'rgba(12, 16, 22, 0.85)',
    },
  },
  {
    id: 'cyberpunk',
    name: 'CYBERPUNK',
    mode: 'dark',
    colors: {
      background: '#05020A',
      card: '#0E0719',
      surface: '#160B27',
      surfaceSubtle: '#261442',
      border: '#3A1F61',
      borderActive: '#00F5D4',
      text: '#F7F4FF',
      textSecondary: '#C8B8E6',
      textMuted: '#8C78B3',
      primary: '#00F5D4',
      primaryHover: '#5CFFEA',
      accent: '#FF2A85',
      focusGlow: 'rgba(0, 245, 212, 0.28)',
      focusRing: '#00F5D4',
      focusCard: '#0B242B',
      error: '#FF4D6D',
      success: '#38F28D',
      warning: '#FEE440',
      overlay: 'rgba(5, 2, 10, 0.88)',
    },
  },
  {
    id: 'emerald',
    name: 'SMERALDO',
    mode: 'dark',
    pairedPresetId: 'mint-daylight',
    colors: {
      background: '#000000',
      card: '#07110D',
      surface: '#0D1C16',
      surfaceSubtle: '#172E24',
      border: '#1F3D30',
      borderActive: '#10B981',
      text: '#ECFDF5',
      textSecondary: '#A7D8C3',
      textMuted: '#6EA38C',
      primary: '#10B981',
      primaryHover: '#34D399',
      accent: '#2DD4BF',
      focusGlow: 'rgba(16, 185, 129, 0.26)',
      focusRing: '#10B981',
      focusCard: '#0E2920',
      error: '#F87171',
      success: '#34D399',
      warning: '#FBBF24',
      overlay: 'rgba(0, 6, 4, 0.86)',
    },
  },
  {
    id: 'dracula',
    name: 'DRACULA',
    mode: 'dark',
    colors: {
      background: '#14151E',
      card: '#1C1E2A',
      surface: '#252736',
      surfaceSubtle: '#34374D',
      border: '#44475A',
      borderActive: '#FF79C6',
      text: '#F8F8F2',
      textSecondary: '#CFCFE2',
      textMuted: '#9296B3',
      primary: '#FF79C6',
      primaryHover: '#FF9BD5',
      accent: '#BD93F9',
      focusGlow: 'rgba(255, 121, 198, 0.25)',
      focusRing: '#FF79C6',
      focusCard: '#311E31',
      error: '#FF5555',
      success: '#50FA7B',
      warning: '#F1FA8C',
      overlay: 'rgba(14, 15, 22, 0.86)',
    },
  },
  {
    id: 'gruvbox',
    name: 'GRUVBOX',
    mode: 'dark',
    colors: {
      background: '#141414',
      card: '#1D2021',
      surface: '#282828',
      surfaceSubtle: '#3C3836',
      border: '#504945',
      borderActive: '#FE8019',
      text: '#EBDBB2',
      textSecondary: '#D5C4A1',
      textMuted: '#A89984',
      primary: '#FE8019',
      primaryHover: '#FF9B42',
      accent: '#FABD2F',
      focusGlow: 'rgba(254, 128, 25, 0.24)',
      focusRing: '#FE8019',
      focusCard: '#342216',
      error: '#FB4934',
      success: '#B8BB26',
      warning: '#FABD2F',
      overlay: 'rgba(16, 16, 14, 0.86)',
    },
  },
  {
    id: 'sunset-amber',
    name: 'TRAMONTO',
    mode: 'dark',
    colors: {
      background: '#0C0608',
      card: '#170B10',
      surface: '#221018',
      surfaceSubtle: '#361A26',
      border: '#4A2434',
      borderActive: '#FF6B6B',
      text: '#FFF5F2',
      textSecondary: '#E4C0B8',
      textMuted: '#AC827B',
      primary: '#FF6B6B',
      primaryHover: '#FF8E72',
      accent: '#FFD166',
      focusGlow: 'rgba(255, 107, 107, 0.26)',
      focusRing: '#FF6B6B',
      focusCard: '#33161B',
      error: '#FF4757',
      success: '#2EC4B6',
      warning: '#FFD166',
      overlay: 'rgba(10, 4, 6, 0.86)',
    },
  },

  // LIGHT PRESETS (4 total: 2 light-only + 2 dual-mode pairs)
  {
    id: 'paper-warm',
    name: 'CARTA CALDA',
    mode: 'light',
    colors: {
      background: '#FAF6EE',
      card: '#F2ECE0',
      surface: '#FFFFFF',
      surfaceSubtle: '#E6DEC9',
      border: '#D1C7B0',
      borderActive: '#B45309',
      text: '#1F1A14',
      textSecondary: '#544839',
      textMuted: '#756654',
      primary: '#B45309',
      primaryHover: '#92400E',
      accent: '#D97706',
      focusGlow: 'rgba(180, 83, 9, 0.18)',
      focusRing: '#B45309',
      focusCard: '#FEF3C7',
      error: '#B91C1C',
      success: '#15803D',
      warning: '#A16207',
      overlay: 'rgba(31, 26, 20, 0.45)',
    },
  },
  {
    id: 'nord-light',
    name: 'NORD CHIARO',
    mode: 'light',
    pairedPresetId: 'nord-dark',
    colors: {
      background: '#ECEFF4',
      card: '#E5E9F0',
      surface: '#FFFFFF',
      surfaceSubtle: '#D8DEE9',
      border: '#C2CAD8',
      borderActive: '#3B6EA5',
      text: '#1E2530',
      textSecondary: '#434C5E',
      textMuted: '#5D687D',
      primary: '#3B6EA5',
      primaryHover: '#2E5682',
      accent: '#5E81AC',
      focusGlow: 'rgba(59, 110, 165, 0.18)',
      focusRing: '#3B6EA5',
      focusCard: '#DCE7F3',
      error: '#BF4A55',
      success: '#3F7D4C',
      warning: '#B4690E',
      overlay: 'rgba(30, 37, 48, 0.42)',
    },
  },
  {
    id: 'sakura-light',
    name: 'SAKURA',
    mode: 'light',
    colors: {
      background: '#FFF7FA',
      card: '#FBEBF1',
      surface: '#FFFFFF',
      surfaceSubtle: '#F5D6E3',
      border: '#E5B8CB',
      borderActive: '#C2185B',
      text: '#2B1320',
      textSecondary: '#5D334A',
      textMuted: '#7E546B',
      primary: '#C2185B',
      primaryHover: '#9E1249',
      accent: '#E91E63',
      focusGlow: 'rgba(194, 24, 91, 0.18)',
      focusRing: '#C2185B',
      focusCard: '#FCE4EC',
      error: '#C62828',
      success: '#2E7D32',
      warning: '#C77700',
      overlay: 'rgba(43, 19, 32, 0.42)',
    },
  },
  {
    id: 'mint-daylight',
    name: 'MENTA CHIARA',
    mode: 'light',
    pairedPresetId: 'emerald',
    colors: {
      background: '#F3FBF8',
      card: '#E6F5EF',
      surface: '#FFFFFF',
      surfaceSubtle: '#CFEAE0',
      border: '#B1D8C9',
      borderActive: '#047857',
      text: '#0F241D',
      textSecondary: '#2F5246',
      textMuted: '#4C7265',
      primary: '#047857',
      primaryHover: '#065F46',
      accent: '#0D9488',
      focusGlow: 'rgba(4, 120, 87, 0.18)',
      focusRing: '#047857',
      focusCard: '#D1FAE5',
      error: '#DC2626',
      success: '#059669',
      warning: '#B45309',
      overlay: 'rgba(15, 36, 29, 0.42)',
    },
  },
];

export const CUSTOM_THEME_PRESET_IDS: readonly string[] = CUSTOM_THEME_PRESETS.map((p) => p.id);
const CURATED_PRESET_ID_SET = new Set<string>(CUSTOM_THEME_PRESET_IDS);

export function sanitizeCustomThemeName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 32);
}

export function createCustomThemeId(
  name: string,
  now = Date.now(),
  suffix?: string
): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'tema';
  const tail = (
    suffix ??
    `${Math.max(0, Math.floor(now)).toString(36)}${Math.random().toString(36).slice(2, 6)}`
  )
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 16);
  const candidate = `user-${slug}-${tail || '1'}`.slice(0, 64);
  return CUSTOM_THEME_ID_REGEX.test(candidate) && !CURATED_PRESET_ID_SET.has(candidate)
    ? candidate
    : `user-tema-${Math.max(0, Math.floor(now)).toString(36)}`;
}

export function createCustomThemeEntry(input: {
  name: string;
  mode: ThemeMode;
  colors?: Partial<ThemeColors>;
  id?: string;
  createdAt?: number;
  updatedAt?: number;
}): CustomThemeEntry {
  const now = Date.now();
  const mode: ThemeMode = input.mode === 'light' ? 'light' : 'dark';
  const name = sanitizeCustomThemeName(input.name) || 'NUOVO TEMA';
  const base = mode === 'light' ? DEFAULT_LIGHT_COLORS : DEFAULT_OLED_COLORS;
  const sanitizedColors = sanitizeCustomThemeColors(input.colors);
  const rawId = typeof input.id === 'string' ? input.id.trim().toLowerCase() : '';
  const id =
    CUSTOM_THEME_ID_REGEX.test(rawId) && !CURATED_PRESET_ID_SET.has(rawId)
      ? rawId
      : createCustomThemeId(name, input.createdAt ?? now);
  const createdAt =
    typeof input.createdAt === 'number' && Number.isFinite(input.createdAt) && input.createdAt > 0
      ? input.createdAt
      : now;
  const updatedAt =
    typeof input.updatedAt === 'number' && Number.isFinite(input.updatedAt) && input.updatedAt > 0
      ? input.updatedAt
      : createdAt;

  return {
    id,
    name,
    mode,
    colors: {
      ...base,
      ...sanitizedColors,
    },
    createdAt,
    updatedAt,
  };
}

export function getUserCustomThemeById(
  customThemes: readonly CustomThemeEntry[] | undefined | null,
  id: string | null | undefined
): CustomThemeEntry | undefined {
  if (!id || typeof id !== 'string' || !Array.isArray(customThemes)) return undefined;
  const normalized = id.trim().toLowerCase();
  return customThemes.find((entry) => entry.id === normalized || entry.id === id);
}

/**
 * Sanitizes an array of user-created themes synced inside `sharedSettings.themeSettings.customThemes`.
 * - Rejects entries colliding with the 12 curated preset IDs, invalid IDs, or empty names.
 * - Fills missing/rejected tokens from base mode defaults so every entry is a complete 19-token palette.
 * - Deduplicates by ID (preferring newer `updatedAt`) and caps at `MAX_CUSTOM_THEMES`.
 */
export function sanitizeCustomThemes(raw: unknown): CustomThemeEntry[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const byId = new Map<string, CustomThemeEntry>();
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const rawId = typeof obj.id === 'string' ? obj.id.trim().toLowerCase() : '';
    if (!CUSTOM_THEME_ID_REGEX.test(rawId) || CURATED_PRESET_ID_SET.has(rawId)) {
      continue;
    }
    const name = sanitizeCustomThemeName(obj.name);
    if (!name) continue;

    const mode: ThemeMode = obj.mode === 'light' ? 'light' : 'dark';
    const base = mode === 'light' ? DEFAULT_LIGHT_COLORS : DEFAULT_OLED_COLORS;
    const sanitizedColors = sanitizeCustomThemeColors(obj.colors);
    const createdAt =
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) && obj.createdAt >= 0
        ? obj.createdAt
        : 0;
    const updatedAt =
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) && obj.updatedAt >= 0
        ? obj.updatedAt
        : createdAt;

    const normalized: CustomThemeEntry = {
      id: rawId,
      name,
      mode,
      colors: {
        ...base,
        ...sanitizedColors,
      },
      createdAt,
      updatedAt,
    };

    const existing = byId.get(rawId);
    if (!existing || normalized.updatedAt >= existing.updatedAt) {
      byId.set(rawId, normalized);
    }
  }

  return Array.from(byId.values()).slice(0, MAX_CUSTOM_THEMES);
}

export const QUICK_SWATCH_COLORS: readonly string[] = [
  '#000000',
  '#0D0D0D',
  '#171717',
  '#2A2A2A',
  '#FFFFFF',
  '#E50914',
  '#FF6B6B',
  '#F59E0B',
  '#FAD61D',
  '#10B981',
  '#00F5D4',
  '#3B82F6',
  '#7AA2F7',
  '#8B5CF6',
  '#CBA6F7',
  '#E941FB',
];

export function getCustomThemePresetById(
  id: string | null | undefined
): CustomThemePreset | undefined {
  if (!id || typeof id !== 'string') return undefined;
  const normalized = id.trim().toLowerCase();
  return CUSTOM_THEME_PRESETS.find((preset) => preset.id === normalized);
}

export function sanitizeCustomThemeColors(raw: unknown): Partial<ThemeColors> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const source = raw as Record<string, unknown>;
  const result: Partial<ThemeColors> = {};

  for (const [key, value] of Object.entries(source)) {
    if (typeof value !== 'string') continue;
    const tokenKey = key as ThemeTokenKey;
    const allowAlpha = TOKEN_ALPHA_MAP.get(tokenKey);
    if (allowAlpha === undefined) continue;

    const parsed = parseColorToRgba(value);
    if (!parsed) continue;
    if (!allowAlpha && parsed.a < 1) continue;

    result[tokenKey] = normalizeColorInput(value, { allowAlpha });
  }

  return result;
}

export function createDefaultThemeModes(): Record<ThemeFamily, ThemeMode> {
  return {
    oled: 'dark',
    pikachu: 'dark',
    orchid: 'dark',
    rainbow: 'dark',
    custom: 'dark',
  };
}

export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
  family: 'oled',
  mode: 'dark',
  presetId: null,
  modes: {
    oled: 'dark',
    pikachu: 'dark',
    orchid: 'dark',
    rainbow: 'dark',
    custom: 'dark',
  },
  customPalettes: {
    dark: {},
    light: {},
  },
  customThemes: [],
};

export function createDefaultThemeSettings(): ThemeSettings {
  return {
    family: 'oled',
    mode: 'dark',
    presetId: null,
    modes: createDefaultThemeModes(),
    customPalettes: {
      dark: {},
      light: {},
    },
    customThemes: [],
  };
}

function normalizeThemeFamily(raw: unknown): ThemeFamily {
  if (raw === 'default' || raw === 'oled') return 'oled';
  if (raw === 'pikachu' || raw === 'orchid' || raw === 'rainbow' || raw === 'custom') {
    return raw;
  }
  return 'oled';
}

function normalizeThemeMode(raw: unknown): ThemeMode {
  return raw === 'light' ? 'light' : 'dark';
}

/**
 * Normalizes untrusted `sharedSettings.themeSettings` objects.
 * - Maps legacy family alias `'default'` -> `'oled'`.
 * - Sanitizes `customThemes` (max 24 complete 19-token user themes).
 * - Enforces `presetId` whitelist (12 curated presets OR IDs present in `customThemes`)
 *   and forces `presetId = null` when `family === 'custom'`.
 * - Forces `mode` to match `preset.mode` / `customTheme.mode` whenever active.
 * - Sanitizes `customPalettes.dark` and `customPalettes.light` strictly through `sanitizeCustomThemeColors`.
 */
export function normalizeThemeSettings(raw: unknown): ThemeSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createDefaultThemeSettings();
  }

  const obj = raw as Record<string, unknown>;
  const customThemes = sanitizeCustomThemes(obj.customThemes);
  const rawFamily = normalizeThemeFamily(obj.family);
  const rawPresetId = typeof obj.presetId === 'string' ? obj.presetId.trim().toLowerCase() : null;
  const curatedPreset =
    rawFamily === 'custom' ? undefined : getCustomThemePresetById(rawPresetId);
  const userTheme =
    rawFamily === 'custom' || curatedPreset
      ? undefined
      : getUserCustomThemeById(customThemes, rawPresetId);
  const activePreset = curatedPreset ?? userTheme;
  const presetId = activePreset ? activePreset.id : null;
  const family: ThemeFamily = activePreset ? 'oled' : rawFamily;

  const requestedMode: ThemeMode = normalizeThemeMode(obj.mode);
  const mode: ThemeMode = activePreset ? activePreset.mode : requestedMode;

  const modes = createDefaultThemeModes();
  const rawModes =
    obj.modes && typeof obj.modes === 'object' && !Array.isArray(obj.modes)
      ? (obj.modes as Record<string, unknown>)
      : null;

  for (const key of APP_THEME_FAMILIES) {
    if (rawModes && (rawModes[key] === 'dark' || rawModes[key] === 'light')) {
      modes[key] = rawModes[key] as ThemeMode;
    } else if (key === 'oled' && rawModes && (rawModes.default === 'dark' || rawModes.default === 'light')) {
      modes.oled = rawModes.default as ThemeMode;
    } else if (key === family && !activePreset) {
      modes[key] = mode;
    }
  }
  if (!activePreset) {
    modes[family] = mode;
  }

  const rawPalettes =
    obj.customPalettes &&
    typeof obj.customPalettes === 'object' &&
    !Array.isArray(obj.customPalettes)
      ? (obj.customPalettes as Record<string, unknown>)
      : null;

  return {
    family,
    mode,
    presetId,
    modes,
    customPalettes: {
      dark: sanitizeCustomThemeColors(rawPalettes?.dark),
      light: sanitizeCustomThemeColors(rawPalettes?.light),
    },
    customThemes,
  };
}

/**
 * Resolves the full 19-token palette for a given `ThemeSettings` (or optional mode override).
 */
export function resolveThemeColors(
  settings: ThemeSettings,
  overrideMode?: ThemeMode
): ThemeColors {
  if (settings.family !== 'custom' && settings.presetId) {
    const curatedPreset = getCustomThemePresetById(settings.presetId);
    if (curatedPreset && (!overrideMode || overrideMode === curatedPreset.mode)) {
      return { ...curatedPreset.colors };
    }
    const userTheme = getUserCustomThemeById(settings.customThemes, settings.presetId);
    if (userTheme && (!overrideMode || overrideMode === userTheme.mode)) {
      return { ...userTheme.colors };
    }
  }

  const mode: ThemeMode = overrideMode ?? settings.mode;
  const base = mode === 'light' ? DEFAULT_LIGHT_COLORS : DEFAULT_OLED_COLORS;

  let override: Partial<ThemeColors> = {};
  switch (settings.family) {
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
      const sanitized = sanitizeCustomThemeColors(settings.customPalettes?.[mode]);
      const effectivePrimary = sanitized.primary ?? defaultCustomPrimary;
      override = {
        primary: effectivePrimary,
        primaryHover: sanitized.primaryHover ?? effectivePrimary,
        accent: sanitized.accent ?? effectivePrimary,
        focusRing: sanitized.focusRing ?? effectivePrimary,
        borderActive: sanitized.borderActive ?? effectivePrimary,
        ...sanitized,
      };
      break;
    }
    case 'oled':
    default:
      override = {};
      break;
  }

  return {
    ...base,
    ...override,
  };
}

export type ThemePaletteJsonParseResult =
  | {
      ok: true;
      kind: 'single';
      mode: ThemeMode;
      colors: Partial<ThemeColors>;
      tokenCount: number;
    }
  | {
      ok: true;
      kind: 'dual';
      customPalettes: {
        dark: Partial<ThemeColors>;
        light: Partial<ThemeColors>;
      };
      darkCount: number;
      lightCount: number;
      tokenCount: number;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Parses and validates KuroTV Mobile/Desktop/Server compatible theme palette JSON.
 * Supports:
 * - `{ version: 1, mode: 'dark' | 'light', colors: Partial<ThemeColors> }`
 * - Flat color map `{ primary: '#...', background: '#...', ... }`
 * - Dual-mode `{ version: 1, customPalettes: { dark: {...}, light: {...} } }`
 */
export function parseThemePaletteJson(
  rawJson: string,
  fallbackMode: ThemeMode = 'dark'
): ThemePaletteJsonParseResult {
  if (typeof rawJson !== 'string' || rawJson.trim().length === 0) {
    return { ok: false, error: 'INSERISCI UN JSON VALIDO DA IMPORTARE.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'JSON NON VALIDO. CONTROLLA PARENTESI E VIRGOLE.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'IL JSON DEVE ESSERE UN OGGETTO CON I COLORI DEL TEMA.',
    };
  }

  const obj = parsed as Record<string, unknown>;

  // Dual-mode format: { version: 1, customPalettes: { dark, light } }
  if (
    obj.customPalettes &&
    typeof obj.customPalettes === 'object' &&
    !Array.isArray(obj.customPalettes)
  ) {
    const palettesObj = obj.customPalettes as Record<string, unknown>;
    const dark = sanitizeCustomThemeColors(palettesObj.dark);
    const light = sanitizeCustomThemeColors(palettesObj.light);
    const darkCount = Object.keys(dark).length;
    const lightCount = Object.keys(light).length;
    const tokenCount = darkCount + lightCount;
    if (tokenCount === 0) {
      return { ok: false, error: 'NESSUN TOKEN COLORE VALIDO TROVATO IN CUSTOMPALETTES.' };
    }
    return {
      ok: true,
      kind: 'dual',
      customPalettes: { dark, light },
      darkCount,
      lightCount,
      tokenCount,
    };
  }

  // Single-mode format: { version: 1, mode, colors } OR flat token map
  const candidateColors =
    obj.colors && typeof obj.colors === 'object' && !Array.isArray(obj.colors)
      ? obj.colors
      : obj;
  const sanitized = sanitizeCustomThemeColors(candidateColors);
  const count = Object.keys(sanitized).length;
  if (count === 0) {
    return { ok: false, error: 'NESSUN TOKEN COLORE VALIDO TROVATO NEL JSON.' };
  }

  const targetMode: ThemeMode =
    obj.mode === 'light' || obj.mode === 'dark' ? obj.mode : fallbackMode;

  return {
    ok: true,
    kind: 'single',
    mode: targetMode,
    colors: sanitized,
    tokenCount: count,
  };
}

export function serializeThemePaletteJson(
  options:
    | { kind: 'single'; mode: ThemeMode; colors: ThemeColors }
    | {
        kind: 'dual';
        customPalettes: { dark: Partial<ThemeColors>; light: Partial<ThemeColors> };
      }
): string {
  if (options.kind === 'dual') {
    return JSON.stringify(
      {
        version: 1,
        customPalettes: {
          dark: sanitizeCustomThemeColors(options.customPalettes.dark),
          light: sanitizeCustomThemeColors(options.customPalettes.light),
        },
      },
      null,
      2
    );
  }
  return JSON.stringify(
    {
      version: 1,
      mode: options.mode,
      colors: options.colors,
    },
    null,
    2
  );
}
