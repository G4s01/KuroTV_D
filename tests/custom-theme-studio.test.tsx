import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppearanceSettingsView } from '@/components/settings/ThemeSettingsCard';
import { AppStorage, StorageKeys } from '@/services/storage/app-storage';
import { desktopStorageAdapter } from '@/services/storage/storage-adapter';
import {
  DEFAULT_OLED_COLORS,
  MAX_CUSTOM_THEMES,
  THEME_TOKEN_KEYS,
  THEME_TOKEN_META,
  ThemeProvider,
  createCustomThemeEntry,
  deriveAccentTokens,
  formatRgba,
  getContrastBadge,
  getContrastRatio,
  getUserCustomThemeById,
  hexToHsv,
  hexToRgb,
  hsvToHex,
  normalizeColorInput,
  normalizeThemeSettings,
  parseColorToRgba,
  parseThemePaletteJson,
  resolveTheme,
  resolveThemeColors,
  rgbToHex,
  sanitizeCustomThemeColors,
  sanitizeCustomThemes,
  serializeThemePaletteJson,
  syncThemeCssVariables,
  useTheme,
} from '@/theme';

beforeEach(() => {
  localStorage.clear();
  desktopStorageAdapter.resetForTesting();
  document.documentElement.removeAttribute('style');
});

