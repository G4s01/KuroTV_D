import React from 'react';
import { MonitorPlay } from 'lucide-react';
import {
  detectExternalPlayers,
  type DetectedExternalPlayers,
} from '@/services/player/stream-proxy';
import {
  AppStorage,
  type EndingThreshold,
  type ExternalPlayerChoice,
  type PlayerTapDelayMs,
  type PreferredQuality,
} from '@/services/storage/app-storage';
import { getContrastTextColor, useTheme } from '@/theme';
import type { AniSkipMode, AniSkipSettings } from '@/types';
import {
  AniSkipDurationSlider,
  AniSkipSlider,
  PlayerTapDelaySlider,
} from './PlayerPreferenceSliders';
import { SettingsHeader, SettingsToggleRow } from './SettingsChrome';
import styles from './settings.module.css';

const ENDING_THRESHOLDS: readonly { label: string; value: EndingThreshold }[] = [
  { label: '90S', value: 90 },
  { label: '60S', value: 60 },
  { label: '30S', value: 30 },
  { label: 'OFF', value: 0 },
];

const QUALITY_OPTIONS: readonly { label: string; value: PreferredQuality }[] = [
  { label: 'AUTO', value: 'auto' },
  { label: '1080P', value: '1080p' },
  { label: '720P', value: '720p' },
  { label: '480P', value: '480p' },
  { label: '360P', value: '360p' },
];

const EXTERNAL_PLAYER_OPTIONS: readonly { label: string; value: ExternalPlayerChoice }[] = [
  { label: 'AUTO', value: 'auto' },
  { label: 'MPV', value: 'mpv' },
  { label: 'VLC', value: 'vlc' },
];

export interface PlaybackSettingsViewProps {
  onBack: () => void;
}

