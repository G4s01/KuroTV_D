import React from 'react';
import { Check, Copy, RotateCcw } from 'lucide-react';
import {
  QUICK_SWATCH_COLORS,
  colorToOpaqueHex,
  formatRgba,
  getContrastTextColor,
  hsvToRgb,
  parseColorToRgba,
  rgbToHex,
  rgbToHsv,
  type HsvColor,
  type ThemeTokenMeta,
} from '@/theme';
import styles from './appearance.module.css';

export interface CustomColorPickerProps {
  meta: ThemeTokenMeta;
  value: string;
  isOverridden: boolean;
  paletteColors: readonly string[];
  onChange: (nextValue: string, options?: { commit?: boolean }) => void;
  onCommit: () => void;
  onReset: () => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function formatTokenOutput(
  rgb: { r: number; g: number; b: number },
  alpha: number,
  allowAlpha: boolean
): string {
  if (allowAlpha && alpha < 1) {
    return formatRgba({ ...rgb, a: alpha });
  }
  return rgbToHex(rgb);
}

export const CustomColorPicker: React.FC<CustomColorPickerProps> = ({
  meta,
  value,
  isOverridden,
  paletteColors,
  onChange,
  onCommit,
  onReset,
}) => {
  const padRef = React.useRef<HTMLDivElement>(null);
  const draggingRef = React.useRef(false);

  const parsedValue = React.useMemo(
    () => parseColorToRgba(value) ?? { r: 59, g: 130, b: 246, a: 1 },
    [value]
  );

  // Keep HSV in local state so Hue doesn't jump to 0 when saturation/value hits 0
  const [hsv, setHsv] = React.useState<HsvColor>(() => rgbToHsv(parsedValue));
  const [alpha, setAlpha] = React.useState<number>(parsedValue.a);
  const [textDraft, setTextDraft] = React.useState<string>(value);
  const [inputError, setInputError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const lastEmittedRef = React.useRef<string>(value);
  const prevTokenKeyRef = React.useRef<string>(meta.key);
  const pendingCommitTimerRef = React.useRef<number | null>(null);
  const onCommitRef = React.useRef(onCommit);
  onCommitRef.current = onCommit;

  const scheduleDebouncedCommit = React.useCallback(() => {
    if (pendingCommitTimerRef.current !== null) {
      window.clearTimeout(pendingCommitTimerRef.current);
    }
    pendingCommitTimerRef.current = window.setTimeout(() => {
      pendingCommitTimerRef.current = null;
      onCommitRef.current();
    }, 180);
  }, []);

  const flushCommitNow = React.useCallback(() => {
    if (pendingCommitTimerRef.current !== null) {
      window.clearTimeout(pendingCommitTimerRef.current);
      pendingCommitTimerRef.current = null;
    }
    onCommitRef.current();
  }, []);

  React.useEffect(() => {
    return () => {
      if (pendingCommitTimerRef.current !== null) {
        window.clearTimeout(pendingCommitTimerRef.current);
        pendingCommitTimerRef.current = null;
        onCommitRef.current();
      }
    };
  }, []);

  React.useEffect(() => {
    const tokenChanged = prevTokenKeyRef.current !== meta.key;
    prevTokenKeyRef.current = meta.key;

    if (tokenChanged || value !== lastEmittedRef.current) {
      const nextParsed = parseColorToRgba(value) ?? { r: 59, g: 130, b: 246, a: 1 };
      setHsv(rgbToHsv(nextParsed));
      setAlpha(meta.allowAlpha ? nextParsed.a : 1);
      setTextDraft(value);
      setInputError(null);
      lastEmittedRef.current = value;
    }
  }, [meta.key, meta.allowAlpha, value]);

  const emitFromHsvAlpha = React.useCallback(
    (nextHsv: HsvColor, nextAlpha: number, commit: boolean) => {
      const rgb = hsvToRgb(nextHsv);
      const formatted = formatTokenOutput(rgb, nextAlpha, meta.allowAlpha);
      lastEmittedRef.current = formatted;
      setHsv(nextHsv);
      setAlpha(meta.allowAlpha ? nextAlpha : 1);
      setTextDraft(formatted);
      setInputError(null);
      onChange(formatted, { commit });
    },
    [meta.allowAlpha, onChange]
  );

  const updateSvFromClientPoint = React.useCallback(
    (clientX: number, clientY: number, commit: boolean) => {
      const pad = padRef.current;
      if (!pad) return;
      const rect = pad.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const s = clamp(((clientX - rect.left) / rect.width) * 100, 0, 100);
      const v = clamp((1 - (clientY - rect.top) / rect.height) * 100, 0, 100);
      emitFromHsvAlpha({ h: hsv.h, s, v }, alpha, commit);
    },
    [alpha, emitFromHsvAlpha, hsv.h]
  );

  const handlePadPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    updateSvFromClientPoint(e.clientX, e.clientY, false);
  };

  const handlePadPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateSvFromClientPoint(e.clientX, e.clientY, false);
  };

