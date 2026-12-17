import React from 'react';
import { AlertTriangle, CheckCircle2, Info, Trash2 } from 'lucide-react';
import { getContrastTextColor, useTheme } from '@/theme';
import styles from './ConfirmModal.module.css';

export type ConfirmModalVariant = 'danger' | 'primary' | 'warning' | 'info';

export interface ConfirmModalProps {
  visible: boolean;
  title: string;
  message: string;
  variant?: ConfirmModalVariant;
  icon?: React.ReactNode;
  iconColor?: string;
  confirmText?: string;
  confirmColor?: string;
  cancelText?: string;
  singleAction?: boolean;
  onConfirm: () => void;
  onCancel?: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = React.memo(function ConfirmModal({
  visible,
  title,
  message,
  variant = 'danger',
  icon,
  iconColor,
  confirmText = 'CONFERMA',
  confirmColor,
  cancelText = 'ANNULLA',
  singleAction = false,
  onConfirm,
  onCancel,
}) {
  const { theme } = useTheme();
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const titleId = React.useId();
  const messageId = React.useId();

  const variantColor = React.useMemo(() => {
    switch (variant) {
      case 'primary':
        return theme.colors.primary;
      case 'warning':
        return theme.colors.warning;
      case 'info':
        return theme.colors.success;
      case 'danger':
      default:
        return theme.colors.error;
    }
  }, [theme.colors.error, theme.colors.primary, theme.colors.success, theme.colors.warning, variant]);

  const effectiveIconColor = iconColor || variantColor;
  const effectiveConfirmColor = confirmColor || variantColor;
  const confirmTextColor = getContrastTextColor(effectiveConfirmColor);

  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (visible) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [visible]);

  // Fallback light-dismiss when closedby="any" is unsupported (e.g. WebKitGTK)
  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !visible) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        onCancel?.();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, [visible, onCancel]);

  const handleCancelEvent = (e: React.SyntheticEvent<HTMLDialogElement>) => {
    e.preventDefault();
    onCancel?.();
  };

  const renderDefaultIcon = () => {
    if (icon) return icon;
    switch (variant) {
      case 'warning':
        return <AlertTriangle size={24} color={effectiveIconColor} aria-hidden="true" />;
      case 'info':
        return <Info size={24} color={effectiveIconColor} aria-hidden="true" />;
      case 'primary':
        return <CheckCircle2 size={24} color={effectiveIconColor} aria-hidden="true" />;
      case 'danger':
      default:
        return <Trash2 size={24} color={effectiveIconColor} aria-hidden="true" />;
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-describedby={messageId}
      onCancel={handleCancelEvent}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div
        className={styles.iconBadge}
        style={{
          backgroundColor: `${effectiveIconColor}20`,
          borderColor: effectiveIconColor,
        }}
      >
        {renderDefaultIcon()}
      </div>

      <h1 id={titleId} className={styles.title}>
        {title}
      </h1>

      <p id={messageId} className={styles.message}>
        {message}
      </p>

      <div className={styles.actions}>
        {!singleAction && (
          <button
            type="button"
            className={`${styles.btn} ${styles.cancelBtn}`}
            onClick={() => onCancel?.()}
            autoFocus={!singleAction}
          >
            {cancelText}
          </button>
        )}

        <button
          type="button"
          className={`${styles.btn} ${styles.confirmBtn}`}
          style={{
            backgroundColor: effectiveConfirmColor,
            color: confirmTextColor,
          }}
          onClick={onConfirm}
          autoFocus={singleAction}
        >
          {confirmText}
        </button>
      </div>
    </dialog>
  );
});
