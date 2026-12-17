import React from 'react';
import {
  Check,
  ExternalLink,
  Gauge,
  Server,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './ServerBottomSheet.module.css';

export interface ServerOption {
  id: string;
  name: string;
}

export interface ServerBottomSheetProps {
  isVisible: boolean;
  onClose: () => void;
  servers?: ServerOption[];
  currentServerId?: string;
  onSelectServer?: (serverId: string) => void;
  currentSpeed?: number;
  onSelectSpeed?: (speed: number) => void;
  onOpenExternalPlayer?: (choice: 'mpv' | 'vlc') => void;
  showServerSelection?: boolean;
}

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 2.0];

export const ServerBottomSheet: React.FC<ServerBottomSheetProps> = ({
  isVisible,
  onClose,
  servers = [],
  currentServerId = '9',
  onSelectServer,
  currentSpeed = 1.0,
  onSelectSpeed,
  onOpenExternalPlayer,
  showServerSelection = true,
}) => {
  const { theme } = useTheme();
  const dialogRef = React.useRef<HTMLDialogElement>(null);

  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isVisible) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', 'true');
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [isVisible]);

  if (!isVisible) return null;

  const primaryContrast = getContrastTextColor(theme.colors.primary);

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby="player-options-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <SlidersHorizontal size={18} color={theme.colors.primary} aria-hidden="true" />
          <h2 id="player-options-title" className={styles.title}>
            OPZIONI DI RIPRODUZIONE
          </h2>
        </div>

        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          aria-label="CHIUDI OPZIONI RIPRODUZIONE"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className={styles.body}>
        {onSelectSpeed && (
          <div className={styles.section}>
            <div className={styles.sectionHeader}>
              <Gauge size={15} aria-hidden="true" />
              <span>VELOCITÀ DI RIPRODUZIONE</span>
            </div>
            <div className={styles.speedRow}>
              {SPEED_OPTIONS.map((speed) => {
                const active = Math.abs(currentSpeed - speed) < 0.01;
                return (
                  <button
                    key={speed}
                    type="button"
                    className={styles.speedBtn}
                    aria-pressed={active}
                    style={
                      active
                        ? {
                            background: theme.colors.primary,
                            borderColor: theme.colors.primary,
                            color: primaryContrast,
                          }
                        : undefined
                    }
                    onClick={() => onSelectSpeed(speed)}
                  >
                    {speed}X
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {showServerSelection && servers.length > 0 && onSelectServer && (
          <div className={styles.section}>
            <div className={styles.sectionHeader}>
              <Server size={15} aria-hidden="true" />
              <span>SERVER VIDEO ({servers.length})</span>
            </div>
            <div className={styles.optionList}>
              {servers.map((srv) => {
                const active = srv.id === currentServerId;
                return (
                  <button
                    key={srv.id}
                    type="button"
                    className={styles.serverBtn}
                    aria-pressed={active}
                    style={
                      active
                        ? {
                            borderColor: theme.colors.primary,
                            background: `${theme.colors.primary}20`,
                          }
                        : undefined
                    }
                    onClick={() => {
                      onSelectServer(srv.id);
                      onClose();
                    }}
                  >
                    <span>{srv.name}</span>
                    {active && <Check size={16} color={theme.colors.primary} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {onOpenExternalPlayer && (
          <div className={styles.section}>
            <div className={styles.sectionHeader}>
              <ExternalLink size={15} aria-hidden="true" />
              <span>PLAYER ESTERNO (FALLBACK HEVC / NATIVO)</span>
            </div>
            <div className={styles.externalRow}>
              <button
                type="button"
                className={styles.externalBtn}
                onClick={() => {
                  onOpenExternalPlayer('mpv');
                  onClose();
                }}
              >
                <ExternalLink size={14} aria-hidden="true" />
                <span>APRI IN MPV</span>
              </button>
              <button
                type="button"
                className={styles.externalBtn}
                onClick={() => {
                  onOpenExternalPlayer('vlc');
                  onClose();
                }}
              >
                <ExternalLink size={14} aria-hidden="true" />
                <span>APRI IN VLC</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
};