export const PlaybackSettingsView: React.FC<PlaybackSettingsViewProps> = ({ onBack }) => {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  const [aniSkip, setAniSkip] = React.useState<AniSkipSettings>(() =>
    AppStorage.getAniSkipSettings()
  );
  const [tapDelayMs, setTapDelayMs] = React.useState<PlayerTapDelayMs>(() =>
    AppStorage.getPlayerTapDelayMs()
  );
  const [autoplayNext, setAutoplayNext] = React.useState<boolean>(() =>
    AppStorage.getSettings().autoplayNext
  );
  const [endingThreshold, setEndingThreshold] = React.useState<EndingThreshold>(() =>
    AppStorage.getEndingThreshold()
  );
  const [preferredQuality, setPreferredQuality] = React.useState<PreferredQuality>(() =>
    AppStorage.getPreferredQuality()
  );
  const [externalPlayer, setExternalPlayer] = React.useState<ExternalPlayerChoice>(() =>
    AppStorage.getExternalPlayer()
  );
  const [detectedPlayers, setDetectedPlayers] = React.useState<DetectedExternalPlayers>({
    mpvPath: null,
    vlcPath: null,
  });

  React.useEffect(() => {
    detectExternalPlayers()
      .then(setDetectedPlayers)
      .catch(() => {});

    return AppStorage.addSettingsListener((next) => {
      if (next.aniSkipSettings) setAniSkip(next.aniSkipSettings);
      if (next.playerTapDelayMs !== undefined) setTapDelayMs(next.playerTapDelayMs);
      setAutoplayNext(next.autoplayNext);
      setEndingThreshold(next.endingThresholdSeconds);
      setPreferredQuality(next.preferredQuality);
      setExternalPlayer(next.externalPlayer ?? 'auto');
    });
  }, []);

  const updateAniSkip = (partial: Partial<AniSkipSettings>) => {
    const updated = AppStorage.saveAniSkipSettings(partial);
    setAniSkip(updated);
  };

  return (
    <section aria-label="RIPRODUZIONE" className={styles.pageContainer}>
      <SettingsHeader
        title="RIPRODUZIONE & PLAYER"
        subtitle="ANISKIP, CONTROLLI DESKTOP, QUALITÀ E PLAYER ESTERNO"
        onBack={onBack}
      />

      <div className={styles.splitColumns}>
        <div className={styles.columnStack}>
          <div className={styles.card}>
            <h2 className={styles.cardTitle}>ANISKIP (INTRO, RECAP &amp; OUTRO)</h2>
            <AniSkipSlider
              value={aniSkip.mode}
              settings={aniSkip}
              onChange={(mode: AniSkipMode) => updateAniSkip({ mode })}
            />

            <h3 className={styles.cardTitle}>DURATA PULSANTE ANISKIP (MODALITÀ MANUALE)</h3>
            <AniSkipDurationSlider
              value={aniSkip.buttonDuration ?? 10}
              disabled={aniSkip.mode !== 'manual'}
              onChange={(buttonDuration) => updateAniSkip({ buttonDuration })}
            />

            <SettingsToggleRow
              title="SALTA SIGLA INIZIALE (INTRO)"
              description="ABILITA IL RICONOSCIMENTO DEL SEGMENTO OPENING"
              checked={aniSkip.enableOpening}
              testId="aniskip-toggle-opening"
              onChange={(enableOpening) => updateAniSkip({ enableOpening })}
            />
            <SettingsToggleRow
              title="SALTA RECAP"
              description="ABILITA IL RICONOSCIMENTO DEL RIASSUNTO EPISODI"
              checked={aniSkip.enableRecap}
              testId="aniskip-toggle-recap"
              onChange={(enableRecap) => updateAniSkip({ enableRecap })}
            />
            <SettingsToggleRow
              title="SALTA SIGLA FINALE (OUTRO)"
              description="ABILITA IL SALTO FINALE E LA TRANSIZIONE AL PROSSIMO EPISODIO"
              checked={aniSkip.enableEnding}
              testId="aniskip-toggle-ending"
              onChange={(enableEnding) => updateAniSkip({ enableEnding })}
            />
          </div>

          <div className={styles.card}>
            <h2 className={styles.cardTitle}>RITARDO OVERLAY CONTROLLI LATERALI</h2>
            <PlayerTapDelaySlider
              value={tapDelayMs}
              onChange={(nextDelay) => {
                const saved = AppStorage.setPlayerTapDelayMs(nextDelay);
                setTapDelayMs(saved);
              }}
            />
          </div>
        </div>

        <div className={styles.columnStack}>
          <div className={styles.card}>
            <h2 className={styles.cardTitle}>CONTINUITÀ &amp; QUALITÀ STREAMING</h2>
            <SettingsToggleRow
              title="RIPRODUZIONE AUTOMATICA EPISODIO SUCCESSIVO"
              description="AVVIA AUTOMATICAMENTE LA PUNTATA SUCCESSIVA AL TERMINE DELL'EPISODIO"
              checked={autoplayNext}
              testId="playback-autoplay-toggle"
              onChange={(next) => {
                setAutoplayNext(next);
                AppStorage.saveSettings({ autoplayNext: next });
              }}
            />

            <div className={styles.fieldSection}>
              <p className={styles.cardDesc}>SOGLIA COMPLETAMENTO EPISODIO (PRIMA DELLA FINE)</p>
              <div className={styles.chipRow}>
                {ENDING_THRESHOLDS.map((item) => {
                  const active = endingThreshold === item.value;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      className={styles.chip}
                      style={
                        active
                          ? {
                              backgroundColor: theme.colors.primary,
                              borderColor: theme.colors.primary,
                              color: primaryContrast,
                            }
                          : undefined
                      }
                      onClick={() => {
                        setEndingThreshold(item.value);
                        AppStorage.setEndingThreshold(item.value);
                      }}
                      aria-pressed={active}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={styles.fieldSection}>
              <p className={styles.cardDesc}>QUALITÀ VIDEO PREFERITA</p>
              <div className={styles.chipRow}>
                {QUALITY_OPTIONS.map((item) => {
                  const active = preferredQuality === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      className={styles.chip}
                      style={
                        active
                          ? {
                              backgroundColor: theme.colors.primary,
                              borderColor: theme.colors.primary,
                              color: primaryContrast,
                            }
                          : undefined
                      }
                      onClick={() => {
                        setPreferredQuality(item.value);
                        AppStorage.setPreferredQuality(item.value);
                      }}
                      aria-pressed={active}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className={styles.card}>
            <h2 className={styles.cardTitle}>
              <MonitorPlay
                size={15}
                style={{ color: theme.colors.primary, verticalAlign: 'middle', marginRight: 6 }}
                aria-hidden="true"
              />
              PLAYER ESTERNO DESKTOP (MPV / VLC)
            </h2>
            <p className={styles.cardDesc}>
              APRE IL FLUSSO PROXATO CON HEADER REFERER E COOKIE IN CASO DI CODEC NON SUPPORTATI DALLA WEBVIEW.
            </p>
            <div className={styles.chipRow}>
              {EXTERNAL_PLAYER_OPTIONS.map((item) => {
                const active = externalPlayer === item.value;
                const pathHint =
                  item.value === 'mpv'
                    ? detectedPlayers.mpvPath
                      ? 'RILEVATO'
                      : 'ASSENTE'
                    : item.value === 'vlc'
                      ? detectedPlayers.vlcPath
                        ? 'RILEVATO'
                        : 'ASSENTE'
                      : detectedPlayers.mpvPath || detectedPlayers.vlcPath
                        ? 'MPV > VLC'
                        : 'AUTO';
                return (
                  <button
                    key={item.value}
                    type="button"
                    className={styles.chip}
                    data-testid={`external-player-${item.value}`}
                    style={
                      active
                        ? {
                            backgroundColor: theme.colors.primary,
                            borderColor: theme.colors.primary,
                            color: primaryContrast,
                          }
                        : undefined
                    }
                    onClick={() => {
                      setExternalPlayer(item.value);
                      AppStorage.setExternalPlayer(item.value);
                    }}
                    aria-pressed={active}
                  >
                    <span>{item.label}</span>
                    <span className={styles.chipMeta}>{pathHint}</span>
                  </button>
                );
              })}
            </div>
            <div className={styles.metaGrid}>
              <div className={styles.metaItem}>
                <span className={styles.metaLabel}>PERCORSO MPV</span>
                <span className={styles.metaValue} data-testid="detected-mpv-path">
                  {detectedPlayers.mpvPath || 'NON RILEVATO NEL PATH DI SISTEMA'}
                </span>
              </div>
              <div className={styles.metaItem}>
                <span className={styles.metaLabel}>PERCORSO VLC</span>
                <span className={styles.metaValue} data-testid="detected-vlc-path">
                  {detectedPlayers.vlcPath || 'NON RILEVATO NEL PATH DI SISTEMA'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
