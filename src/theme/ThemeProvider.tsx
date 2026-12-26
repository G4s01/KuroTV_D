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
  MAX_CUSTOM_THEMES,
  THEME_TOKEN_META,
  createCustomThemeEntry,
  getCustomThemePresetById,
  getUserCustomThemeById,
  sanitizeCustomThemeName,
  sanitizeCustomThemes,
  type CustomThemeEntry,
  type CustomThemePreset,
  type ThemeSettings,
  type ThemeTokenKey,
} from './customPresets';
import {
  THEME_FOUC_KEYS,
  persistCustomFoucKeys,
  persistModeFoucKeys,
  persistPresetFoucKeys,
  persistThemeSettingsFoucKeys,
  safeGetFoucStorage,
  safeSetFoucStorage,
} from './fouc';
import {
  THEME_PALETTES,
  normalizeHexColor,
  resolveTheme,
  sanitizeCustomThemeColors,
  syncThemeCssVariables,
  type AppTheme,
  type ThemeColors,
  type ThemeFamily,
  type ThemeMode,
} from './themes';

const TOKEN_ALPHA_MAP = new Map<ThemeTokenKey, boolean>(
  THEME_TOKEN_META.map((meta) => [meta.key, meta.allowAlpha])
);

export interface CustomThemePalettes {
  dark: Partial<ThemeColors>;
  light: Partial<ThemeColors>;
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
    return safeGetFoucStorage(THEME_FOUC_KEYS.PIKACHU_MODE) === 'light' ? 'light' : 'dark';
  }
  if (family === 'orchid') {
    if (settings.orchidMode) return settings.orchidMode === 'light' ? 'light' : 'dark';
    return safeGetFoucStorage(THEME_FOUC_KEYS.ORCHID_MODE) === 'light' ? 'light' : 'dark';
  }
  if (family === 'rainbow') {
    if (settings.rainbowMode) return settings.rainbowMode === 'light' ? 'light' : 'dark';
    return safeGetFoucStorage(THEME_FOUC_KEYS.RAINBOW_MODE) === 'light' ? 'light' : 'dark';
  }
  if (family === 'custom') {
    if (settings.customMode) return settings.customMode === 'light' ? 'light' : 'dark';
    return safeGetFoucStorage(THEME_FOUC_KEYS.CUSTOM_MODE) === 'light' ? 'light' : 'dark';
  }
  if (storage.contains(StorageKeys.APP_SETTINGS) || storage.contains(StorageKeys.THEME_MODE)) {
    return settings.themeMode === 'light' ? 'light' : 'dark';
  }
  return safeGetFoucStorage(THEME_FOUC_KEYS.MODE) === 'light' ? 'light' : 'dark';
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

function areShallowObjectsEqual(
  a: Record<string, unknown>,
  b: Record<string, unknown>
): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

function areCustomThemesEqual(
  a: readonly CustomThemeEntry[],
  b: readonly CustomThemeEntry[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ea = a[i];
    const eb = b[i];
    if (
      ea.id !== eb.id ||
      ea.name !== eb.name ||
      ea.mode !== eb.mode ||
      ea.updatedAt !== eb.updatedAt ||
      ea.createdAt !== eb.createdAt ||
      !areShallowObjectsEqual(
        ea.colors as unknown as Record<string, unknown>,
        eb.colors as unknown as Record<string, unknown>
      )
    ) {
      return false;
    }
  }
  return true;
}

function readInitialThemeState(): {
  family: ThemeFamily;
  mode: ThemeMode;
  presetId: string | null;
  customPalettes: CustomThemePalettes;
  customThemes: CustomThemeEntry[];
} {
  const hasPersistedSettings =
    storage.contains(StorageKeys.APP_SETTINGS) || storage.contains(StorageKeys.THEME_MODE);
  const settings = AppStorage.getSettings();
  const customThemes = AppStorage.getCustomThemes();

  let family: ThemeFamily;
  if (hasPersistedSettings && settings.themeFamily) {
    family = fromStorageFamily(settings.themeFamily);
  } else {
    const rawFamily = safeGetFoucStorage(THEME_FOUC_KEYS.FAMILY);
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
    safeGetFoucStorage(THEME_FOUC_KEYS.PRESET_ID);
  const validPreset =
    family === 'custom'
      ? undefined
      : getCustomThemePresetById(rawPresetId) ??
        getUserCustomThemeById(customThemes, rawPresetId);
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
    const legacyBrowser =
      settings.customColors?.primary || safeGetFoucStorage(THEME_FOUC_KEYS.CUSTOM_COLOR);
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
    customThemes,
  };
}

