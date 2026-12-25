import React from 'react';
import {
  AppStorage,
  StorageKeys,
  type AppSettings,
  type ThemeFamily as StorageThemeFamily,
} from '@/services/storage/app-storage';
import { storage } from '@/services/storage/storage-adapter';
import { normalizeColorInput } from './colorUtils';
import {
  THEME_TOKEN_META,
  getCustomThemePresetById,
  type CustomThemePreset,
  type ThemeTokenKey,
} from './customPresets';
import {
  THEME_PALETTES,
  resolveTheme,
  sanitizeCustomThemeColors,
  syncThemeCssVariables,
  normalizeHexColor,
  type AppTheme,
  type ThemeColors,
  type ThemeFamily,
  type ThemeMode,
} from './themes';

const STORAGE_KEYS = {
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

const TOKEN_ALPHA_MAP = new Map<ThemeTokenKey, boolean>(
  THEME_TOKEN_META.map((meta) => [meta.key, meta.allowAlpha])
);

export interface CustomThemePalettes {
  dark: Partial<ThemeColors>;
  light: Partial<ThemeColors>;
}

function safeGetStorage(key: string): string | null {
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

function safeSetStorage(key: string, value: string): void {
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

function safeRemoveStorage(key: string): void {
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

function toStorageFamily(family: ThemeFamily): StorageThemeFamily {
  return family === 'oled' ? 'default' : family;
}

function fromStorageFamily(family: StorageThemeFamily | undefined): ThemeFamily {
  if (!family || family === 'default') return 'oled';
  return family;
}

function readModeFromSettings(settings: AppSettings, family: ThemeFamily): ThemeMode {
  if (family === 'pikachu') {
    if (settings.pikachuMode) return settings.pikachuMode === 'light' ? 'light' : 'dark';
    return safeGetStorage(STORAGE_KEYS.PIKACHU_MODE) === 'light' ? 'light' : 'dark';
  }
  if (family === 'orchid') {
    if (settings.orchidMode) return settings.orchidMode === 'light' ? 'light' : 'dark';
    return safeGetStorage(STORAGE_KEYS.ORCHID_MODE) === 'light' ? 'light' : 'dark';
  }
  if (family === 'rainbow') {
    if (settings.rainbowMode) return settings.rainbowMode === 'light' ? 'light' : 'dark';
    return safeGetStorage(STORAGE_KEYS.RAINBOW_MODE) === 'light' ? 'light' : 'dark';
  }
  if (family === 'custom') {
    if (settings.customMode) return settings.customMode === 'light' ? 'light' : 'dark';
    return safeGetStorage(STORAGE_KEYS.CUSTOM_MODE) === 'light' ? 'light' : 'dark';
  }
  if (storage.contains(StorageKeys.APP_SETTINGS) || storage.contains(StorageKeys.THEME_MODE)) {
    return settings.themeMode === 'light' ? 'light' : 'dark';
  }
  return safeGetStorage(STORAGE_KEYS.MODE) === 'light' ? 'light' : 'dark';
}

function persistModeFoucKeys(family: ThemeFamily, mode: ThemeMode): void {
  safeSetStorage(STORAGE_KEYS.MODE, mode);
  if (family === 'pikachu') safeSetStorage(STORAGE_KEYS.PIKACHU_MODE, mode);
  if (family === 'orchid') safeSetStorage(STORAGE_KEYS.ORCHID_MODE, mode);
  if (family === 'rainbow') safeSetStorage(STORAGE_KEYS.RAINBOW_MODE, mode);
  if (family === 'custom') safeSetStorage(STORAGE_KEYS.CUSTOM_MODE, mode);
}

function persistPresetFoucKeys(preset: CustomThemePreset | null): void {
  if (preset) {
    safeSetStorage(STORAGE_KEYS.PRESET_ID, preset.id);
    safeSetStorage(STORAGE_KEYS.PRESET_BG, preset.colors.background);
  } else {
    safeRemoveStorage(STORAGE_KEYS.PRESET_ID);
    safeRemoveStorage(STORAGE_KEYS.PRESET_BG);
  }
}

function persistCustomFoucKeys(palettes: CustomThemePalettes, activeMode: ThemeMode): void {
  const activePrimary =
    palettes[activeMode].primary ?? (activeMode === 'light' ? '#2563EB' : '#3B82F6');
  safeSetStorage(STORAGE_KEYS.CUSTOM_COLOR, activePrimary);

  if (palettes.dark.background) {
    safeSetStorage(STORAGE_KEYS.CUSTOM_BG_DARK, palettes.dark.background);
  } else {
    safeRemoveStorage(STORAGE_KEYS.CUSTOM_BG_DARK);
  }
  if (palettes.light.background) {
    safeSetStorage(STORAGE_KEYS.CUSTOM_BG_LIGHT, palettes.light.background);
  } else {
    safeRemoveStorage(STORAGE_KEYS.CUSTOM_BG_LIGHT);
  }
}

function persistThemeToAppStorage(
  family: ThemeFamily,
  mode: ThemeMode,
  presetId: string | null = null
): void {
  const partial: Partial<AppSettings> = {
    themeFamily: toStorageFamily(family),
    themeMode: mode === 'light' ? 'light' : 'oled',
    themePresetId: presetId ?? '',
  };
  if (family === 'pikachu') partial.pikachuMode = mode;
  if (family === 'orchid') partial.orchidMode = mode;
  if (family === 'rainbow') partial.rainbowMode = mode;
  if (family === 'custom') partial.customMode = mode;
  AppStorage.saveSettings(partial);
}

function readInitialThemeState(): {
  family: ThemeFamily;
  mode: ThemeMode;
  presetId: string | null;
  customPalettes: CustomThemePalettes;
} {
  const hasPersistedSettings =
    storage.contains(StorageKeys.APP_SETTINGS) || storage.contains(StorageKeys.THEME_MODE);
  const settings = AppStorage.getSettings();

  let family: ThemeFamily;
  if (hasPersistedSettings && settings.themeFamily) {
    family = fromStorageFamily(settings.themeFamily);
  } else {
    const rawFamily = safeGetStorage(STORAGE_KEYS.FAMILY);
    family =
      rawFamily === 'pikachu' ||
      rawFamily === 'orchid' ||
      rawFamily === 'rainbow' ||
      rawFamily === 'custom'
        ? rawFamily
        : 'oled';
  }

  const rawPresetId =
    (hasPersistedSettings ? settings.themePresetId : undefined) ||
    safeGetStorage(STORAGE_KEYS.PRESET_ID);
  const validPreset = family === 'custom' ? undefined : getCustomThemePresetById(rawPresetId);
  const presetId = validPreset ? validPreset.id : null;
  const mode = validPreset ? validPreset.mode : readModeFromSettings(settings, family);

  const darkRaw = AppStorage.getCustomThemePalette('dark');
  const lightRaw = AppStorage.getCustomThemePalette('light');
  const darkSanitized = sanitizeCustomThemeColors(darkRaw);
  const lightSanitized = sanitizeCustomThemeColors(lightRaw);

  if (
    Object.keys(darkSanitized).length === 0 &&
    !storage.contains(StorageKeys.CUSTOM_COLORS_CUSTOM_DARK) &&
    !storage.contains(StorageKeys.CUSTOM_COLORS_CUSTOM)
  ) {
    const legacyBrowser = settings.customColors?.primary || safeGetStorage(STORAGE_KEYS.CUSTOM_COLOR);
    if (legacyBrowser) {
      darkSanitized.primary = normalizeHexColor(legacyBrowser, '#3B82F6');
    }
  }

  return {
    family,
    mode,
    presetId,
    customPalettes: {
      dark: darkSanitized,
      light: lightSanitized,
    },
  };
}

export interface SetCustomTokenOptions {
  /** When false, updates live UI state & CSS variables without persisting to AppStorage yet (for 60 FPS dragging). */
  commit?: boolean;
}

export interface ThemeContextValue {
  theme: AppTheme;
  family: ThemeFamily;
  mode: ThemeMode;
  activePresetId: string | null;
  activeThemeName: string;
  customColor: string;
  customColors: Partial<ThemeColors>;
  customPalettes: CustomThemePalettes;
  selectThemeFamily: (nextFamily: ThemeFamily) => void;
  selectPresetTheme: (presetId: string) => void;
  setThemeMode: (nextMode: ThemeMode) => void;
  toggleThemeMode: () => void;
  setCustomColor: (hexColor: string) => void;
  setCustomToken: (key: ThemeTokenKey, value: string, options?: SetCustomTokenOptions) => void;
  commitCustomPalette: () => void;
  setCustomPalette: (colors: Partial<ThemeColors>, targetMode?: ThemeMode) => void;
  applyCustomPreset: (preset: CustomThemePreset) => void;
  resetCustomToken: (key: ThemeTokenKey) => void;
  resetCustomPalette: (targetMode?: ThemeMode) => void;
  cloneCurrentThemeToCustom: () => void;
}

function buildResolvedTheme(
  family: ThemeFamily,
  mode: ThemeMode,
  presetId: string | null,
  customPalettes: CustomThemePalettes
): AppTheme {
  if (family !== 'custom' && presetId) {
    const preset = getCustomThemePresetById(presetId);
    if (preset) {
      return {
        family,
        mode: preset.mode,
        colors: { ...preset.colors },
      };
    }
  }
  const activeCustom = customPalettes[mode];
  return resolveTheme(
    family,
    mode,
    family === 'custom' ? activeCustom : activeCustom.primary ?? '#3B82F6'
  );
}

function resolveActiveThemeName(family: ThemeFamily, presetId: string | null): string {
  if (family !== 'custom' && presetId) {
    const preset = getCustomThemePresetById(presetId);
    if (preset) return preset.name;
  }
  return THEME_PALETTES.find((item) => item.id === family)?.name || 'OLED PURO';
}

const initial = readInitialThemeState();
const defaultTheme = buildResolvedTheme(
  initial.family,
  initial.mode,
  initial.presetId,
  initial.customPalettes
);

export const ThemeContext = React.createContext<ThemeContextValue>({
  theme: defaultTheme,
  family: initial.family,
  mode: initial.mode,
  activePresetId: initial.presetId,
  activeThemeName: resolveActiveThemeName(initial.family, initial.presetId),
  customColor: defaultTheme.colors.primary,
  customColors: initial.customPalettes[initial.mode],
  customPalettes: initial.customPalettes,
  selectThemeFamily: () => {},
  selectPresetTheme: () => {},
  setThemeMode: () => {},
  toggleThemeMode: () => {},
  setCustomColor: () => {},
  setCustomToken: () => {},
  commitCustomPalette: () => {},
  setCustomPalette: () => {},
  applyCustomPreset: () => {},
  resetCustomToken: () => {},
  resetCustomPalette: () => {},
  cloneCurrentThemeToCustom: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [initialState] = React.useState(readInitialThemeState);
  const [family, setFamily] = React.useState<ThemeFamily>(initialState.family);
  const [mode, setMode] = React.useState<ThemeMode>(initialState.mode);
  const [presetId, setPresetId] = React.useState<string | null>(initialState.presetId);
  const [customPalettes, setCustomPalettes] = React.useState<CustomThemePalettes>(
    initialState.customPalettes
  );

  const familyRef = React.useRef(family);
  const modeRef = React.useRef(mode);
  const presetIdRef = React.useRef(presetId);
  const palettesRef = React.useRef(customPalettes);
  familyRef.current = family;
  modeRef.current = mode;
  presetIdRef.current = presetId;
  palettesRef.current = customPalettes;

  const activeCustomColors = customPalettes[mode];
  const customColor =
    activeCustomColors.primary ?? (mode === 'light' ? '#2563EB' : '#3B82F6');

  const theme = React.useMemo(
    () => buildResolvedTheme(family, mode, presetId, customPalettes),
    [family, mode, presetId, customPalettes]
  );

  const activeThemeName = React.useMemo(
    () => resolveActiveThemeName(family, presetId),
    [family, presetId]
  );

  React.useLayoutEffect(() => {
    syncThemeCssVariables(theme);
  }, [theme]);

  React.useEffect(() => {
    return AppStorage.addSettingsListener((settings) => {
      const nextFamily = fromStorageFamily(settings.themeFamily);
      const validPreset =
        nextFamily === 'custom' ? undefined : getCustomThemePresetById(settings.themePresetId);
      const nextPresetId = validPreset ? validPreset.id : null;
      const nextMode = validPreset ? validPreset.mode : readModeFromSettings(settings, nextFamily);

      setFamily((prev) => (prev === nextFamily ? prev : nextFamily));
      setPresetId((prev) => (prev === nextPresetId ? prev : nextPresetId));
      setMode((prev) => (prev === nextMode ? prev : nextMode));

      safeSetStorage(STORAGE_KEYS.FAMILY, nextFamily);
      persistModeFoucKeys(nextFamily, nextMode);
      persistPresetFoucKeys(validPreset ?? null);
    });
  }, []);

  const persistPalette = React.useCallback((nextMode: ThemeMode, nextMap: Partial<ThemeColors>) => {
    AppStorage.setCustomThemePalette(nextMode, nextMap as Record<string, string>);
    const nextAll: CustomThemePalettes = {
      ...palettesRef.current,
      [nextMode]: nextMap,
    };
    palettesRef.current = nextAll;
    persistCustomFoucKeys(nextAll, modeRef.current);
  }, []);

  const selectThemeFamily = React.useCallback((nextFamily: ThemeFamily) => {
    const currentFamily = familyRef.current;
    const currentMode = modeRef.current;
    const currentPresetId = presetIdRef.current;

    // If clicking the currently active core theme (and no preset is active), toggle Dark <-> Light
    if (nextFamily === currentFamily && !currentPresetId) {
      const toggled: ThemeMode = currentMode === 'dark' ? 'light' : 'dark';
      modeRef.current = toggled;
      setMode(toggled);
      persistModeFoucKeys(currentFamily, toggled);
      persistCustomFoucKeys(palettesRef.current, toggled);
      persistThemeToAppStorage(currentFamily, toggled, null);
      return;
    }

    const settings = AppStorage.getSettings();
    const storedMode = readModeFromSettings(settings, nextFamily);
    familyRef.current = nextFamily;
    presetIdRef.current = null;
    modeRef.current = storedMode;
    setFamily(nextFamily);
    setPresetId(null);
    setMode(storedMode);
    safeSetStorage(STORAGE_KEYS.FAMILY, nextFamily);
    persistModeFoucKeys(nextFamily, storedMode);
    persistPresetFoucKeys(null);
    persistCustomFoucKeys(palettesRef.current, storedMode);
    persistThemeToAppStorage(nextFamily, storedMode, null);
  }, []);

  const setThemeMode = React.useCallback((nextMode: ThemeMode) => {
    const currentFamily = familyRef.current;
    const currentPreset = getCustomThemePresetById(presetIdRef.current);

    if (currentPreset && currentPreset.mode !== nextMode) {
      const paired = getCustomThemePresetById(currentPreset.pairedPresetId);
      if (paired && paired.mode === nextMode) {
        familyRef.current = 'oled';
        presetIdRef.current = paired.id;
        modeRef.current = nextMode;
        setFamily('oled');
        setPresetId(paired.id);
        setMode(nextMode);
        safeSetStorage(STORAGE_KEYS.FAMILY, 'oled');
        persistModeFoucKeys('oled', nextMode);
        persistPresetFoucKeys(paired);
        persistThemeToAppStorage('oled', nextMode, paired.id);
        return;
      }

      // No paired preset for target mode: switch cleanly to base theme in target mode
      familyRef.current = 'oled';
      presetIdRef.current = null;
      modeRef.current = nextMode;
      setFamily('oled');
      setPresetId(null);
      setMode(nextMode);
      safeSetStorage(STORAGE_KEYS.FAMILY, 'oled');
      persistModeFoucKeys('oled', nextMode);
      persistPresetFoucKeys(null);
      persistThemeToAppStorage('oled', nextMode, null);
      return;
    }

    modeRef.current = nextMode;
    setMode(nextMode);
    persistModeFoucKeys(currentFamily, nextMode);
    persistCustomFoucKeys(palettesRef.current, nextMode);
    persistThemeToAppStorage(currentFamily, nextMode, presetIdRef.current);
  }, []);

  const selectPresetTheme = React.useCallback(
    (nextPresetId: string) => {
      const preset = getCustomThemePresetById(nextPresetId);
      if (!preset) return;

      // Clicking the already active preset switches mode (to its pair or base opposite mode)
      if (presetIdRef.current === preset.id && familyRef.current !== 'custom') {
        const toggled: ThemeMode = preset.mode === 'dark' ? 'light' : 'dark';
        setThemeMode(toggled);
        return;
      }

      familyRef.current = 'oled';
      presetIdRef.current = preset.id;
      modeRef.current = preset.mode;
      setFamily('oled');
      setPresetId(preset.id);
      setMode(preset.mode);
      safeSetStorage(STORAGE_KEYS.FAMILY, 'oled');
      persistModeFoucKeys('oled', preset.mode);
      persistPresetFoucKeys(preset);
      persistThemeToAppStorage('oled', preset.mode, preset.id);
    },
    [setThemeMode]
  );

  const toggleThemeMode = React.useCallback(() => {
    const toggled: ThemeMode = modeRef.current === 'dark' ? 'light' : 'dark';
    setThemeMode(toggled);
  }, [setThemeMode]);

  const setCustomToken = React.useCallback(
    (key: ThemeTokenKey, value: string, options?: SetCustomTokenOptions) => {
      const allowAlpha = Boolean(TOKEN_ALPHA_MAP.get(key));
      const currentMode = modeRef.current;
      const fallback = resolveTheme('custom', currentMode, palettesRef.current[currentMode]).colors[key];
      const normalized = normalizeColorInput(value, { allowAlpha, fallback });

      const nextMap: Partial<ThemeColors> = {
        ...palettesRef.current[currentMode],
        [key]: normalized,
      };
      const nextAll: CustomThemePalettes = {
        ...palettesRef.current,
        [currentMode]: nextMap,
      };
      palettesRef.current = nextAll;
      setCustomPalettes(nextAll);

      const shouldCommit = options?.commit !== false;
      if (familyRef.current !== 'custom' || presetIdRef.current !== null) {
        familyRef.current = 'custom';
        presetIdRef.current = null;
        setFamily('custom');
        setPresetId(null);
        safeSetStorage(STORAGE_KEYS.FAMILY, 'custom');
        persistModeFoucKeys('custom', currentMode);
        persistPresetFoucKeys(null);
        if (shouldCommit) {
          persistThemeToAppStorage('custom', currentMode, null);
        }
      }
      if (shouldCommit) {
        persistPalette(currentMode, nextMap);
      }
    },
    [persistPalette]
  );

  const commitCustomPalette = React.useCallback(() => {
    const currentMode = modeRef.current;
    const currentMap = palettesRef.current[currentMode];
    persistPalette(currentMode, currentMap);
    if (familyRef.current === 'custom') {
      persistModeFoucKeys('custom', currentMode);
    }
  }, [persistPalette]);

  const setCustomPalette = React.useCallback(
    (colors: Partial<ThemeColors>, targetMode?: ThemeMode) => {
      const resolvedMode = targetMode ?? modeRef.current;
      const sanitized = sanitizeCustomThemeColors(colors);
      const nextAll: CustomThemePalettes = {
        ...palettesRef.current,
        [resolvedMode]: sanitized,
      };
      palettesRef.current = nextAll;
      setCustomPalettes(nextAll);

      presetIdRef.current = null;
      setPresetId(null);
      if (resolvedMode !== modeRef.current) {
        modeRef.current = resolvedMode;
        setMode(resolvedMode);
      }
      if (familyRef.current !== 'custom') {
        familyRef.current = 'custom';
        setFamily('custom');
      }

      safeSetStorage(STORAGE_KEYS.FAMILY, 'custom');
      persistModeFoucKeys('custom', resolvedMode);
      persistPresetFoucKeys(null);
      persistPalette(resolvedMode, sanitized);
      persistThemeToAppStorage('custom', resolvedMode, null);
    },
    [persistPalette]
  );

  const applyCustomPreset = React.useCallback(
    (preset: CustomThemePreset) => {
      setCustomPalette(preset.colors, preset.mode);
    },
    [setCustomPalette]
  );

  const resetCustomToken = React.useCallback(
    (key: ThemeTokenKey) => {
      const currentMode = modeRef.current;
      const nextMap: Partial<ThemeColors> = { ...palettesRef.current[currentMode] };
      delete nextMap[key];

      const nextAll: CustomThemePalettes = {
        ...palettesRef.current,
        [currentMode]: nextMap,
      };
      palettesRef.current = nextAll;
      setCustomPalettes(nextAll);
      persistPalette(currentMode, nextMap);
    },
    [persistPalette]
  );

  const resetCustomPalette = React.useCallback((targetMode?: ThemeMode) => {
    const resolvedMode = targetMode ?? modeRef.current;
    const nextAll: CustomThemePalettes = {
      ...palettesRef.current,
      [resolvedMode]: {},
    };
    palettesRef.current = nextAll;
    setCustomPalettes(nextAll);
    AppStorage.resetCustomThemePalette(resolvedMode);
    persistCustomFoucKeys(nextAll, modeRef.current);
  }, []);

  const cloneCurrentThemeToCustom = React.useCallback(() => {
    const currentTheme = buildResolvedTheme(
      familyRef.current,
      modeRef.current,
      presetIdRef.current,
      palettesRef.current
    );
    setCustomPalette({ ...currentTheme.colors }, currentTheme.mode);
  }, [setCustomPalette]);

  const setCustomColor = React.useCallback(
    (hexColor: string) => {
      const currentMode = modeRef.current;
      const fallback =
        palettesRef.current[currentMode].primary ?? (currentMode === 'light' ? '#2563EB' : '#3B82F6');
      const normalized = normalizeHexColor(hexColor, fallback);
      setCustomToken('primary', normalized, { commit: true });
    },
    [setCustomToken]
  );

  const value = React.useMemo<ThemeContextValue>(
    () => ({
      theme,
      family,
      mode,
      activePresetId: presetId,
      activeThemeName,
      customColor,
      customColors: activeCustomColors,
      customPalettes,
      selectThemeFamily,
      selectPresetTheme,
      setThemeMode,
      toggleThemeMode,
      setCustomColor,
      setCustomToken,
      commitCustomPalette,
      setCustomPalette,
      applyCustomPreset,
      resetCustomToken,
      resetCustomPalette,
      cloneCurrentThemeToCustom,
    }),
    [
      theme,
      family,
      mode,
      presetId,
      activeThemeName,
      customColor,
      activeCustomColors,
      customPalettes,
      selectThemeFamily,
      selectPresetTheme,
      setThemeMode,
      toggleThemeMode,
      setCustomColor,
      setCustomToken,
      commitCustomPalette,
      setCustomPalette,
      applyCustomPreset,
      resetCustomToken,
      resetCustomPalette,
      cloneCurrentThemeToCustom,
    ]
  );

  return React.createElement(ThemeContext.Provider, { value }, children);
}

export function useTheme(): ThemeContextValue {
  return React.useContext(ThemeContext);
}
