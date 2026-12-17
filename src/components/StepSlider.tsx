import React from 'react';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './StepSlider.module.css';

export interface StepItem<T> {
  label: string;
  value: T;
  description?: string;
}

export interface StepSliderProps<T> {
  steps: StepItem<T>[];
  value: T;
  onChange: (newValue: T) => void;
  disabled?: boolean;
  disabledDescription?: string;
  isInactive?: (step: StepItem<T>) => boolean;
  findActiveIndex?: (steps: StepItem<T>[], value: T) => number;
  accessibilityLabelPrefix?: string;
  compactLabels?: boolean;
}

export function StepSlider<T>({
  steps,
  value,
  onChange,
  disabled = false,
  disabledDescription,
  isInactive,
  findActiveIndex,
  accessibilityLabelPrefix = 'SELEZIONA',
  compactLabels = false,
}: StepSliderProps<T>) {
  const { theme } = useTheme();
  const inputId = React.useId();

  const activeIndex = React.useMemo(() => {
    if (steps.length === 0) return 0;
    if (findActiveIndex) {
      return Math.max(0, Math.min(steps.length - 1, findActiveIndex(steps, value)));
    }
    const idx = steps.findIndex((s) => s.value === value);
    return idx >= 0 ? idx : 0;
  }, [findActiveIndex, steps, value]);

  if (steps.length === 0) return null;

  const currentStep = steps[activeIndex] || steps[0];
  const maxIndex = Math.max(1, steps.length - 1);
  const ratioPct = steps.length === 1 ? 0 : (activeIndex / maxIndex) * 100;
  const primaryContrast = getContrastTextColor(theme.colors.primary);
  const inactive = isInactive ? isInactive(currentStep) : false;

  const fillColor =
    disabled || inactive ? theme.colors.textMuted : theme.colors.primary;
  const thumbColor =
    disabled || inactive ? '#888888' : theme.colors.primary;
  const descriptionColor = disabled
    ? theme.colors.textMuted
    : inactive
      ? theme.colors.error
      : theme.colors.textSecondary;
  const descriptionBorderColor =
    !disabled && inactive ? theme.colors.error : theme.colors.border;

  const selectIndex = (idx: number) => {
    if (disabled) return;
    const clamped = Math.max(0, Math.min(steps.length - 1, idx));
    if (clamped !== activeIndex) {
      onChange(steps[clamped].value);
    }
  };

  return (
    <div className={`${styles.container} ${disabled ? styles.disabled : ''}`}>
      <div className={styles.touchArea}>
        <input
          id={inputId}
          type="range"
          className={styles.nativeRange}
          min={0}
          max={steps.length - 1}
          step={1}
          value={activeIndex}
          disabled={disabled}
          aria-label={accessibilityLabelPrefix}
          aria-valuetext={currentStep.label}
          onChange={(e) => selectIndex(Number(e.target.value))}
        />

        <div className={styles.trackBackground} aria-hidden="true">
          <div
            className={styles.trackActiveFill}
            style={{
              width: `${ratioPct}%`,
              backgroundColor: fillColor,
            }}
          />

          {steps.map((s, idx) => {
            const dotPct = steps.length === 1 ? 0 : (idx / maxIndex) * 100;
            const isFilled = idx <= activeIndex;
            return (
              <span
                key={`dot-${s.label}-${idx}`}
                className={styles.tickDot}
                style={{
                  left: `${dotPct}%`,
                  backgroundColor: isFilled ? fillColor : theme.colors.border,
                }}
              />
            );
          })}
        </div>

        <span
          className={styles.thumb}
          aria-hidden="true"
          style={{
            left: `${ratioPct}%`,
            backgroundColor: thumbColor,
          }}
        >
          <span
            className={styles.thumbCenterDot}
            style={{ backgroundColor: primaryContrast }}
          />
        </span>
      </div>

      <div className={`${styles.labelsRow} ${compactLabels ? styles.labelsRowCompact : ''}`}>
        {steps.map((s, idx) => {
          const isActive = idx === activeIndex;
          const stepInactive = isInactive ? isInactive(s) : false;
          const activeColor = disabled
            ? theme.colors.textMuted
            : stepInactive
              ? theme.colors.error
              : theme.colors.primary;

          return (
            <button
              key={`btn-${s.label}-${idx}`}
              type="button"
              disabled={disabled}
              className={`${styles.stepBtn} ${compactLabels ? styles.stepBtnCompact : ''} ${isActive ? styles.stepBtnActive : ''}`}
              style={isActive ? { color: activeColor } : undefined}
              onClick={() => selectIndex(idx)}
              aria-label={`${accessibilityLabelPrefix} ${s.label}`}
              aria-pressed={isActive}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      <div
        className={styles.descriptionBox}
        style={{ borderColor: descriptionBorderColor }}
      >
        <p className={styles.descriptionText} style={{ color: descriptionColor }}>
          {disabled && disabledDescription ? disabledDescription : currentStep.description || ''}
        </p>
      </div>
    </div>
  );
}
