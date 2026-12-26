import {
  getCustomThemePresetById,
  getUserCustomThemeById,
  type ThemeFamily,
  type ThemeMode,
  type ThemeSettings,
} from './customPresets';

export const THEME_FOUC_KEYS = {
  FAMILY: 'kuro.theme.family',
  MODE: 'kuro.theme.mode',
  PIKACHU_MODE: 'kuro.theme.pikachuMode',
  ORCHID_MODE: 'kuro.theme.orchidMode',
  RAINBOW_MODE: 'kuro.theme.rainbowMode',
  CUSTOM_MODE: 'kuro.theme.customMode',
  CUSTOM_COLOR: 'kuro.theme.customColor',
  CUSTOM_BG_DARK: 'kuro.theme.customBgDark',
  CUSTOM_BG_LIGHT: 'kuro.theme.customBgLight',
  PRESET_ID: 'kuro.theme.presetId',
  PRESET_BG: 'kuro.theme.presetBg',
} as const;

export function safeGetFoucStorage(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.getItem === 'function') {
      return window.localStorage.getItem(key);
    }
    return typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function'
      ? localStorage.getItem(key)
      : null;
  } catch {
    return null;
  }
}

export function safeSetFoucStorage(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.setItem === 'function') {
      window.localStorage.setItem(key, value);
    } else if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota/access errors
  }
}

export function safeRemoveFoucStorage(key: string): void {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.removeItem === 'function') {
      window.localStorage.removeItem(key);
    } else if (typeof localStorage !== 'undefined' && typeof localStorage.removeItem === 'function') {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

export function persistModeFoucKeys(family: ThemeFamily, mode: ThemeMode): void {
  safeSetFoucStorage(THEME_FOUC_KEYS.MODE, mode);
  if (family === 'pikachu') safeSetFoucStorage(THEME_FOUC_KEYS.PIKACHU_MODE, mode);
  if (family === 'orchid') safeSetFoucStorage(THEME_FOUC_KEYS.ORCHID_MODE, mode);
  if (family === 'rainbow') safeSetFoucStorage(THEME_FOUC_KEYS.RAINBOW_MODE, mode);
  if (family === 'custom') safeSetFoucStorage(THEME_FOUC_KEYS.CUSTOM_MODE, mode);
}

export function persistPresetFoucKeys(
  preset: { id: string; colors: { background: string } } | null
): void {
  if (preset) {
    safeSetFoucStorage(THEME_FOUC_KEYS.PRESET_ID, preset.id);
    safeSetFoucStorage(THEME_FOUC_KEYS.PRESET_BG, preset.colors.background);
  } else {
    safeRemoveFoucStorage(THEME_FOUC_KEYS.PRESET_ID);
    safeRemoveFoucStorage(THEME_FOUC_KEYS.PRESET_BG);
  }
}

export function persistCustomFoucKeys(
  palettes: ThemeSettings['customPalettes'],
  activeMode: ThemeMode
): void {
  const activePrimary =
    palettes[activeMode].primary ?? (activeMode === 'light' ? '#2563EB' : '#3B82F6');
  safeSetFoucStorage(THEME_FOUC_KEYS.CUSTOM_COLOR, activePrimary);

  if (palettes.dark.background) {
    safeSetFoucStorage(THEME_FOUC_KEYS.CUSTOM_BG_DARK, palettes.dark.background);
  } else {
    safeRemoveFoucStorage(THEME_FOUC_KEYS.CUSTOM_BG_DARK);
  }
  if (palettes.light.background) {
    safeSetFoucStorage(THEME_FOUC_KEYS.CUSTOM_BG_LIGHT, palettes.light.background);
  } else {
    safeRemoveFoucStorage(THEME_FOUC_KEYS.CUSTOM_BG_LIGHT);
  }
}

export function persistThemeSettingsFoucKeys(settings: ThemeSettings): void {
  safeSetFoucStorage(THEME_FOUC_KEYS.FAMILY, settings.family);
  safeSetFoucStorage(THEME_FOUC_KEYS.MODE, settings.mode);
  safeSetFoucStorage(THEME_FOUC_KEYS.PIKACHU_MODE, settings.modes.pikachu);
  safeSetFoucStorage(THEME_FOUC_KEYS.ORCHID_MODE, settings.modes.orchid);
  safeSetFoucStorage(THEME_FOUC_KEYS.RAINBOW_MODE, settings.modes.rainbow);
  safeSetFoucStorage(THEME_FOUC_KEYS.CUSTOM_MODE, settings.modes.custom);

  if (settings.family !== 'custom' && settings.presetId) {
    const activePreset =
      getCustomThemePresetById(settings.presetId) ??
      getUserCustomThemeById(settings.customThemes, settings.presetId) ??
      null;
    persistPresetFoucKeys(activePreset);
  } else {
    persistPresetFoucKeys(null);
  }

  persistCustomFoucKeys(settings.customPalettes, settings.mode);
}
