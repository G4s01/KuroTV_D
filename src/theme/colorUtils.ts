export interface RgbColor {
  r: number; // 0..255
  g: number; // 0..255
  b: number; // 0..255
}

export interface RgbaColor extends RgbColor {
  a: number; // 0..1
}

export interface HsvColor {
  h: number; // 0..360
  s: number; // 0..100
  v: number; // 0..100
}

export type ContrastLevel = 'AAA' | 'AA' | 'AA*' | 'BASSO';

export interface ContrastBadgeInfo {
  level: ContrastLevel;
  label: string;
  ratioText: string;
  passesNormalText: boolean;
  passesLargeText: boolean;
}

export interface NormalizeColorOptions {
  allowAlpha?: boolean;
  fallback?: string;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function toHexByte(n: number): string {
  return Math.round(clamp(n, 0, 255))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
}

export function rgbToHex({ r, g, b }: RgbColor): string {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

export function hexToRgb(hex: string): RgbColor | null {
  if (typeof hex !== 'string') return null;
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean) || /^[0-9a-fA-F]{8}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return null;
}

export function rgbToHsv({ r, g, b }: RgbColor): HsvColor {
  const rn = clamp(r, 0, 255) / 255;
  const gn = clamp(g, 0, 255) / 255;
  const bn = clamp(b, 0, 255) / 255;

  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) {
      h = ((gn - bn) / d) % 6;
    } else if (max === gn) {
      h = (bn - rn) / d + 2;
    } else {
      h = (rn - gn) / d + 4;
    }
    h *= 60;
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;

  return {
    h: Math.round(h) % 360,
    s: Math.round(s * 10) / 10,
    v: Math.round(v * 10) / 10,
  };
}

export function hsvToRgb({ h, s, v }: HsvColor): RgbColor {
  const hn = ((Number.isFinite(h) ? h : 0) % 360 + 360) % 360;
  const sn = clamp(s, 0, 100) / 100;
  const vn = clamp(v, 0, 100) / 100;

  const c = vn * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = vn - c;

  let rn = 0;
  let gn = 0;
  let bn = 0;

  if (hn < 60) {
    rn = c;
    gn = x;
  } else if (hn < 120) {
    rn = x;
    gn = c;
  } else if (hn < 180) {
    gn = c;
    bn = x;
  } else if (hn < 240) {
    gn = x;
    bn = c;
  } else if (hn < 300) {
    rn = x;
    bn = c;
  } else {
    rn = c;
    bn = x;
  }

  return {
    r: Math.round((rn + m) * 255),
    g: Math.round((gn + m) * 255),
    b: Math.round((bn + m) * 255),
  };
}

export function hexToHsv(hex: string): HsvColor {
  const rgb = hexToRgb(hex) ?? { r: 59, g: 130, b: 246 };
  return rgbToHsv(rgb);
}

export function hsvToHex(hsv: HsvColor): string {
  return rgbToHex(hsvToRgb(hsv));
}

export function formatAlpha(alpha: number): string {
  const clamped = clamp(alpha, 0, 1);
  const rounded = Math.round(clamped * 100) / 100;
  if (rounded === 0) return '0';
  if (rounded === 1) return '1';
  return rounded.toFixed(2).replace(/0$/, '');
}

export function formatRgba({ r, g, b, a }: RgbaColor): string {
  const rn = Math.round(clamp(r, 0, 255));
  const gn = Math.round(clamp(g, 0, 255));
  const bn = Math.round(clamp(b, 0, 255));
  return `rgba(${rn}, ${gn}, ${bn}, ${formatAlpha(a)})`;
}