  const handlePadPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    updateSvFromClientPoint(e.clientX, e.clientY, true);
  };

  const handlePadKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 2;
    let nextS = hsv.s;
    let nextV = hsv.v;
    if (e.key === 'ArrowRight') nextS = clamp(hsv.s + step, 0, 100);
    else if (e.key === 'ArrowLeft') nextS = clamp(hsv.s - step, 0, 100);
    else if (e.key === 'ArrowUp') nextV = clamp(hsv.v + step, 0, 100);
    else if (e.key === 'ArrowDown') nextV = clamp(hsv.v - step, 0, 100);
    else return;
    e.preventDefault();
    emitFromHsvAlpha({ h: hsv.h, s: nextS, v: nextV }, alpha, true);
  };

  const handleHueChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextHue = clamp(Number(e.target.value), 0, 360);
    emitFromHsvAlpha({ h: nextHue, s: hsv.s, v: hsv.v }, alpha, false);
    scheduleDebouncedCommit();
  };

  const handleAlphaChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextAlpha = clamp(Number(e.target.value) / 100, 0, 1);
    emitFromHsvAlpha(hsv, nextAlpha, false);
    scheduleDebouncedCommit();
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setTextDraft(raw);

    const parsed = parseColorToRgba(raw);
    if (!parsed) {
      setInputError(
        meta.allowAlpha
          ? 'USA #RRGGBB, RGBA(R, G, B, A) O TRANSPARENT'
          : 'INSERISCI UN CODICE HEX VALIDO (ES. #E50914)'
      );
      return;
    }
    if (!meta.allowAlpha && parsed.a < 1) {
      setInputError('QUESTO TOKEN NON SUPPORTA TRASPARENZA.');
      return;
    }

    const formatted =
      meta.allowAlpha && raw.trim().toLowerCase() === 'transparent'
        ? 'transparent'
        : formatTokenOutput(parsed, meta.allowAlpha ? parsed.a : 1, meta.allowAlpha);
    lastEmittedRef.current = formatted;
    setHsv(rgbToHsv(parsed));
    setAlpha(meta.allowAlpha ? parsed.a : 1);
    setInputError(null);
    onChange(formatted, { commit: true });
  };

  const handleTextBlur = () => {
    if (inputError) {
      setTextDraft(value);
      setInputError(null);
    }
  };

  const handleRgbInput = (channel: 'r' | 'g' | 'b', raw: string) => {
    const num = Number(raw);
    if (!Number.isFinite(num)) return;
    const currentRgb = hsvToRgb(hsv);
    const nextRgb = { ...currentRgb, [channel]: Math.round(clamp(num, 0, 255)) };
    const nextHsv = rgbToHsv(nextRgb);
    emitFromHsvAlpha(nextHsv, alpha, true);
  };

  const handleAlphaInput = (raw: string) => {
    const num = Number(raw);
    if (!Number.isFinite(num)) return;
    emitFromHsvAlpha(hsv, clamp(num / 100, 0, 1), true);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const handleSwatchSelect = (swatchHex: string) => {
    const parsed = parseColorToRgba(swatchHex);
    if (!parsed) return;
    emitFromHsvAlpha(rgbToHsv(parsed), alpha, true);
  };

  const currentRgb = hsvToRgb(hsv);
  const opaqueHex = rgbToHex(currentRgb);
  const hueHex = rgbToHex(hsvToRgb({ h: hsv.h, s: 100, v: 100 }));
  const alphaPercent = Math.round(alpha * 100);

  const uniquePaletteSwatches = React.useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const c of paletteColors) {
      const hex = colorToOpaqueHex(c, '');
      if (!hex || seen.has(hex)) continue;
      seen.add(hex);
      out.push(hex);
      if (out.length >= 8) break;
    }
    return out;
  }, [paletteColors]);

  return (
    <aside
      className={styles.pickerPane}
      aria-label={`EDITOR COLORE ${meta.label}`}
      data-testid="custom-color-picker"
    >
      <div className={styles.pickerHeader}>
        <div className={styles.pickerHeaderLeft}>
          <div className={`${styles.pickerBigSwatch} ${styles.checkerboard}`}>
            <div className={styles.tokenSwatchFill} style={{ backgroundColor: value }} />
          </div>
          <div style={{ minInlineSize: 0 }}>
            <h3 className={styles.pickerTokenTitle}>{meta.label}</h3>
            <span className={styles.pickerTokenVar}>{meta.cssVar}</span>
          </div>
        </div>

        {isOverridden && (
          <button
            type="button"
            className={styles.tokenResetBtn}
            onClick={onReset}
            title="RIPRISTINA VALORE PREDEFINITO"
            aria-label={`RIPRISTINA ${meta.label}`}
            data-testid="picker-reset-token-btn"
          >
            <RotateCcw size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      <p className={styles.pickerDesc}>{meta.description}</p>

      {/* 2D Saturation / Value Gradient Pad */}
      <div
        ref={padRef}
        role="slider"
        tabIndex={0}
        aria-label={`GRADIENTE SATURAZIONE E LUMINOSITÀ ${meta.label}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.s)}
        aria-valuetext={`SATURAZIONE ${Math.round(hsv.s)}%, LUMINOSITÀ ${Math.round(hsv.v)}%`}
        className={styles.svPad}
        style={{ backgroundColor: hueHex }}
        onPointerDown={handlePadPointerDown}
        onPointerMove={handlePadPointerMove}
        onPointerUp={handlePadPointerUp}
        onKeyDown={handlePadKeyDown}
        data-testid="picker-sv-pad"
      >
        <div className={styles.svWhiteLayer} />
        <div className={styles.svBlackLayer} />
        <div
          className={styles.svThumb}
          style={{
            left: `${hsv.s}%`,
            top: `${100 - hsv.v}%`,
            backgroundColor: opaqueHex,
          }}
        />
      </div>

      {/* Hue Slider */}
      <div className={styles.sliderGroup}>
        <div className={styles.sliderLabelRow}>
          <label htmlFor={`hue-slider-${meta.key}`}>TONALITÀ (HUE)</label>
          <span>{Math.round(hsv.h)}°</span>
        </div>
        <div className={styles.gradientSliderTrackWrap}>
          <div className={`${styles.gradientSliderTrackBg} ${styles.hueTrackBg}`} />
          <input
            id={`hue-slider-${meta.key}`}
            type="range"
            min={0}
            max={360}
            step={1}
            value={Math.round(hsv.h)}
            onChange={handleHueChange}
            onPointerUp={flushCommitNow}
            onKeyUp={flushCommitNow}
            className={styles.gradientSlider}
            style={{ ['--slider-thumb-bg' as string]: hueHex }}
            data-testid="picker-hue-slider"
          />
        </div>
      </div>

      {/* Alpha Slider (only for transparent-capable tokens) */}
      {meta.allowAlpha && (
        <div className={styles.sliderGroup}>
          <div className={styles.sliderLabelRow}>
            <label htmlFor={`alpha-slider-${meta.key}`}>OPACITÀ (ALPHA)</label>
            <span>{alphaPercent}%</span>
          </div>
          <div className={styles.gradientSliderTrackWrap}>
            <div className={`${styles.gradientSliderTrackBg} ${styles.checkerboard}`}>
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: `linear-gradient(to right, rgba(${currentRgb.r}, ${currentRgb.g}, ${currentRgb.b}, 0), ${opaqueHex})`,
                }}
              />
            </div>
            <input
              id={`alpha-slider-${meta.key}`}
              type="range"
              min={0}
              max={100}
              step={1}
              value={alphaPercent}
              onChange={handleAlphaChange}
              onPointerUp={flushCommitNow}
              onKeyUp={flushCommitNow}
              className={styles.gradientSlider}
              style={{ ['--slider-thumb-bg' as string]: value === 'transparent' ? 'transparent' : value }}
              data-testid="picker-alpha-slider"
            />
          </div>
          <div className={styles.alphaQuickRow}>
            {[0, 25, 50, 75, 85, 100].map((pct) => (
              <button
                key={pct}
                type="button"
                className={styles.miniPillBtn}
                onClick={() => emitFromHsvAlpha(hsv, pct / 100, true)}
              >
                {pct === 0 ? 'TRASP.' : `${pct}%`}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Direct HEX / RGBA Input */}
      <div className={styles.sliderGroup}>
        <div className={styles.hexInputRow}>
          <div
            className={`${styles.hexInputWrap} ${inputError ? styles.hexInputWrapError : ''}`}
          >
            <span className={styles.hexInputPrefix}>
              {meta.allowAlpha ? 'HEX / RGBA' : 'HEX'}
            </span>
            <input
              type="text"
              value={textDraft}
              onChange={handleTextChange}
              onBlur={handleTextBlur}
              spellCheck={false}
              aria-label={`VALORE COLORE ${meta.label}`}
              data-testid={
                meta.key === 'primary' ? 'theme-custom-color-input' : 'picker-hex-input'
              }
              className={styles.hexTextInput}
            />
          </div>
          <button
            type="button"
            className={styles.iconSquareBtn}
            onClick={handleCopy}
            title="COPIA VALORE COLORE"
            aria-label="COPIA VALORE COLORE"
            data-testid="picker-copy-btn"
          >
            {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
          </button>
        </div>
        {inputError && (
          <p className={styles.pickerHint} role="alert">
            {inputError}
          </p>
        )}
      </div>

      {/* Numeric RGB (and Alpha) Inputs */}
      <div className={`${styles.rgbGrid} ${meta.allowAlpha ? styles.rgbGridAlpha : ''}`}>
        {(['r', 'g', 'b'] as const).map((channel) => (
          <label key={channel} className={styles.rgbField}>
            <span className={styles.rgbFieldLabel}>{channel.toUpperCase()}</span>
            <input
              type="number"
              min={0}
              max={255}
              value={currentRgb[channel]}
              onChange={(e) => handleRgbInput(channel, e.target.value)}
              className={styles.rgbNumberInput}
              aria-label={`CANALE ${channel.toUpperCase()} ${meta.label}`}
            />
          </label>
        ))}
        {meta.allowAlpha && (
          <label className={styles.rgbField}>
            <span className={styles.rgbFieldLabel}>A%</span>
            <input
              type="number"
              min={0}
              max={100}
              value={alphaPercent}
              onChange={(e) => handleAlphaInput(e.target.value)}
              className={styles.rgbNumberInput}
              aria-label={`OPACITÀ PERCENTUALE ${meta.label}`}
            />
          </label>
        )}
      </div>

      {/* Quick Swatches */}
      <div className={styles.swatchSection}>
        <span className={styles.sectionMicroLabel}>PALETTE RAPIDA</span>
        <div className={styles.swatchGrid}>
          {QUICK_SWATCH_COLORS.map((swatch) => {
            const isSelected = opaqueHex.toUpperCase() === swatch.toUpperCase();
            return (
              <button
                key={swatch}
                type="button"
                className={`${styles.swatchBtn} ${isSelected ? styles.swatchBtnActive : ''}`}
                style={{ backgroundColor: swatch }}
                onClick={() => handleSwatchSelect(swatch)}
                title={swatch}
                aria-label={`IMPOSTA COLORE ${swatch}`}
                aria-pressed={isSelected}
              >
                {isSelected && (
                  <Check
                    size={12}
                    style={{ color: getContrastTextColor(swatch) }}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {uniquePaletteSwatches.length > 0 && (
        <div className={styles.swatchSection}>
          <span className={styles.sectionMicroLabel}>COLORI GIÀ NEL TEMA</span>
          <div className={styles.swatchGrid}>
            {uniquePaletteSwatches.map((swatch) => (
              <button
                key={swatch}
                type="button"
                className={styles.swatchBtn}
                style={{ backgroundColor: swatch }}
                onClick={() => handleSwatchSelect(swatch)}
                title={`RIUSA ${swatch}`}
                aria-label={`RIUSA COLORE TEMA ${swatch}`}
              />
            ))}
          </div>
        </div>
      )}
    </aside>
  );
};