describe('Color Math & WCAG Utilities', () => {
  it('converts accurately across HEX, RGB, HSV and RGBA formats', () => {
    expect(hexToRgb('#E50914')).toEqual({ r: 229, g: 9, b: 20 });
    expect(rgbToHex({ r: 229, g: 9, b: 20 })).toBe('#E50914');
    expect(hexToRgb('#0F8')).toEqual({ r: 0, g: 255, b: 136 });

    const hsv = hexToHsv('#3B82F6');
    expect(hsv.h).toBeGreaterThan(210);
    expect(hsv.h).toBeLessThan(225);
    const roundtrip = hsvToHex(hsv);
    const rtRgb = hexToRgb(roundtrip)!;
    const origRgb = hexToRgb('#3B82F6')!;
    expect(Math.abs(rtRgb.r - origRgb.r)).toBeLessThanOrEqual(2);
    expect(Math.abs(rtRgb.g - origRgb.g)).toBeLessThanOrEqual(2);
    expect(Math.abs(rtRgb.b - origRgb.b)).toBeLessThanOrEqual(2);

    expect(parseColorToRgba('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseColorToRgba('rgba(10, 20, 30, 0.5)')).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
    expect(formatRgba({ r: 10, g: 20, b: 30, a: 0.5 })).toBe('rgba(10, 20, 30, 0.5)');
    expect(normalizeColorInput('abc', { allowAlpha: false })).toBe('#AABBCC');
    expect(normalizeColorInput('rgba(255, 0, 0, 0.25)', { allowAlpha: true })).toBe(
      'rgba(255, 0, 0, 0.25)'
    );
    expect(normalizeColorInput('not-a-color', { fallback: '#112233' })).toBe('#112233');
  });

  it('computes accurate WCAG contrast ratios and levels', () => {
    const maxContrast = getContrastRatio('#FFFFFF', '#000000');
    expect(maxContrast).toBeCloseTo(21, 0);
    expect(getContrastBadge(maxContrast).level).toBe('AAA');

    const lowContrast = getContrastRatio('#333333', '#111111');
    expect(lowContrast).toBeLessThan(3);
    expect(getContrastBadge(lowContrast).level).toBe('BASSO');
    expect(getContrastBadge(5.0).level).toBe('AA');
    expect(getContrastBadge(3.4).level).toBe('AA*');
  });

  it('derives cohesive accent tokens for dark and light modes', () => {
    const dark = deriveAccentTokens('#10B981', 'dark');
    expect(dark.primary).toBe('#10B981');
    expect(dark.accent).toBe('#10B981');
    expect(dark.focusGlow).toContain('rgba(');
    expect(dark.focusCard).toMatch(/^#[0-9A-F]{6}$/);

    const light = deriveAccentTokens('#3B82F6', 'light');
    expect(light.primary).toBe('#3B82F6');
    expect(light.primaryHover).not.toBe(dark.primaryHover);
  });
});

describe('Theme Core & Dual-Mode Storage', () => {
  it('exposes all 19 ThemeColors tokens and syncs every CSS variable including focusGlow & surface-elevated', () => {
    expect(THEME_TOKEN_META.length).toBe(19);
    const fullCustom = {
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
    };

    const resolved = resolveTheme('custom', 'dark', fullCustom);
    expect(resolved.colors).toEqual(fullCustom);

    syncThemeCssVariables(resolved);
    expect(document.documentElement.style.getPropertyValue('--kuro-bg')).toBe('#0A0E17');
    expect(document.documentElement.style.getPropertyValue('--kuro-focus-glow')).toBe(
      'rgba(122, 162, 247, 0.25)'
    );
    expect(document.documentElement.style.getPropertyValue('--kuro-overlay')).toBe(
      'rgba(5, 8, 16, 0.85)'
    );
    expect(document.documentElement.style.getPropertyValue('--kuro-surface-elevated')).toMatch(
      /^#[0-9A-F]{6}$/
    );
  });

  it('sanitizes invalid keys and rejects transparency on opaque tokens', () => {
    const cleaned = sanitizeCustomThemeColors({
      primary: '#ff00aa',
      background: 'rgba(0, 0, 0, 0.5)', // invalid for opaque token
      overlay: 'rgba(0, 0, 0, 0.5)', // allowed
      focusGlow: 'transparent', // allowed
      unknownKey: '#FFFFFF',
      text: 'url(evil)',
    });
    expect(cleaned).toEqual({
      primary: '#FF00AA',
      overlay: 'rgba(0, 0, 0, 0.5)',
      focusGlow: 'transparent',
    });
  });

  it('migrates legacy custom.primary safely and keeps dark/light custom palettes isolated', () => {
    AppStorage.setObject(StorageKeys.CUSTOM_COLORS_CUSTOM, { primary: '#FF5500' });
    expect(AppStorage.getCustomThemePalette('dark')).toEqual({ primary: '#FF5500' });
    expect(AppStorage.getCustomThemePalette('light')).toEqual({});

    AppStorage.setCustomThemePalette('light', { background: '#FAF6EE', primary: '#B45309' });
    expect(AppStorage.getCustomThemePalette('dark')).toEqual({ primary: '#FF5500' });
    expect(AppStorage.getCustomThemePalette('light')).toEqual({
      background: '#FAF6EE',
      primary: '#B45309',
    });

    AppStorage.resetCustomThemePalette('dark');
    expect(AppStorage.getCustomThemePalette('dark')).toEqual({});
    expect(AppStorage.getCustomThemePalette('light')).toEqual({
      background: '#FAF6EE',
      primary: '#B45309',
    });
  });

  it('supports cloneCurrentThemeToCustom in ThemeProvider', () => {
    const Probe: React.FC = () => {
      const { family, theme, selectThemeFamily, cloneCurrentThemeToCustom } = useTheme();
      return (
        <div>
          <span data-testid="probe">{`${family}:${theme.colors.primary}:${theme.colors.focusCard}`}</span>
          <button type="button" onClick={() => selectThemeFamily('orchid')}>
            ORCHID
          </button>
          <button type="button" onClick={cloneCurrentThemeToCustom}>
            CLONE
          </button>
        </div>
      );
    };

    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>
    );

    fireEvent.click(screen.getByText('ORCHID'));
    expect(screen.getByTestId('probe')).toHaveTextContent('orchid:#E941FB:#1E0F3D');

    fireEvent.click(screen.getByText('CLONE'));
    expect(screen.getByTestId('probe')).toHaveTextContent('custom:#E941FB:#1E0F3D');
    expect(AppStorage.getCustomThemePalette('dark').primary).toBe('#E941FB');
  });
});

describe('AppearanceSettingsView & CustomThemeStudio UI', () => {
  it('hides studio on presets, opens on CUSTOM selection, and allows editing all 19 tokens + alpha + HEX', () => {
    render(
      <ThemeProvider>
        <AppearanceSettingsView onBack={vi.fn()} />
      </ThemeProvider>
    );

    // Studio is hidden on default theme
    expect(screen.getByTestId('theme-live-preview')).toBeInTheDocument();
    expect(screen.queryByTestId('custom-theme-studio')).not.toBeInTheDocument();

    // Presets live in the main theme gallery and do NOT auto-open Custom Studio
    fireEvent.click(screen.getByTestId('theme-palette-tokyo-night'));
    expect(document.documentElement.style.getPropertyValue('--kuro-bg')).toBe('#0A0E17');
    expect(document.documentElement.style.getPropertyValue('--kuro-primary')).toBe('#7AA2F7');
    expect(screen.queryByTestId('custom-theme-studio')).not.toBeInTheDocument();

    // Clone current preset directly into Custom Studio
    fireEvent.click(screen.getByTestId('theme-clone-to-custom-btn'));
    expect(screen.getByTestId('custom-theme-studio')).toBeInTheDocument();
    // Preset strip is no longer duplicated inside the Custom Studio
    expect(screen.queryByTestId('custom-preset-tokyo-night')).not.toBeInTheDocument();

    // All 19 tokens must be rendered
    for (const key of THEME_TOKEN_KEYS) {
      expect(screen.getByTestId(`custom-token-row-${key}`)).toBeInTheDocument();
    }

    // Filter by group
    fireEvent.click(screen.getByTestId('custom-group-semantic'));
    expect(screen.getByTestId('custom-token-row-success')).toBeInTheDocument();
    expect(screen.queryByTestId('custom-token-row-background')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('custom-group-all'));

    // Edit primary via HEX input (compat testId)
    const primaryInput = screen.getByTestId('theme-custom-color-input') as HTMLInputElement;
    fireEvent.change(primaryInput, { target: { value: '#00F5D4' } });
    expect(document.documentElement.style.getPropertyValue('--kuro-primary')).toBe('#00F5D4');

    // Select background and change it -> propagates to --kuro-bg
    fireEvent.click(screen.getByTestId('custom-token-row-background'));
    const hexInput = screen.getByTestId('picker-hex-input') as HTMLInputElement;
    fireEvent.change(hexInput, { target: { value: '#0B1020' } });
    expect(document.documentElement.style.getPropertyValue('--kuro-bg')).toBe('#0B1020');

    // Select overlay (alpha-enabled) and verify alpha slider is visible and updates --kuro-overlay
    fireEvent.click(screen.getByTestId('custom-token-row-overlay'));
    const alphaSlider = screen.getByTestId('picker-alpha-slider') as HTMLInputElement;
    expect(alphaSlider).toBeInTheDocument();
    fireEvent.change(alphaSlider, { target: { value: '50' } });
    expect(document.documentElement.style.getPropertyValue('--kuro-overlay')).toContain('0.5');

    // Apply Hue slider
    const hueSlider = screen.getByTestId('picker-hue-slider') as HTMLInputElement;
    fireEvent.change(hueSlider, { target: { value: '180' } });
    expect(hueSlider.value).toBe('180');
  });

  it('selects unified presets, clones into custom, validates JSON import/export, resets single token & resets all via ConfirmModal', () => {
    render(
      <ThemeProvider>
        <AppearanceSettingsView onBack={vi.fn()} />
      </ThemeProvider>
    );

    // Select Tokyo Night from the main gallery and clone it into Custom Studio
    fireEvent.click(screen.getByTestId('theme-palette-tokyo-night'));
    expect(document.documentElement.style.getPropertyValue('--kuro-bg')).toBe('#0A0E17');
    expect(document.documentElement.style.getPropertyValue('--kuro-primary')).toBe('#7AA2F7');
    expect(screen.queryByTestId('custom-theme-studio')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('theme-clone-to-custom-btn'));
    expect(screen.getByTestId('custom-theme-studio')).toBeInTheDocument();

    // Reset single token (background back to #000000)
    fireEvent.click(screen.getByTestId('custom-token-reset-background'));
    expect(document.documentElement.style.getPropertyValue('--kuro-bg')).toBe('#000000');

    // Auto-derive accents
    fireEvent.click(screen.getByTestId('custom-auto-derive-btn'));
    expect(AppStorage.getCustomThemePalette('dark').primaryHover).toMatch(/^#[0-9A-F]{6}$/);

    // JSON Drawer: invalid JSON shows inline error
    fireEvent.click(screen.getByTestId('custom-json-toggle-btn'));
    const textarea = screen.getByTestId('custom-json-textarea') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: '{broken json' } });
    fireEvent.click(screen.getByTestId('custom-json-import-btn'));
    expect(screen.getByTestId('custom-json-error')).toBeInTheDocument();

    // Valid JSON import applies colors
    fireEvent.change(textarea, {
      target: {
        value: JSON.stringify({
          mode: 'dark',
          colors: { background: '#12081F', primary: '#F472B6' },
        }),
      },
    });
    fireEvent.click(screen.getByTestId('custom-json-import-btn'));
    expect(screen.getByTestId('custom-json-notice')).toHaveTextContent('IMPORTATI 2 COLORI');
    expect(document.documentElement.style.getPropertyValue('--kuro-bg')).toBe('#12081F');
    expect(document.documentElement.style.getPropertyValue('--kuro-primary')).toBe('#F472B6');

    // Reset all opens ConfirmModal (no window.confirm)
    fireEvent.click(screen.getByTestId('custom-reset-all-btn'));
    expect(
      screen.getByRole('heading', { name: 'RIPRISTINA TEMA PERSONALIZZATO' })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'RIPRISTINA' }));
    expect(document.documentElement.style.getPropertyValue('--kuro-bg')).toBe('#000000');
    expect(document.documentElement.style.getPropertyValue('--kuro-primary')).toBe('#3B82F6');
  });

  it('keeps custom dark and custom light palettes completely independent when toggling mode', () => {
    render(
      <ThemeProvider>
        <AppearanceSettingsView onBack={vi.fn()} />
      </ThemeProvider>
    );

    // Select Emerald from unified gallery, clone to custom dark
    fireEvent.click(screen.getByTestId('theme-palette-emerald'));
    expect(document.documentElement.style.getPropertyValue('--kuro-primary')).toBe('#10B981');
    fireEvent.click(screen.getByTestId('theme-clone-to-custom-btn'));
    expect(screen.getByTestId('custom-theme-studio')).toBeInTheDocument();

    // Toggle to Light mode
    fireEvent.click(screen.getByTestId('theme-toggle-mode-btn'));
    expect(document.documentElement.getAttribute('data-theme-mode')).toBe('light');
    expect(document.documentElement.style.getPropertyValue('--kuro-bg')).toBe('#FFFFFF');

    // Pick Sakura Light from unified gallery and clone into custom light
    fireEvent.click(screen.getByTestId('theme-palette-sakura-light'));
    expect(document.documentElement.style.getPropertyValue('--kuro-bg')).toBe('#FFF7FA');
    fireEvent.click(screen.getByTestId('theme-clone-to-custom-btn'));

    // Toggle back to Dark mode -> Emerald custom palette is still intact
    fireEvent.click(screen.getByTestId('theme-toggle-mode-btn'));
    expect(document.documentElement.getAttribute('data-theme-mode')).toBe('dark');
    expect(document.documentElement.style.getPropertyValue('--kuro-primary')).toBe('#10B981');
    expect(document.documentElement.style.getPropertyValue('--kuro-bg')).toBe('#000000');
  });

  it('pairs dark/light presets on mode toggle and omits OLED from generic appearance labels', () => {
    render(
      <ThemeProvider>
        <AppearanceSettingsView onBack={vi.fn()} />
      </ThemeProvider>
    );

    expect(screen.getByText('TEMI & PALETTE DINAMICA')).toBeInTheDocument();
    expect(screen.getByTestId('theme-toggle-mode-btn')).toHaveTextContent('MODALITÀ: DARK');

    fireEvent.click(screen.getByTestId('theme-palette-nord-dark'));
    expect(document.documentElement.style.getPropertyValue('--kuro-primary')).toBe('#88C0D0');

    // Toggling mode switches Nord Dark -> Nord Light automatically
    fireEvent.click(screen.getByTestId('theme-toggle-mode-btn'));
    expect(document.documentElement.getAttribute('data-theme-mode')).toBe('light');
    expect(document.documentElement.style.getPropertyValue('--kuro-primary')).toBe('#3B6EA5');
    expect(screen.getByTestId('theme-toggle-mode-btn')).toHaveTextContent('MODALITÀ: LIGHT');
  });

  it('sanitizes customThemes, enforces cap 24, normalizes legacy aliases, and parses single/flat/dual JSON', () => {
    const valid = createCustomThemeEntry({
      id: 'user-midnight',
      name: '  midnight   gold ',
      mode: 'dark',
      colors: {
        primary: '#f59e0b',
        background: 'rgba(0,0,0,0.5)', // rejected on opaque token -> defaults to #000000
        focusGlow: 'rgba(245, 158, 11, 0.3)', // allowed
      },
      createdAt: 100,
      updatedAt: 200,
    });

    const sanitized = sanitizeCustomThemes([
      { id: 'tokyo-night', name: 'COLLISION', mode: 'dark', colors: {} }, // curated collision rejected
      { id: 'INVALID ID!', name: 'BAD', mode: 'dark', colors: {} }, // bad regex rejected
      { id: 'user-empty', name: '   ', mode: 'dark', colors: {} }, // empty name rejected
      valid,
      { ...valid, name: 'MIDNIGHT OLDER', updatedAt: 150 }, // older duplicate ignored
      { ...valid, name: 'MIDNIGHT NEWER', updatedAt: 300 }, // newer duplicate wins
    ]);

    expect(sanitized).toHaveLength(1);
    expect(sanitized[0].id).toBe('user-midnight');
    expect(sanitized[0].name).toBe('MIDNIGHT NEWER');
    expect(sanitized[0].colors.primary).toBe('#F59E0B');
    expect(sanitized[0].colors.background).toBe('#000000');
    expect(sanitized[0].colors.focusGlow).toBe('rgba(245, 158, 11, 0.3)');
    expect(Object.keys(sanitized[0].colors)).toHaveLength(19);
    expect(getUserCustomThemeById(sanitized, 'user-midnight')?.name).toBe('MIDNIGHT NEWER');

    // Enforce MAX_CUSTOM_THEMES = 24
    const overflow = Array.from({ length: MAX_CUSTOM_THEMES + 6 }, (_, i) => ({
      id: `user-theme-${i}`,
      name: `TEMA ${i}`,
      mode: 'dark',
      colors: { primary: '#3B82F6' },
      createdAt: i,
      updatedAt: i,
    }));
    expect(sanitizeCustomThemes(overflow)).toHaveLength(MAX_CUSTOM_THEMES);

    // normalizeThemeSettings: legacy alias 'default' -> 'oled', custom forces presetId null, user theme locks mode
    const normLegacy = normalizeThemeSettings({ family: 'default', mode: 'dark', presetId: 'tokyo-night' });
    expect(normLegacy.family).toBe('oled');
    expect(normLegacy.presetId).toBe('tokyo-night');

    const normCustom = normalizeThemeSettings({ family: 'custom', mode: 'light', presetId: 'tokyo-night' });
    expect(normCustom.family).toBe('custom');
    expect(normCustom.presetId).toBeNull();

    const normUser = normalizeThemeSettings({
      family: 'pikachu',
      mode: 'light', // mismatched -> forced to user theme mode ('dark')
      presetId: 'user-midnight',
      customThemes: sanitized,
    });
    expect(normUser.family).toBe('oled');
    expect(normUser.mode).toBe('dark');
    expect(normUser.presetId).toBe('user-midnight');
    expect(resolveThemeColors(normUser).primary).toBe('#F59E0B');

    // JSON parse/serialize: single, flat, and dual-mode
    const singleJson = serializeThemePaletteJson({
      kind: 'single',
      mode: 'dark',
      colors: { ...DEFAULT_OLED_COLORS, primary: '#123456' },
    });
    const parsedSingle = parseThemePaletteJson(singleJson, 'light');
    expect(parsedSingle).toMatchObject({ ok: true, kind: 'single', mode: 'dark' });

    const parsedFlat = parseThemePaletteJson(
      JSON.stringify({ primary: '#10b981', background: 'rgba(1,2,3,0.4)', overlay: 'rgba(0,0,0,0.6)' }),
      'dark'
    );
    expect(parsedFlat.ok).toBe(true);
    if (parsedFlat.ok && parsedFlat.kind === 'single') {
      expect(parsedFlat.colors).toEqual({
        primary: '#10B981',
        overlay: 'rgba(0, 0, 0, 0.6)',
      });
    }

    const dualJson = serializeThemePaletteJson({
      kind: 'dual',
      customPalettes: {
        dark: { primary: '#00F5D4' },
        light: { primary: '#C2185B', background: '#FFF7FA' },
      },
    });
    const parsedDual = parseThemePaletteJson(dualJson, 'dark');
    expect(parsedDual).toMatchObject({
      ok: true,
      kind: 'dual',
      darkCount: 1,
      lightCount: 2,
      tokenCount: 3,
    });
  });

  it('supports customThemes CRUD (create, rename, edit token, dual JSON import, delete via ConfirmModal) and cap at 24', () => {
    render(
      <ThemeProvider>
        <AppearanceSettingsView onBack={vi.fn()} />
      </ThemeProvider>
    );

    expect(screen.getByTestId('theme-live-preview')).toBeInTheDocument();
    expect(screen.getByTestId('user-custom-themes-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('custom-theme-studio')).not.toBeInTheDocument();

    // Create a new custom theme via modal
    fireEvent.click(screen.getByTestId('theme-create-custom-btn'));
    expect(screen.getByTestId('create-custom-theme-modal')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('create-custom-theme-name-input'), {
      target: { value: 'Midnight Gold' },
    });
    fireEvent.click(screen.getByTestId('create-custom-theme-mode-dark'));
    fireEvent.click(screen.getByTestId('create-custom-theme-base-blank'));
    fireEvent.click(screen.getByTestId('create-custom-theme-submit-btn'));

    // Studio opens automatically while preview remains visible
    expect(screen.getByTestId('custom-theme-studio')).toBeInTheDocument();
    expect(screen.getByTestId('theme-live-preview')).toBeInTheDocument();
    expect(screen.getByTestId('studio-custom-theme-name-input')).toHaveValue('MIDNIGHT GOLD');

    // Rename & edit primary token
    fireEvent.change(screen.getByTestId('studio-custom-theme-name-input'), {
      target: { value: 'Amber Night' },
    });
    fireEvent.change(screen.getByTestId('theme-custom-color-input'), {
      target: { value: '#F59E0B' },
    });
    expect(document.documentElement.style.getPropertyValue('--kuro-primary')).toBe('#F59E0B');
    expect(screen.getByTestId('theme-live-preview-label')).toHaveTextContent('AMBER NIGHT • DARK');

    const storedThemes = AppStorage.getCustomThemes();
    expect(storedThemes).toHaveLength(1);
    expect(storedThemes[0].name).toBe('AMBER NIGHT');
    expect(storedThemes[0].colors.primary).toBe('#F59E0B');

    // Close studio -> stays hidden until edited or CUSTOM clicked
    fireEvent.click(screen.getByTestId('custom-close-studio-btn'));
    expect(screen.queryByTestId('custom-theme-studio')).not.toBeInTheDocument();
    expect(screen.getByTestId('theme-live-preview')).toBeInTheDocument();

    // Dual-mode JSON import inside scratchpad studio
    fireEvent.click(screen.getByTestId('theme-palette-custom'));
    expect(screen.getByTestId('custom-theme-studio')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('custom-json-toggle-btn'));
    fireEvent.change(screen.getByTestId('custom-json-textarea'), {
      target: {
        value: JSON.stringify({
          version: 1,
          customPalettes: {
            dark: { primary: '#22D3EE', background: '#081018' },
            light: { primary: '#BE123C', background: '#FFF1F2' },
          },
        }),
      },
    });
    fireEvent.click(screen.getByTestId('custom-json-import-btn'));
    expect(screen.getByTestId('custom-json-notice')).toHaveTextContent(
      'IMPORTATI 2 COLORI DARK E 2 COLORI LIGHT.'
    );
    expect(AppStorage.getCustomThemePalette('dark')).toEqual({
      primary: '#22D3EE',
      background: '#081018',
    });
    expect(AppStorage.getCustomThemePalette('light')).toEqual({
      primary: '#BE123C',
      background: '#FFF1F2',
    });

    // Delete custom theme via ConfirmModal (no window.confirm)
    const themeId = storedThemes[0].id;
    fireEvent.click(screen.getByTestId(`user-theme-delete-${themeId}`));
    expect(
      screen.getByRole('heading', { name: 'ELIMINA TEMA PERSONALIZZATO' })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ELIMINA' }));
    expect(AppStorage.getCustomThemes()).toHaveLength(0);
    expect(screen.getByTestId('user-custom-themes-empty')).toBeInTheDocument();
  });

  it('disables + NUOVO TEMA when reaching MAX_CUSTOM_THEMES (24)', () => {
    const fullList = Array.from({ length: MAX_CUSTOM_THEMES }, (_, i) =>
      createCustomThemeEntry({
        id: `user-cap-${i}`,
        name: `TEMA ${i + 1}`,
        mode: i % 2 === 0 ? 'dark' : 'light',
        colors: { primary: '#7AA2F7' },
        createdAt: 1000 + i,
        updatedAt: 1000 + i,
      })
    );
    AppStorage.saveCustomThemes(fullList, true);

    render(
      <ThemeProvider>
        <AppearanceSettingsView onBack={vi.fn()} />
      </ThemeProvider>
    );

    expect(screen.getByText('TEMI AGGIUNTIVI CREATI (24 / 24)')).toBeInTheDocument();
    expect(screen.getByTestId('theme-create-custom-btn')).toBeDisabled();
  });
});
