import React from 'react';
import {
  AppStorage,
  StorageKeys,
  type AppSettings,
  type ThemeFamily as StorageThemeFamily,
} from '@/services/storage/app-storage';
import { storage } from '@/services/storage/storage-adapter';
import {
  resolveTheme,
  syncThemeCssVariables,
  normalizeHexColor,
  type AppTheme,
  type ThemeFamily,
  type ThemeMode,
} from './themes';

const STORAGE_KEYS = {
  FAMILY: 'kuro.theme.family',
  MODE: 'kuro.theme.mode',
  PIKACHU_MODE: 'kuro.theme.pikachuMode',
  ORCHID_MODE: 'kuro.theme.orchidMode',
  RAINBOW_MODE: 'kuro.theme.rainbowMode',
  CUSTOM_COLOR: 'kuro.theme.customColor',
} as const;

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
}

function persistThemeToAppStorage(family: ThemeFamily, mode: ThemeMode, customColor?: string): void {
  const partial: Partial<AppSettings> = {
    themeFamily: toStorageFamily(family),
    themeMode: mode === 'light' ? 'light' : 'oled',
  };
  if (family === 'pikachu') partial.pikachuMode = mode;
  if (family === 'orchid') partial.orchidMode = mode;
  if (family === 'rainbow') partial.rainbowMode = mode;
  if (customColor) {
    AppStorage.setCustomColor('custom', 'primary', customColor);
  }
  AppStorage.saveSettings(partial);
}

function readInitialThemeState(): {
  family: ThemeFamily;
  mode: ThemeMode;
  customColor: string;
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

  const mode = readModeFromSettings(settings, family);
  const customStored =
    AppStorage.getCustomColors('custom').primary ||
    settings.customColors?.primary ||
    safeGetStorage(STORAGE_KEYS.CUSTOM_COLOR);
  const customColor = normalizeHexColor(customStored ?? null, '#3B82F6');

  return { family, mode, customColor };
}

export interface ThemeContextValue {
  theme: AppTheme;
  family: ThemeFamily;
  mode: ThemeMode;
  customColor: string;
  selectThemeFamily: (nextFamily: ThemeFamily) => void;
  setThemeMode: (nextMode: ThemeMode) => void;
  toggleThemeMode: () => void;
  setCustomColor: (hexColor: string) => void;
}

const initial = readInitialThemeState();
const defaultTheme = resolveTheme(initial.family, initial.mode, initial.customColor);

export const ThemeContext = React.createContext<ThemeContextValue>({
  theme: defaultTheme,
  family: initial.family,
  mode: initial.mode,
  customColor: initial.customColor,
  selectThemeFamily: () => {},
  setThemeMode: () => {},
  toggleThemeMode: () => {},
  setCustomColor: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [family, setFamily] = React.useState<ThemeFamily>(() => readInitialThemeState().family);
  const [mode, setMode] = React.useState<ThemeMode>(() => readInitialThemeState().mode);
  const [customColor, setCustomColorState] = React.useState<string>(
    () => readInitialThemeState().customColor
  );

  const theme = React.useMemo(
    () => resolveTheme(family, mode, customColor),
    [family, mode, customColor]
  );

  React.useLayoutEffect(() => {
    syncThemeCssVariables(theme);
  }, [theme]);

  React.useEffect(() => {
    return AppStorage.addSettingsListener((settings) => {
      const nextFamily = fromStorageFamily(settings.themeFamily);
      const nextMode = readModeFromSettings(settings, nextFamily);
      const nextCustom = normalizeHexColor(
        AppStorage.getCustomColors('custom').primary ?? settings.customColors?.primary ?? null,
        customColor
      );

      setFamily((prev) => (prev === nextFamily ? prev : nextFamily));
      setMode((prev) => (prev === nextMode ? prev : nextMode));
      setCustomColorState((prev) => (prev === nextCustom ? prev : nextCustom));

      safeSetStorage(STORAGE_KEYS.FAMILY, nextFamily);
      persistModeFoucKeys(nextFamily, nextMode);
      safeSetStorage(STORAGE_KEYS.CUSTOM_COLOR, nextCustom);
    });
  }, [customColor]);

  const selectThemeFamily = React.useCallback(
    (nextFamily: ThemeFamily) => {
      if (nextFamily === family) {
        // Clicking the already active theme toggles Dark OLED <-> High-Contrast Light
        const toggled: ThemeMode = mode === 'dark' ? 'light' : 'dark';
        setMode(toggled);
        persistModeFoucKeys(family, toggled);
        persistThemeToAppStorage(family, toggled);
        return;
      }

      const settings = AppStorage.getSettings();
      const storedMode = readModeFromSettings(settings, nextFamily);
      setFamily(nextFamily);
      setMode(storedMode);
      safeSetStorage(STORAGE_KEYS.FAMILY, nextFamily);
      persistModeFoucKeys(nextFamily, storedMode);
      persistThemeToAppStorage(nextFamily, storedMode);
    },
    [family, mode]
  );

  const setThemeMode = React.useCallback(
    (nextMode: ThemeMode) => {
      setMode(nextMode);
      persistModeFoucKeys(family, nextMode);
      persistThemeToAppStorage(family, nextMode);
    },
    [family]
  );

  const toggleThemeMode = React.useCallback(() => {
    const toggled: ThemeMode = mode === 'dark' ? 'light' : 'dark';
    setMode(toggled);
    persistModeFoucKeys(family, toggled);
    persistThemeToAppStorage(family, toggled);
  }, [family, mode]);

  const setCustomColor = React.useCallback(
    (hexColor: string) => {
      const normalized = normalizeHexColor(hexColor, customColor);
      setCustomColorState(normalized);
      safeSetStorage(STORAGE_KEYS.CUSTOM_COLOR, normalized);
      if (family !== 'custom') {
        setFamily('custom');
        safeSetStorage(STORAGE_KEYS.FAMILY, 'custom');
      }
      persistThemeToAppStorage('custom', mode, normalized);
    },
    [customColor, family, mode]
  );

  const value = React.useMemo<ThemeContextValue>(
    () => ({
      theme,
      family,
      mode,
      customColor,
      selectThemeFamily,
      setThemeMode,
      toggleThemeMode,
      setCustomColor,
    }),
    [theme, family, mode, customColor, selectThemeFamily, setThemeMode, toggleThemeMode, setCustomColor]
  );

  return React.createElement(ThemeContext.Provider, { value }, children);
}

export function useTheme(): ThemeContextValue {
  return React.useContext(ThemeContext);
}
