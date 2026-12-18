import React from 'react';
import { StepSlider, type StepItem } from '@/components/StepSlider';
import type {
  HistoryRetentionDays,
  PlayerTapDelayMs,
} from '@/services/storage/app-storage';
import type { AniSkipMode, AniSkipSettings } from '@/types';

export const ANISKIP_STEPS: StepItem<AniSkipMode>[] = [
  {
    label: 'OFF',
    value: 'disabled',
    description: 'SALTO DI SIGLE E RECAP COMPLETAMENTE DISATTIVATO',
  },
  {
    label: 'MANUALE',
    value: 'manual',
    description:
      "MOSTRA I PULSANTI ANISKIP ('SALTA' / 'PROSSIMO') PER 10 SECONDI ALL'INIZIO DELL'INTERVALLO",
  },
  {
    label: 'AUTO',
    value: 'auto',
    description:
      "SALTA AUTOMATICAMENTE INTRO, OUTRO E RECAP ALL'INIZIO DELL'INTERVALLO",
  },
];

export const ANISKIP_DURATION_STEPS: StepItem<number>[] = [
  { label: '5S', value: 5, description: "MOSTRA I PULSANTI ANISKIP ('SALTA' / 'PROSSIMO') PER 5 SECONDI" },
  {
    label: '10S',
    value: 10,
    description: "MOSTRA I PULSANTI ANISKIP ('SALTA' / 'PROSSIMO') PER 10 SECONDI (PREDEFINITO)",
  },
  { label: '15S', value: 15, description: "MOSTRA I PULSANTI ANISKIP ('SALTA' / 'PROSSIMO') PER 15 SECONDI" },
  { label: '20S', value: 20, description: "MOSTRA I PULSANTI ANISKIP ('SALTA' / 'PROSSIMO') PER 20 SECONDI" },
  { label: '30S', value: 30, description: "MOSTRA I PULSANTI ANISKIP ('SALTA' / 'PROSSIMO') PER 30 SECONDI" },
  { label: '45S', value: 45, description: "MOSTRA I PULSANTI ANISKIP ('SALTA' / 'PROSSIMO') PER 45 SECONDI" },
  { label: '60S', value: 60, description: "MOSTRA I PULSANTI ANISKIP ('SALTA' / 'PROSSIMO') PER 60 SECONDI" },
  {
    label: '∞',
    value: 0,
    description: "MOSTRA I PULSANTI ANISKIP ('SALTA' / 'PROSSIMO') PER TUTTA LA DURATA DELL'INTERVALLO (INFINITO)",
  },
];

export const PLAYER_TAP_DELAY_STEPS: StepItem<PlayerTapDelayMs>[] = [
  {
    label: 'OFF',
    value: 0,
    description: 'APERTURA CONTROLLI IMMEDIATA (0 MS) AL PRIMO CLICK/TOCCO SUL PLAYER',
  },
  {
    label: '100',
    value: 100,
    description: "ATTESA DI 100 MS SULLE FASCE LATERALI: RIDUCE IL FLASH DELL'OVERLAY DURANTE LO SKIP",
  },
  {
    label: '150',
    value: 150,
    description: 'ATTESA DI 150 MS SULLE FASCE LATERALI: EQUILIBRIO TRA REATTIVITÀ E SKIP PULITO',
  },
  {
    label: '200',
    value: 200,
    description: 'ATTESA DI 200 MS SULLE FASCE LATERALI (PREDEFINITO): DOPPIO CLICK/TAP PULITO',
  },
  {
    label: '250',
    value: 250,
    description: "ATTESA DI 250 MS SULLE FASCE LATERALI: MASSIMO MARGINE PRIMA DI MOSTRARE L'OVERLAY",
  },
];

export const RETENTION_STEPS: StepItem<HistoryRetentionDays>[] = [
  {
    label: 'OFF',
    value: -1,
    description:
      'CRONOLOGIA DISATTIVATA (NASCOSTA DALLA RAIL; RIPRENDI A GUARDARE RESTA SEMPRE ATTIVO)',
  },
  { label: '30GG', value: 30, description: 'I CONTENUTI PIÙ VECCHI DI 30 GIORNI VENGONO ELIMINATI' },
  { label: '60GG', value: 60, description: 'I CONTENUTI PIÙ VECCHI DI 60 GIORNI VENGONO ELIMINATI' },
  { label: '90GG', value: 90, description: 'I CONTENUTI PIÙ VECCHI DI 90 GIORNI VENGONO ELIMINATI' },
  { label: '180GG', value: 180, description: 'I CONTENUTI PIÙ VECCHI DI 180 GIORNI VENGONO ELIMINATI' },
  { label: 'ON', value: 0, description: 'CONSERVAZIONE PERMANENTE ILLIMITATA IN ARCHIVIO LOCALE' },
];

export const SEARCH_RETENTION_STEPS: StepItem<HistoryRetentionDays>[] = [
  {
    label: 'OFF',
    value: -1,
    description: 'CRONOLOGIA DI RICERCA DISATTIVATA (NON MEMORIZZA LE RICERCHE FUTURE)',
  },
  { label: '30GG', value: 30, description: 'LE RICERCHE PIÙ VECCHIE DI 30 GIORNI VENGONO ELIMINATE' },
  { label: '60GG', value: 60, description: 'LE RICERCHE PIÙ VECCHIE DI 60 GIORNI VENGONO ELIMINATE' },
  { label: '90GG', value: 90, description: 'LE RICERCHE PIÙ VECCHIE DI 90 GIORNI VENGONO ELIMINATE' },
  { label: 'ON', value: 0, description: 'CRONOLOGIA DI RICERCA ATTIVA A TEMPO INDETERMINATO' },
];

