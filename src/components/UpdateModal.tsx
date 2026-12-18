import React from 'react';
import { CloudDownload, Sparkles } from 'lucide-react';
import { getContrastTextColor, useTheme } from '@/theme';
import type { DesktopUpdateManifest } from '@/services/updater';
import styles from './UpdateModal.module.css';

export interface UpdateModalProps {
  visible: boolean;
  manifest: DesktopUpdateManifest | null;
  currentVersion: string;
  onDismissLater: () => void;
  onUpdateNow: () => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  visible,
  manifest,
  currentVersion,
  onDismissLater,
  onUpdateNow,
}) => {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  React.useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onDismissLater();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onDismissLater, visible]);

  if (!visible || !manifest) {
    return null;
  }

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label={`AGGIORNAMENTO DISPONIBILE V${manifest.version}`}
      data-testid="update-modal"
    >
      <div className={styles.dialog}>
        <div className={styles.headerRow}>
          <div className={styles.titleGroup}>
            <Sparkles size={18} style={{ color: theme.colors.primary }} aria-hidden="true" />
            <h2 className={styles.title}>NUOVO AGGIORNAMENTO DESKTOP</h2>
          </div>
        </div>

        <div className={styles.versionRow}>
          <span
            className={styles.versionPill}
            style={{ backgroundColor: theme.colors.primary, color: primaryContrast }}
          >
            NUOVA V{manifest.version}
          </span>
          <span className={styles.currentVersion}>ATTUALE: V{currentVersion}</span>
        </div>

        <pre className={styles.notesBox} data-testid="update-modal-notes">
          {(manifest.releaseNotes || 'MIGLIORAMENTI GENERALI E STABILITÀ.').toUpperCase()}
        </pre>

        <div className={styles.actionsRow}>
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={onDismissLater}
            data-testid="update-modal-later-btn"
          >
            PIÙ TARDI
          </button>
          <button
            type="button"
            className={styles.btnPrimary}
            style={{ backgroundColor: theme.colors.primary, color: primaryContrast }}
            onClick={onUpdateNow}
            data-testid="update-modal-update-btn"
          >
            <CloudDownload size={15} aria-hidden="true" />
            <span>AGGIORNA ORA</span>
          </button>
        </div>
      </div>
    </div>
  );
};
