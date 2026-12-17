import React from 'react';
import { Check } from 'lucide-react';
import { getContrastTextColor } from '@/theme';
import styles from './sync.module.css';

export const PROFILE_AVATAR_COLORS = [
  '#E50914',
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#EC4899',
  '#14B8A6',
  '#64748B',
] as const;

export interface ProfileColorPickerProps {
  selectedColor: string;
  onSelectColor: (color: string) => void;
  disabled?: boolean;
}

export const ProfileColorPicker: React.FC<ProfileColorPickerProps> = React.memo(
  ({ selectedColor, onSelectColor, disabled = false }) => {
    return (
      <div className={styles.colorGrid}>
        {PROFILE_AVATAR_COLORS.map((color) => {
          const isSelected = selectedColor.toUpperCase() === color.toUpperCase();
          const iconColor = getContrastTextColor(color);
          return (
            <button
              key={color}
              type="button"
              className={styles.colorSwatch}
              style={{
                backgroundColor: color,
                borderColor: isSelected ? '#FFFFFF' : 'rgba(255, 255, 255, 0.2)',
                opacity: disabled ? 0.5 : 1,
              }}
              onClick={() => onSelectColor(color)}
              disabled={disabled}
              aria-label={`COLORE AVATAR ${color}`}
              aria-pressed={isSelected}
            >
              {isSelected && <Check size={16} color={iconColor} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    );
  }
);

ProfileColorPicker.displayName = 'ProfileColorPicker';
