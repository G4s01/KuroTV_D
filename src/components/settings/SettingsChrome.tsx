import React from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './settings.module.css';

export interface SettingsHeaderProps {
  title: string;
  subtitle?: string;
  onBack: () => void;
}

export const SettingsHeader: React.FC<SettingsHeaderProps> = ({
  title,
  subtitle,
  onBack,
}) => {
  return (
    <div className={styles.spokeHeader}>
      <button
        type="button"
        className={styles.backBtn}
        onClick={onBack}
        aria-label="TORNA ALLE IMPOSTAZIONI"
        data-testid="settings-back-btn"
      >
        <ArrowLeft size={16} aria-hidden="true" />
      </button>
      <div className={styles.spokeTitleGroup}>
        <h1 className={styles.spokeTitle}>{title}</h1>
        {subtitle && <p className={styles.spokeSubtitle}>{subtitle}</p>}
      </div>
    </div>
  );
};

export interface SettingsCategoryRowProps {
  icon: React.ReactNode;
  iconColor?: string;
  label: string;
  subtitle: string;
  badgeText?: string;
  onPress: () => void;
  testId?: string;
}

export const SettingsCategoryRow: React.FC<SettingsCategoryRowProps> = ({
  icon,
  iconColor,
  label,
  subtitle,
  badgeText,
  onPress,
  testId,
}) => {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  return (
    <button
      type="button"
      className={styles.categoryRow}
      onClick={onPress}
      data-testid={testId}
      aria-label={`${label}: ${subtitle}`}
    >
      <div className={styles.categoryLeft}>
        <div
          className={styles.categoryIconBox}
          style={iconColor ? { color: iconColor } : { color: theme.colors.primary }}
          aria-hidden="true"
        >
          {icon}
        </div>
        <div className={styles.categoryTextGroup}>
          <div className={styles.categoryTitleRow}>
            <span className={styles.categoryTitle}>{label}</span>
            {badgeText && (
              <span
                className={styles.categoryBadge}
                style={{
                  backgroundColor: theme.colors.primary,
                  color: primaryContrast,
                }}
              >
                {badgeText}
              </span>
            )}
          </div>
          <span className={styles.categorySubtitle}>{subtitle}</span>
        </div>
      </div>
      <ChevronRight size={16} style={{ color: theme.colors.textMuted }} aria-hidden="true" />
    </button>
  );
};

export interface SettingsToggleRowProps {
  title: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  testId?: string;
  className?: string;
}

export const SettingsToggleRow: React.FC<SettingsToggleRowProps> = ({
  title,
  description,
  checked,
  onChange,
  testId,
  className,
}) => {
  const { theme } = useTheme();

  return (
    <div className={className ? `${styles.toggleRow} ${className}` : styles.toggleRow}>
      <div className={styles.toggleTextGroup}>
        <span className={styles.toggleTitle}>{title}</span>
        <span className={styles.toggleDesc}>{description}</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        data-testid={testId}
        className={styles.switchBtn}
        style={
          checked
            ? {
                backgroundColor: theme.colors.primary,
                borderColor: theme.colors.primary,
              }
            : undefined
        }
        onClick={() => onChange(!checked)}
      >
        <span
          className={`${styles.switchThumb} ${checked ? styles.switchThumbOn : ''}`}
          style={checked ? { backgroundColor: getContrastTextColor(theme.colors.primary) } : undefined}
        />
      </button>
    </div>
  );
};