export function rgbaToHex8({ r, g, b, a }: RgbaColor): string {
  const alphaByte = Math.round(clamp(a, 0, 1) * 255);
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}${toHexByte(alphaByte)}`;
}

export function parseColorToRgba(input: string | null | undefined): RgbaColor | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;

  if (trimmed === 'transparent') {
    return { r: 0, g: 0, b: 0, a: 0 };
  }

  const cleanHex = trimmed.replace(/^#/, '');
  if (/^[0-9a-f]{3}$/.test(cleanHex)) {
    return {
      r: parseInt(cleanHex[0] + cleanHex[0], 16),
      g: parseInt(cleanHex[1] + cleanHex[1], 16),
      b: parseInt(cleanHex[2] + cleanHex[2], 16),
      a: 1,
    };
  }
  if (/^[0-9a-f]{4}$/.test(cleanHex)) {
    return {
      r: parseInt(cleanHex[0] + cleanHex[0], 16),
      g: parseInt(cleanHex[1] + cleanHex[1], 16),
      b: parseInt(cleanHex[2] + cleanHex[2], 16),
      a: Math.round((parseInt(cleanHex[3] + cleanHex[3], 16) / 255) * 100) / 100,
    };
  }
  if (/^[0-9a-f]{6}$/.test(cleanHex)) {
    return {
      r: parseInt(cleanHex.slice(0, 2), 16),
      g: parseInt(cleanHex.slice(2, 4), 16),
      b: parseInt(cleanHex.slice(4, 6), 16),
      a: 1,
    };
  }
  if (/^[0-9a-f]{8}$/.test(cleanHex)) {
    return {
      r: parseInt(cleanHex.slice(0, 2), 16),
      g: parseInt(cleanHex.slice(2, 4), 16),
      b: parseInt(cleanHex.slice(4, 6), 16),
      a: Math.round((parseInt(cleanHex.slice(6, 8), 16) / 255) * 100) / 100,
    };
  }

  const rgbMatch = trimmed.match(
    /^rgba?\(\s*([0-9]{1,3}(?:\.[0-9]+)?)\s*,\s*([0-9]{1,3}(?:\.[0-9]+)?)\s*,\s*([0-9]{1,3}(?:\.[0-9]+)?)(?:\s*,\s*([0-9]*\.?[0-9]+))?\s*\)$/
  );
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    const a = rgbMatch[4] !== undefined ? Number(rgbMatch[4]) : 1;
    if ([r, g, b, a].some(Number.isNaN)) return null;
    if (r < 0 || r > 255 || g < 0 || g > 255 || b < 0 || b > 255 || a < 0 || a > 1) {
      return null;
    }
    return {
      r: Math.round(r),
      g: Math.round(g),
      b: Math.round(b),
      a: Math.round(a * 100) / 100,
    };
  }

  return null;
}

export function isValidColorInput(input: string, allowAlpha = false): boolean {
  const parsed = parseColorToRgba(input);
  if (!parsed) return false;
  if (!allowAlpha && parsed.a < 1) return false;
  return true;
}

export function normalizeColorInput(
  input: string | null | undefined,
  options: NormalizeColorOptions = {}
): string {
  const allowAlpha = Boolean(options.allowAlpha);
  const fallback = options.fallback ?? (allowAlpha ? 'rgba(0, 0, 0, 0.85)' : '#3B82F6');
  const parsed = parseColorToRgba(input);
  if (!parsed) return fallback;

  if (!allowAlpha) {
    return rgbToHex(parsed);
  }
  if (typeof input === 'string' && input.trim().toLowerCase() === 'transparent') {
    return 'transparent';
  }
  if (parsed.a < 1) {
    return formatRgba(parsed);
  }
  return rgbToHex(parsed);
}

export function colorToOpaqueHex(color: string, fallback = '#000000'): string {
  const parsed = parseColorToRgba(color);
  if (!parsed) return fallback;
  return rgbToHex(parsed);
}

export function mixRgb(a: RgbColor, b: RgbColor, weightB: number): RgbColor {
  const t = clamp(weightB, 0, 1);
  return {
    r: Math.round(a.r + (b.r - a.r) * t),
    g: Math.round(a.g + (b.g - a.g) * t),
    b: Math.round(a.b + (b.b - a.b) * t),
  };
}

export function compositeRgba(fg: RgbaColor, bg: RgbColor): RgbColor {
  const a = clamp(fg.a, 0, 1);
  return {
    r: Math.round(fg.r * a + bg.r * (1 - a)),
    g: Math.round(fg.g * a + bg.g * (1 - a)),
    b: Math.round(fg.b * a + bg.b * (1 - a)),
  };
}

function linearizeChannel(channel: number): number {
  const c = clamp(channel, 0, 255) / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function getRelativeLuminance(rgb: RgbColor): number {
  const r = linearizeChannel(rgb.r);
  const g = linearizeChannel(rgb.g);
  const b = linearizeChannel(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function getContrastRatio(foreground: string, background: string): number {
  const bgParsed = parseColorToRgba(background) ?? { r: 0, g: 0, b: 0, a: 1 };
  const bgRgb = bgParsed.a < 1 ? compositeRgba(bgParsed, { r: 0, g: 0, b: 0 }) : bgParsed;
  const fgParsed = parseColorToRgba(foreground) ?? { r: 255, g: 255, b: 255, a: 1 };
  const fgRgb = fgParsed.a < 1 ? compositeRgba(fgParsed, bgRgb) : fgParsed;

  const l1 = getRelativeLuminance(fgRgb);
  const l2 = getRelativeLuminance(bgRgb);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function formatContrastRatio(ratio: number): string {
  return `${Math.max(1, ratio).toFixed(1)}:1`;
}

export function getContrastBadge(ratio: number): ContrastBadgeInfo {
  const ratioText = formatContrastRatio(ratio);
  if (ratio >= 7) {
    return {
      level: 'AAA',
      label: 'AAA',
      ratioText,
      passesNormalText: true,
      passesLargeText: true,
    };
  }
  if (ratio >= 4.5) {
    return {
      level: 'AA',
      label: 'AA',
      ratioText,
      passesNormalText: true,
      passesLargeText: true,
    };
  }
  if (ratio >= 3) {
    return {
      level: 'AA*',
      label: 'AA LARGE',
      ratioText,
      passesNormalText: false,
      passesLargeText: true,
    };
  }
  return {
    level: 'BASSO',
    label: 'BASSO',
    ratioText,
    passesNormalText: false,
    passesLargeText: false,
  };
}

/**
 * Computes high-contrast foreground text color (#000000 or #FFFFFF)
 * from a hex background color using YIQ perceptual luminance.
 */
export function getContrastTextColor(hexColor?: string): string {
  if (!hexColor || typeof hexColor !== 'string') return '#FFFFFF';
  const clean = hexColor.replace('#', '').trim();
  if (clean.length === 6 && /^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.substring(0, 2), 16);
    const g = parseInt(clean.substring(2, 4), 16);
    const b = parseInt(clean.substring(4, 6), 16);
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq >= 150 ? '#000000' : '#FFFFFF';
  }
  if (clean.length === 3 && /^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq >= 150 ? '#000000' : '#FFFFFF';
  }
  return '#FFFFFF';
}

export function deriveAccentTokens(
  primaryHex: string,
  mode: 'dark' | 'light'
): {
  primary: string;
  primaryHover: string;
  accent: string;
  focusRing: string;
  borderActive: string;
  focusCard: string;
  focusGlow: string;
} {
  const rgb = hexToRgb(primaryHex) ?? { r: 59, g: 130, b: 246 };
  const primary = rgbToHex(rgb);
  const hsv = rgbToHsv(rgb);

  const hoverRgb =
    mode === 'dark'
      ? hsvToRgb({
          h: hsv.h,
          s: clamp(hsv.s + 4, 0, 100),
          v: clamp(hsv.v + (hsv.v > 88 ? -12 : 12), 15, 100),
        })
      : hsvToRgb({
          h: hsv.h,
          s: clamp(hsv.s + 6, 0, 100),
          v: clamp(hsv.v - 14, 15, 95),
        });

  const baseBg: RgbColor = mode === 'dark' ? { r: 10, g: 10, b: 10 } : { r: 255, g: 255, b: 255 };
  const focusCardRgb = mixRgb(baseBg, rgb, mode === 'dark' ? 0.16 : 0.12);
  const focusGlow = formatRgba({ r: rgb.r, g: rgb.g, b: rgb.b, a: mode === 'dark' ? 0.28 : 0.2 });

  return {
    primary,
    primaryHover: rgbToHex(hoverRgb),
    accent: primary,
    focusRing: primary,
    borderActive: primary,
    focusCard: rgbToHex(focusCardRgb),
    focusGlow,
  };
}
