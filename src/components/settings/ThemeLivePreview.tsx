import React from 'react';
import { AlertTriangle, CheckCircle2, Search, XCircle } from 'lucide-react';
import {
  getContrastBadge,
  getContrastRatio,
  getContrastTextColor,
  type AppTheme,
  type ContrastLevel,
} from '@/theme';
import settingsStyles from './settings.module.css';
import styles from './appearance.module.css';

export interface ThemeLivePreviewProps {
  theme: AppTheme;
  activeLabel?: string;
}

function getLevelColor(level: ContrastLevel, theme: AppTheme): string {
  if (level === 'AAA' || level === 'AA') return theme.colors.success;
  if (level === 'AA*') return theme.colors.warning;
  return theme.colors.error;
}

function renderLevelIcon(level: ContrastLevel, color: string) {
  if (level === 'AAA' || level === 'AA') {
    return <CheckCircle2 size={12} style={{ color, flexShrink: 0 }} aria-hidden="true" />;
  }
  if (level === 'AA*') {
    return <AlertTriangle size={12} style={{ color, flexShrink: 0 }} aria-hidden="true" />;
  }
  return <XCircle size={12} style={{ color, flexShrink: 0 }} aria-hidden="true" />;
}

export const ThemeLivePreview: React.FC<ThemeLivePreviewProps> = React.memo(
  ({ theme, activeLabel }) => {
  const { colors } = theme;
  const primaryContrast = getContrastTextColor(colors.primary);

  const textBgBadge = getContrastBadge(getContrastRatio(colors.text, colors.background));
  const textCardBadge = getContrastBadge(getContrastRatio(colors.text, colors.card));
  const ctaBadge = getContrastBadge(getContrastRatio(primaryContrast, colors.primary));

  return (
    <div className={settingsStyles.card} data-testid="theme-live-preview">
      <div className={styles.previewTitleRow}>
        <h2 className={settingsStyles.cardTitle}>ANTEPRIMA LIVE &amp; CONTRASTO WCAG</h2>
        {activeLabel && (
          <span
            className={styles.previewActivePill}
            style={{
              backgroundColor: colors.primary,
              color: primaryContrast,
            }}
            data-testid="theme-live-preview-label"
          >
            {activeLabel}
          </span>
        )}
      </div>

      <div
        className={styles.previewShell}
        style={{
          backgroundColor: colors.background,
          borderColor: colors.border,
          color: colors.text,
        }}
        aria-label="ANTEPRIMA INTERFACCIA CON I COLORI ATTIVI"
      >
        {/* Mini Left Navigation Rail */}
        <div
          className={styles.previewRail}
          style={{
            backgroundColor: colors.background,
            borderColor: colors.border,
          }}
        >
          <div
            className={styles.previewRailAvatar}
            style={{
              backgroundColor: colors.card,
              borderColor: colors.primary,
              color: colors.text,
            }}
          >
            K
            <span
              className={styles.previewRailDot}
              style={{ backgroundColor: colors.success }}
            />
          </div>
          <div
            className={styles.previewRailIcon}
            style={{
              backgroundColor: colors.focusCard,
              border: `1px solid ${colors.borderActive}`,
              boxShadow: `0 0 8px ${colors.focusGlow}`,
            }}
          />
          <div
            className={styles.previewRailIcon}
            style={{ backgroundColor: colors.surface }}
          />
          <div
            className={styles.previewRailIcon}
            style={{ backgroundColor: colors.surfaceSubtle }}
          />
        </div>

        {/* Mini Content Area */}
        <div className={styles.previewMain} style={{ backgroundColor: colors.background }}>
          <div
            className={styles.previewSearchBar}
            style={{
              backgroundColor: colors.card,
              borderColor: colors.border,
              color: colors.textMuted,
            }}
          >
            <span>CERCA ANIME...</span>
            <Search size={11} style={{ color: colors.textMuted }} aria-hidden="true" />
          </div>

          <div className={styles.previewContentRow}>
            <div
              className={styles.previewPoster}
              style={{
                background: `linear-gradient(155deg, ${colors.surfaceSubtle}, ${colors.card})`,
                borderColor: colors.borderActive,
                boxShadow: `0 0 12px ${colors.focusGlow}`,
              }}
            >
              <span
                className={styles.previewPosterBadge}
                style={{
                  backgroundColor: colors.primary,
                  color: primaryContrast,
                }}
              >
                SUB ITA
              </span>
              <span className={styles.previewPosterTitle} style={{ color: colors.text }}>
                EP 12
              </span>
            </div>

            <div className={styles.previewDetails}>
              <div>
                <div className={styles.previewHeading} style={{ color: colors.text }}>
                  SCHEDA ANIME
                </div>
                <div className={styles.previewSub} style={{ color: colors.textSecondary }}>
                  24 EP • 1080P • FHD
                </div>
              </div>

              <div className={styles.previewBtnRow}>
                <span
                  className={styles.previewCta}
                  style={{
                    backgroundColor: colors.primary,
                    color: primaryContrast,
                  }}
                >
                  RIPRODUCI
                </span>
                <span
                  className={styles.previewGhostBtn}
                  style={{
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    color: colors.text,
                  }}
                >
                  LISTA
                </span>
              </div>

              <div className={styles.previewStatusRow}>
                <span
                  className={styles.previewStatusChip}
                  style={{
                    color: colors.success,
                    borderColor: colors.success,
                    backgroundColor: colors.card,
                  }}
                >
                  <CheckCircle2 size={9} aria-hidden="true" />
                  OK
                </span>
                <span
                  className={styles.previewStatusChip}
                  style={{
                    color: colors.warning,
                    borderColor: colors.warning,
                    backgroundColor: colors.card,
                  }}
                >
                  <AlertTriangle size={9} aria-hidden="true" />
                  WAIT
                </span>
                <span
                  className={styles.previewStatusChip}
                  style={{
                    color: colors.error,
                    borderColor: colors.error,
                    backgroundColor: colors.card,
                  }}
                >
                  <XCircle size={9} aria-hidden="true" />
                  ERR
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* WCAG Contrast Health Readout */}
      <div className={styles.contrastGrid}>
        {[
          { label: 'TESTO / SFONDO', badge: textBgBadge },
          { label: 'TESTO / CARD', badge: textCardBadge },
          { label: 'TESTO / CTA', badge: ctaBadge },
        ].map((item) => {
          const color = getLevelColor(item.badge.level, theme);
          return (
            <div key={item.label} className={styles.contrastItem}>
              <span className={styles.contrastItemLabel}>{item.label}</span>
              <span className={styles.contrastItemValue} style={{ color }}>
                {renderLevelIcon(item.badge.level, color)}
                <span>
                  {item.badge.ratioText} {item.badge.level}
                </span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
});

ThemeLivePreview.displayName = 'ThemeLivePreview';