export interface SetCustomTokenOptions {
  /** When false, updates live UI state & CSS variables without persisting to AppStorage yet (for 60 FPS dragging). */
  commit?: boolean;
}

export interface CreateCustomThemeInput {
  name: string;
  mode: ThemeMode;
  colors?: Partial<ThemeColors>;
  activate?: boolean;
}

export interface UpdateCustomThemePatch {
  name?: string;
  mode?: ThemeMode;
  colors?: Partial<ThemeColors>;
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
  customThemes: CustomThemeEntry[];
  selectThemeFamily: (nextFamily: ThemeFamily) => void;
  selectPresetTheme: (presetId: string) => void;
  selectCustomTheme: (themeId: string) => void;
  createCustomTheme: (input: CreateCustomThemeInput) => CustomThemeEntry | null;
  updateCustomTheme: (id: string, patch: UpdateCustomThemePatch) => void;
  renameCustomTheme: (id: string, nextName: string) => void;
  deleteCustomTheme: (id: string) => void;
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
  applyThemeSettingsSnapshot: (settings: ThemeSettings) => void;
}

function buildResolvedTheme(
  family: ThemeFamily,
  mode: ThemeMode,
  presetId: string | null,
  customPalettes: CustomThemePalettes,
  customThemes: readonly CustomThemeEntry[]
): AppTheme {
  if (family !== 'custom' && presetId) {
    const preset =
      getCustomThemePresetById(presetId) ?? getUserCustomThemeById(customThemes, presetId);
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

function resolveActiveThemeName(
  family: ThemeFamily,
  presetId: string | null,
  customThemes: readonly CustomThemeEntry[]
): string {
  if (family !== 'custom' && presetId) {
    const preset =
      getCustomThemePresetById(presetId) ?? getUserCustomThemeById(customThemes, presetId);
    if (preset) return preset.name;
  }
  return THEME_PALETTES.find((item) => item.id === family)?.name || 'OLED PURO';
}

const initial = readInitialThemeState();
const defaultTheme = buildResolvedTheme(
  initial.family,
  initial.mode,
  initial.presetId,
  initial.customPalettes,
  initial.customThemes
);

export const ThemeContext = React.createContext<ThemeContextValue>({
  theme: defaultTheme,
  family: initial.family,
  mode: initial.mode,
  activePresetId: initial.presetId,
  activeThemeName: resolveActiveThemeName(
    initial.family,
    initial.presetId,
    initial.customThemes
  ),
  customColor: defaultTheme.colors.primary,
  customColors: initial.customPalettes[initial.mode],
  customPalettes: initial.customPalettes,
  customThemes: initial.customThemes,
  selectThemeFamily: () => {},
  selectPresetTheme: () => {},
  selectCustomTheme: () => {},
  createCustomTheme: () => null,
  updateCustomTheme: () => {},
  renameCustomTheme: () => {},
  deleteCustomTheme: () => {},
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
  applyThemeSettingsSnapshot: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [initialState] = React.useState(readInitialThemeState);
  const [family, setFamily] = React.useState<ThemeFamily>(initialState.family);
  const [mode, setMode] = React.useState<ThemeMode>(initialState.mode);
  const [presetId, setPresetId] = React.useState<string | null>(initialState.presetId);
  const [customPalettes, setCustomPalettes] = React.useState<CustomThemePalettes>(
    initialState.customPalettes
  );
  const [customThemes, setCustomThemes] = React.useState<CustomThemeEntry[]>(
    initialState.customThemes
  );

  const familyRef = React.useRef(family);
  const modeRef = React.useRef(mode);
  const presetIdRef = React.useRef(presetId);
  const palettesRef = React.useRef(customPalettes);
  const customThemesRef = React.useRef(customThemes);
  familyRef.current = family;
  modeRef.current = mode;
  presetIdRef.current = presetId;
  palettesRef.current = customPalettes;
  customThemesRef.current = customThemes;

  const activeCustomColors = customPalettes[mode];
  const customColor =
    activeCustomColors.primary ?? (mode === 'light' ? '#2563EB' : '#3B82F6');

  const theme = React.useMemo(
    () => buildResolvedTheme(family, mode, presetId, customPalettes, customThemes),
    [family, mode, presetId, customPalettes, customThemes]
  );

  const activeThemeName = React.useMemo(
    () => resolveActiveThemeName(family, presetId, customThemes),
    [family, presetId, customThemes]
  );

  React.useLayoutEffect(() => {
    syncThemeCssVariables(theme);
  }, [theme]);

  // Synchronize live from AppStorage (covers remote sync pulls & profile switches)
  React.useEffect(() => {
    return AppStorage.addSettingsListener((settings) => {
      const nextThemes = AppStorage.getCustomThemes();
      const nextDark = sanitizeCustomThemeColors(AppStorage.getCustomThemePalette('dark'));
      const nextLight = sanitizeCustomThemeColors(AppStorage.getCustomThemePalette('light'));

      const nextFamily = fromStorageFamily(settings.themeFamily);
      const validPreset =
        nextFamily === 'custom'
          ? undefined
          : getCustomThemePresetById(settings.themePresetId) ??
            getUserCustomThemeById(nextThemes, settings.themePresetId);
      const nextPresetId = validPreset ? validPreset.id : null;
      const nextMode = validPreset ? validPreset.mode : readModeFromSettings(settings, nextFamily);

      if (!areCustomThemesEqual(customThemesRef.current, nextThemes)) {
        customThemesRef.current = nextThemes;
        setCustomThemes(nextThemes);
      }

      if (
        !areShallowObjectsEqual(
          palettesRef.current.dark as Record<string, unknown>,
          nextDark as Record<string, unknown>
        ) ||
        !areShallowObjectsEqual(
          palettesRef.current.light as Record<string, unknown>,
          nextLight as Record<string, unknown>
        )
      ) {
        const nextPalettes = { dark: nextDark, light: nextLight };
        palettesRef.current = nextPalettes;
        setCustomPalettes(nextPalettes);
      }

      familyRef.current = nextFamily;
      presetIdRef.current = nextPresetId;
      modeRef.current = nextMode;
      setFamily((prev) => (prev === nextFamily ? prev : nextFamily));
      setPresetId((prev) => (prev === nextPresetId ? prev : nextPresetId));
      setMode((prev) => (prev === nextMode ? prev : nextMode));

      safeSetFoucStorage(THEME_FOUC_KEYS.FAMILY, nextFamily);
      persistModeFoucKeys(nextFamily, nextMode);
      persistPresetFoucKeys(validPreset ?? null);
      persistCustomFoucKeys({ dark: nextDark, light: nextLight }, nextMode);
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
    safeSetFoucStorage(THEME_FOUC_KEYS.FAMILY, nextFamily);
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
        safeSetFoucStorage(THEME_FOUC_KEYS.FAMILY, 'oled');
        persistModeFoucKeys('oled', nextMode);
        persistPresetFoucKeys(paired);
        persistThemeToAppStorage('oled', nextMode, paired.id);
        return;
      }

      familyRef.current = 'oled';
      presetIdRef.current = null;
      modeRef.current = nextMode;
      setFamily('oled');
      setPresetId(null);
      setMode(nextMode);
      safeSetFoucStorage(THEME_FOUC_KEYS.FAMILY, 'oled');
      persistModeFoucKeys('oled', nextMode);
      persistPresetFoucKeys(null);
      persistThemeToAppStorage('oled', nextMode, null);
      return;
    }

    const activeUserTheme = getUserCustomThemeById(
      customThemesRef.current,
      presetIdRef.current
    );
    if (activeUserTheme && activeUserTheme.mode !== nextMode) {
      familyRef.current = 'oled';
      presetIdRef.current = null;
      modeRef.current = nextMode;
      setFamily('oled');
      setPresetId(null);
      setMode(nextMode);
      safeSetFoucStorage(THEME_FOUC_KEYS.FAMILY, 'oled');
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
      if (preset) {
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
        safeSetFoucStorage(THEME_FOUC_KEYS.FAMILY, 'oled');
        persistModeFoucKeys('oled', preset.mode);
        persistPresetFoucKeys(preset);
        persistThemeToAppStorage('oled', preset.mode, preset.id);
        return;
      }

      const userTheme = getUserCustomThemeById(customThemesRef.current, nextPresetId);
      if (!userTheme) return;

      familyRef.current = 'oled';
      presetIdRef.current = userTheme.id;
      modeRef.current = userTheme.mode;
      setFamily('oled');
      setPresetId(userTheme.id);
      setMode(userTheme.mode);
      safeSetFoucStorage(THEME_FOUC_KEYS.FAMILY, 'oled');
      persistModeFoucKeys('oled', userTheme.mode);
      persistPresetFoucKeys(userTheme);
      persistThemeToAppStorage('oled', userTheme.mode, userTheme.id);
    },
    [setThemeMode]
  );

  const selectCustomTheme = React.useCallback(
    (themeId: string) => {
      const userTheme = getUserCustomThemeById(customThemesRef.current, themeId);
      if (!userTheme) return;

      familyRef.current = 'oled';
      presetIdRef.current = userTheme.id;
      modeRef.current = userTheme.mode;
      setFamily('oled');
      setPresetId(userTheme.id);
      setMode(userTheme.mode);
      safeSetFoucStorage(THEME_FOUC_KEYS.FAMILY, 'oled');
      persistModeFoucKeys('oled', userTheme.mode);
      persistPresetFoucKeys(userTheme);
      persistThemeToAppStorage('oled', userTheme.mode, userTheme.id);
    },
    []
  );

  const createCustomTheme = React.useCallback(
    (input: CreateCustomThemeInput): CustomThemeEntry | null => {
      if (customThemesRef.current.length >= MAX_CUSTOM_THEMES) {
        return null;
      }
      const cleanName = sanitizeCustomThemeName(input.name);
      if (!cleanName) {
        return null;
      }
      const entry = createCustomThemeEntry({
        name: cleanName,
        mode: input.mode,
        colors: input.colors,
      });
      const nextThemes = sanitizeCustomThemes([...customThemesRef.current, entry]);
      customThemesRef.current = nextThemes;
      setCustomThemes(nextThemes);

      const shouldActivate = input.activate !== false;
      if (shouldActivate) {
        const snapshot: ThemeSettings = {
          ...AppStorage.getThemeSettingsSnapshot(),
          family: 'oled',
          mode: entry.mode,
          presetId: entry.id,
          customThemes: nextThemes,
        };
        familyRef.current = 'oled';
        presetIdRef.current = entry.id;
        modeRef.current = entry.mode;
        setFamily('oled');
        setPresetId(entry.id);
        setMode(entry.mode);
        AppStorage.applyThemeSettings(snapshot, false);
      } else {
        AppStorage.saveCustomThemes(nextThemes, false);
      }
      return entry;
    },
    []
  );

  const updateCustomTheme = React.useCallback(
    (id: string, patch: UpdateCustomThemePatch) => {
      const idx = customThemesRef.current.findIndex((t) => t.id === id);
      if (idx === -1) return;

      const current = customThemesRef.current[idx];
      const nextMode = patch.mode ?? current.mode;
      const nextName =
        patch.name !== undefined
          ? sanitizeCustomThemeName(patch.name) || current.name
          : current.name;
      const sanitizedColors = patch.colors
        ? sanitizeCustomThemeColors(patch.colors)
        : undefined;
      const nextEntry: CustomThemeEntry = {
        ...current,
        name: nextName,
        mode: nextMode,
        colors: sanitizedColors
          ? { ...current.colors, ...sanitizedColors }
          : current.colors,
        updatedAt: Date.now(),
      };
      const nextThemes = [...customThemesRef.current];
      nextThemes[idx] = nextEntry;
      customThemesRef.current = nextThemes;
      setCustomThemes(nextThemes);

      const isActive = presetIdRef.current === id && familyRef.current !== 'custom';
      if (isActive && nextEntry.mode !== modeRef.current) {
        modeRef.current = nextEntry.mode;
        setMode(nextEntry.mode);
      }
      if (isActive) {
        persistPresetFoucKeys(nextEntry);
      }
      AppStorage.saveCustomThemes(nextThemes, false);
    },
    []
  );

  const renameCustomTheme = React.useCallback(
    (id: string, nextName: string) => {
      const idx = customThemesRef.current.findIndex((t) => t.id === id);
      if (idx === -1) return;
      const sanitized = sanitizeCustomThemeName(nextName);
      if (!sanitized) return;
      updateCustomTheme(id, { name: sanitized });
    },
    [updateCustomTheme]
  );

  const deleteCustomTheme = React.useCallback((id: string) => {
    const existing = getUserCustomThemeById(customThemesRef.current, id);
    if (!existing) return;

    const nextThemes = customThemesRef.current.filter((t) => t.id !== id);
    customThemesRef.current = nextThemes;
    setCustomThemes(nextThemes);

    const wasActive = familyRef.current !== 'custom' && presetIdRef.current === id;
    if (wasActive) {
      const snapshot: ThemeSettings = {
        ...AppStorage.getThemeSettingsSnapshot(),
        family: 'oled',
        mode: existing.mode,
        presetId: null,
        customThemes: nextThemes,
      };
      familyRef.current = 'oled';
      presetIdRef.current = null;
      modeRef.current = existing.mode;
      setFamily('oled');
      setPresetId(null);
      setMode(existing.mode);
      AppStorage.applyThemeSettings(snapshot, false);
      return;
    }

    AppStorage.saveCustomThemes(nextThemes, false);
  }, []);

  const toggleThemeMode = React.useCallback(() => {
    const toggled: ThemeMode = modeRef.current === 'dark' ? 'light' : 'dark';
    setThemeMode(toggled);
  }, [setThemeMode]);

  const setCustomToken = React.useCallback(
    (key: ThemeTokenKey, value: string, options?: SetCustomTokenOptions) => {
      const allowAlpha = Boolean(TOKEN_ALPHA_MAP.get(key));
      const currentMode = modeRef.current;
      const fallback = resolveTheme('custom', currentMode, palettesRef.current[currentMode]).colors[
        key
      ];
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
        safeSetFoucStorage(THEME_FOUC_KEYS.FAMILY, 'custom');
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

      safeSetFoucStorage(THEME_FOUC_KEYS.FAMILY, 'custom');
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
      palettesRef.current,
      customThemesRef.current
    );
    setCustomPalette({ ...currentTheme.colors }, currentTheme.mode);
  }, [setCustomPalette]);

  const applyThemeSettingsSnapshot = React.useCallback((settings: ThemeSettings) => {
    const normalized = AppStorage.applyThemeSettings(settings, false);
    familyRef.current = normalized.family;
    presetIdRef.current = normalized.presetId;
    modeRef.current = normalized.mode;
    palettesRef.current = normalized.customPalettes;
    customThemesRef.current = normalized.customThemes;
    setFamily(normalized.family);
    setPresetId(normalized.presetId);
    setMode(normalized.mode);
    setCustomPalettes(normalized.customPalettes);
    setCustomThemes(normalized.customThemes);
    persistThemeSettingsFoucKeys(normalized);
  }, []);

  const setCustomColor = React.useCallback(
    (hexColor: string) => {
      const currentMode = modeRef.current;
      const fallback =
        palettesRef.current[currentMode].primary ??
        (currentMode === 'light' ? '#2563EB' : '#3B82F6');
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
      customThemes,
      selectThemeFamily,
      selectPresetTheme,
      selectCustomTheme,
      createCustomTheme,
      updateCustomTheme,
      renameCustomTheme,
      deleteCustomTheme,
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
      applyThemeSettingsSnapshot,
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
      customThemes,
      selectThemeFamily,
      selectPresetTheme,
      selectCustomTheme,
      createCustomTheme,
      updateCustomTheme,
      renameCustomTheme,
      deleteCustomTheme,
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
      applyThemeSettingsSnapshot,
    ]
  );

  return React.createElement(ThemeContext.Provider, { value }, children);
}

export function useTheme(): ThemeContextValue {
  return React.useContext(ThemeContext);
}