export function formatAniSkipAutoDescription(settings?: Partial<AniSkipSettings>): string {
  const items: string[] = [];
  if (settings?.enableOpening ?? true) items.push('INTRO');
  if (settings?.enableRecap ?? true) items.push('RECAP');
  if (settings?.enableEnding ?? true) items.push('OUTRO');

  if (items.length === 0) {
    return 'NESSUN INTERVALLO SELEZIONATO. ATTIVA ALMENO UN ELEMENTO DA SALTARE';
  }
  if (items.length === 1) {
    return `SALTA AUTOMATICAMENTE ${items[0]} ALL'INIZIO DELL'INTERVALLO`;
  }
  if (items.length === 2) {
    return `SALTA AUTOMATICAMENTE ${items[0]} E ${items[1]} ALL'INIZIO DELL'INTERVALLO`;
  }
  return `SALTA AUTOMATICAMENTE ${items[0]}, ${items[1]} E ${items[2]} ALL'INIZIO DELL'INTERVALLO`;
}

export function formatAniSkipManualDescription(settings?: Partial<AniSkipSettings>): string {
  const dur = settings?.buttonDuration;
  if (dur === 0) {
    return "MOSTRA I PULSANTI ANISKIP ('SALTA' / 'PROSSIMO') PER TUTTA LA DURATA DELL'INTERVALLO (INFINITO)";
  }
  const seconds = typeof dur === 'number' && dur > 0 ? dur : 10;
  return `MOSTRA I PULSANTI ANISKIP ('SALTA' / 'PROSSIMO') PER ${seconds} SECONDI ALL'INIZIO DELL'INTERVALLO`;
}

export const AniSkipSlider: React.FC<{
  value: AniSkipMode;
  onChange: (value: AniSkipMode) => void;
  settings?: Partial<AniSkipSettings>;
}> = ({ value, onChange, settings }) => {
  const steps = React.useMemo(
    () =>
      ANISKIP_STEPS.map((step) => {
        if (step.value === 'auto') {
          return { ...step, description: formatAniSkipAutoDescription(settings) };
        }
        if (step.value === 'manual') {
          return { ...step, description: formatAniSkipManualDescription(settings) };
        }
        return step;
      }),
    [settings]
  );

  return (
    <StepSlider<AniSkipMode>
      steps={steps}
      value={value}
      onChange={onChange}
      isInactive={(step) => step.value === 'disabled'}
      accessibilityLabelPrefix="MODALITÀ ANISKIP"
    />
  );
};

export const AniSkipDurationSlider: React.FC<{
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled = false }) => {
  const findActiveIndex = React.useCallback((steps: StepItem<number>[], val: number) => {
    if (val === 0) {
      const idx = steps.findIndex((s) => s.value === 0);
      return idx >= 0 ? idx : steps.length - 1;
    }
    const exactIdx = steps.findIndex((s) => s.value === val);
    if (exactIdx >= 0) return exactIdx;

    let nearestIdx = 1;
    let minDiff = Infinity;
    steps.forEach((step, i) => {
      if (step.value > 0) {
        const diff = Math.abs(step.value - val);
        if (diff < minDiff) {
          minDiff = diff;
          nearestIdx = i;
        }
      }
    });
    return nearestIdx;
  }, []);

  return (
    <StepSlider<number>
      steps={ANISKIP_DURATION_STEPS}
      value={value}
      onChange={onChange}
      disabled={disabled}
      disabledDescription="ATTIVO SOLO QUANDO LA MODALITÀ ANISKIP È IMPOSTATA SU 'MANUALE'"
      findActiveIndex={findActiveIndex}
      accessibilityLabelPrefix="DURATA PULSANTI ANISKIP"
      compactLabels={true}
    />
  );
};

export const PlayerTapDelaySlider: React.FC<{
  value: PlayerTapDelayMs;
  onChange: (value: PlayerTapDelayMs) => void;
}> = ({ value, onChange }) => {
  return (
    <StepSlider<PlayerTapDelayMs>
      steps={PLAYER_TAP_DELAY_STEPS}
      value={value}
      onChange={onChange}
      accessibilityLabelPrefix="RITARDO OVERLAY TAP LATERALI"
      compactLabels={true}
    />
  );
};

export const HistorySlider: React.FC<{
  value: HistoryRetentionDays;
  onChange: (value: HistoryRetentionDays) => void;
  steps?: StepItem<HistoryRetentionDays>[];
  accessibilityLabelPrefix?: string;
}> = ({ value, onChange, steps = RETENTION_STEPS, accessibilityLabelPrefix = 'RITENZIONE CRONOLOGIA' }) => {
  return (
    <StepSlider<HistoryRetentionDays>
      steps={steps}
      value={value}
      onChange={onChange}
      isInactive={(step) => step.value === -1}
      accessibilityLabelPrefix={accessibilityLabelPrefix}
      compactLabels={true}
    />
  );
};
