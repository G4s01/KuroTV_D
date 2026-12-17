import React from 'react';
import {
  ArrowLeft,
  Moon,
  Sun,
  Trash2,
} from 'lucide-react';
import themeCustomIcon from '@/assets/icons/theme-custom.svg';
import themeOledIcon from '@/assets/icons/theme-oled.svg';
import themeOrchidIcon from '@/assets/icons/theme-orchid.svg';
import themePikachuIcon from '@/assets/icons/theme-pikachu.svg';
import themeRainbowIcon from '@/assets/icons/theme-rainbow.svg';
import { CURRENT_CHANGELOG, formatChangelog } from '@/constants/changelog';
import { useRouter } from '@/router';
import {
  MalAuthService,
  MalSyncService,
  registerMalCoreHooks,
} from '@/services/mal';
import { AppStorage, type HistoryRetentionDays } from '@/services/storage/app-storage';
import {
  SyncManager,
  isMalAuthCallbackDeepLink,
  parseAnimeWorldDeepLink,
  parseCustomAppDeepLink,
  parseKuroSyncDeepLink,
  type ParsedKuroSyncDeepLink,
  type SyncStatus,
} from '@/services/sync';
import { getDeviceMetadata, initDeviceMetadata } from '@/services/sync/device-info';
import {
  getRuntimePlatformInfo,
  isTauriRuntime,
  type RuntimePlatformInfo,
} from '@/services/tauri/platform';
import { THEME_PALETTES, useTheme, type ThemeFamily } from '@/theme';
import type { AnimeDetail, Episode } from '@/types';
import { AnimeDetailView, registerAnimeDetailMalSlot } from './anime';
import { ConfirmModal } from './ConfirmModal';
import { DownloadsView } from './downloads';
import { ExploreView } from './explore';
import { FavoritesView } from './favorites';
import { HistoryView } from './history';
import { HomeView } from './home';
import { MalStatusPill, MalSyncSummaryCard, MalView } from './mal';
import { VideoPlayerView } from './player';
import {
  AuthorizeTvModal,
  DownloadSettingsCard,
  SyncConnectModal,
  SyncDevicesCard,
  SyncProfileModal,
  SyncSettingsCard,
} from './settings';
import { StepSlider, type StepItem } from './StepSlider';
import { TabletNavigationRail } from './TabletNavigationRail';
import styles from './AppShell.module.css';

const THEME_ICONS: Record<ThemeFamily, string> = {
  oled: themeOledIcon,
  pikachu: themePikachuIcon,
  orchid: themeOrchidIcon,
  rainbow: themeRainbowIcon,
  custom: themeCustomIcon,
};

const RETENTION_STEPS: StepItem<HistoryRetentionDays>[] = [
  {
    label: 'OFF',
    value: -1,
    description: 'CRONOLOGIA DISATTIVATA: NASCONDE LA TAB CRONOLOGIA DALLA RAIL DI NAVIGAZIONE.',
  },
  {
    label: '30GG',
    value: 30,
    description: 'CONSERVA LA CRONOLOGIA DEGLI EPISODI PER 30 GIORNI.',
  },
  {
    label: '60GG',
    value: 60,
    description: 'CONSERVA LA CRONOLOGIA DEGLI EPISODI PER 60 GIORNI.',
  },
  {
    label: '90GG',
    value: 90,
    description: 'CONSERVA LA CRONOLOGIA DEGLI EPISODI PER 90 GIORNI.',
  },
  {
    label: '180GG',
    value: 180,
    description: 'CONSERVA LA CRONOLOGIA DEGLI EPISODI PER 180 GIORNI.',
  },
  {
    label: 'ON',
    value: 0,
    description: 'CONSERVAZIONE PERMANENTE ILLIMITATA IN ARCHIVIO LOCALE.',
  },
];

export const AppShell: React.FC = () => {
  const { currentRoute, activeTab, canGoBack, isHistoryEnabled, setHistoryEnabled, switchTab, navigate, goBack } =
    useRouter();
  const { family, mode, customColor, selectThemeFamily, setCustomColor } = useTheme();

  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const consumedDeepLinkKeysRef = React.useRef<Set<string>>(new Set());
  const [searchTriggerToken, setSearchTriggerToken] = React.useState(0);
  const [isPlayerPip, setIsPlayerPip] = React.useState(false);
  const [pendingSyncDeepLink, setPendingSyncDeepLink] =
    React.useState<ParsedKuroSyncDeepLink | null>(null);
  const [retention, setRetention] = React.useState<HistoryRetentionDays>(() =>
    AppStorage.getHistoryRetentionDays()
  );
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [syncStatus, setSyncStatus] = React.useState<SyncStatus>(() =>
    SyncManager.getStatus()
  );
  const [railConnectOpen, setRailConnectOpen] = React.useState(false);
  const [railProfileOpen, setRailProfileOpen] = React.useState(false);
  const [isMalConnected, setIsMalConnected] = React.useState(() =>
    MalAuthService.isConnected()
  );
  const [deepLinkTvCode, setDeepLinkTvCode] = React.useState<string | null>(
    null
  );
  const [deviceMeta, setDeviceMeta] = React.useState(() => getDeviceMetadata());
  const [platformInfo, setPlatformInfo] = React.useState<RuntimePlatformInfo>({
    os: 'linux',
    arch: 'x86_64',
    deviceType: 'desktop',
    appVersion: CURRENT_CHANGELOG.version,
  });

  React.useEffect(() => {
    registerMalCoreHooks();
    registerAnimeDetailMalSlot(({ anime }) => <MalStatusPill anime={anime} />);

    let active = true;
    void initDeviceMetadata().then((meta) => {
      if (active) setDeviceMeta(meta);
    });
    getRuntimePlatformInfo().then((info) => {
      if (active) {
        setPlatformInfo(info);
        setDeviceMeta(getDeviceMetadata());
      }
    });
    const unsubscribe = AppStorage.addSettingsListener((settings) => {
      if (settings.historyRetentionDays !== undefined) {
        setRetention(settings.historyRetentionDays);
      }
    });
    const unsubSync = SyncManager.addSyncListener(setSyncStatus);
    const unsubMal = MalAuthService.addAuthListener((malStatus) => {
      setIsMalConnected(malStatus.isConnected);
    });
    if (MalAuthService.isConnected()) {
      void MalSyncService.flushPendingUpdates().catch(() => {});
    }
    return () => {
      active = false;
      unsubscribe();
      unsubSync();
      unsubMal();
    };
  }, []);

  // KuroSync startup pull, focus pull, periodic sync, and window close flush
  React.useEffect(() => {
    if (syncStatus.isConnected && !syncStatus.isPaused) {
      void SyncManager.performFullSyncWithRetries(1).then((res) => {
        if (res.ok) {
          SyncManager.startPeriodicSync(60_000);
        }
      });
    } else {
      SyncManager.stopPeriodicSync();
    }

    const onWindowFocus = () => {
      if (SyncManager.isConnected() && !SyncManager.isPaused()) {
        void SyncManager.pullDeltaIfNeeded(15_000);
      }
      if (MalAuthService.isConnected()) {
        void MalSyncService.flushPendingUpdates().catch(() => {});
      }
    };

    const onBeforeUnload = () => {
      window.dispatchEvent(new CustomEvent('kuro:save-playback-before-close'));
      SyncManager.flushOnPageUnload();
    };

    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('beforeunload', onBeforeUnload);

    let unlistenClose: (() => void) | undefined;
    let cancelled = false;
    if (isTauriRuntime()) {
      void (async () => {
        try {
          const { listen } = await import('@tauri-apps/api/event');
          const { invoke } = await import('@tauri-apps/api/core');
          const unlisten = await listen('kuro://app-close-requested', async () => {
            window.dispatchEvent(
              new CustomEvent('kuro:save-playback-before-close')
            );
            await Promise.race([
              SyncManager.flushBeforeClose().catch(() => {}),
              new Promise((resolve) => setTimeout(resolve, 1400)),
            ]);
            try {
              await invoke('confirm_app_close');
            } catch {
              // Watchdog closes cleanly
            }
          });
          if (cancelled) unlisten();
          else unlistenClose = unlisten;
        } catch {
          // Optional outside Tauri
        }
      })();
    }

    return () => {
      cancelled = true;
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('beforeunload', onBeforeUnload);
      unlistenClose?.();
    };
  }, [syncStatus.isConnected, syncStatus.isPaused]);

  // Global desktop keyboard & mouse navigation shortcuts
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        switchTab('home');
        setSearchTriggerToken((t) => t + 1);
        return;
      }

      if (!isEditable && e.key === '/') {
        e.preventDefault();
        switchTab('home');
        setSearchTriggerToken((t) => t + 1);
        return;
      }

      if (e.altKey && e.key === 'ArrowLeft') {
        if (goBack()) {
          e.preventDefault();
        }
        return;
      }

      if (currentRoute.name === 'player') {
        return;
      }

      if (e.key === 'Escape' && !confirmOpen && canGoBack) {
        goBack();
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      // Mouse side Back button
      if (e.button === 3 && goBack()) {
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [canGoBack, confirmOpen, currentRoute.name, goBack, switchTab]);

  const processDeepLinkUrls = React.useCallback(
    (urls: string[]) => {
      for (const rawUrl of urls) {
        if (!rawUrl || typeof rawUrl !== 'string') continue;

        if (isMalAuthCallbackDeepLink(rawUrl)) {
          void MalAuthService.handleCallbackUrl(rawUrl);
          return;
        }

        const awParsed = parseAnimeWorldDeepLink(rawUrl);
        if (awParsed) {
          navigate({
            name: 'anime',
            animeId: awParsed.animeId,
            autoPlayEpisode: awParsed.episodeToken,
          });
          return;
        }

        const customParsed = parseCustomAppDeepLink(rawUrl);
        if (customParsed?.kind === 'sync_action') {
          setPendingSyncDeepLink(customParsed);
          return;
        }
      }
    },
    [navigate]
  );

  React.useEffect(() => {
    const onCustomDeepLink = (event: Event) => {
      const detail = (event as CustomEvent<string[] | string>).detail;
      const list = Array.isArray(detail) ? detail : detail ? [detail] : [];
      if (list.length > 0) {
        processDeepLinkUrls(list);
      }
    };

    window.addEventListener('kuro:deep-link', onCustomDeepLink);
    let cancelled = false;
    let unlistenSingleInstance: (() => void) | undefined;
    let unlistenDeepLink: (() => void) | undefined;
    let unlistenMalLoopback: (() => void) | undefined;

    if (isTauriRuntime()) {
      void (async () => {
        try {
          const { listen } = await import('@tauri-apps/api/event');
          const unlisten = await listen<string[]>('kuro://deep-link-args', (e) => {
            if (!cancelled && Array.isArray(e.payload)) {
              processDeepLinkUrls(e.payload);
            }
          });
          if (cancelled) {
            unlisten();
          } else {
            unlistenSingleInstance = unlisten;
          }

          const unlistenMal = await listen<string>('kuro://mal-oauth-callback', (e) => {
            if (!cancelled && typeof e.payload === 'string' && e.payload.trim()) {
              void MalAuthService.handleCallbackUrl(e.payload);
            }
          });
          if (cancelled) {
            unlistenMal();
          } else {
            unlistenMalLoopback = unlistenMal;
          }
        } catch {
          // Non-Tauri or event unavailable
        }

        try {
          const deepLinkPlugin = await import('@tauri-apps/plugin-deep-link');
          const initialUrls = await deepLinkPlugin.getCurrent();
          if (!cancelled && Array.isArray(initialUrls) && initialUrls.length > 0) {
            processDeepLinkUrls(initialUrls);
          }
          const unlisten = await deepLinkPlugin.onOpenUrl((urls) => {
            if (!cancelled && Array.isArray(urls) && urls.length > 0) {
              processDeepLinkUrls(urls);
            }
          });
          if (cancelled) {
            unlisten();
          } else {
            unlistenDeepLink = unlisten;
          }
        } catch {
          // Deep link plugin optional in headless/browser tests
        }
      })();
    }

    return () => {
      cancelled = true;
      window.removeEventListener('kuro:deep-link', onCustomDeepLink);
      unlistenSingleInstance?.();
      unlistenDeepLink?.();
      unlistenMalLoopback?.();
    };
  }, [processDeepLinkUrls]);

  React.useEffect(() => {
    if (currentRoute.name !== 'player' && isPlayerPip) {
      setIsPlayerPip(false);
    }
  }, [currentRoute.name, isPlayerPip]);

  const handleRetentionChange = (next: HistoryRetentionDays) => {
    setRetention(next);
    AppStorage.setHistoryRetentionDays(next);
    setHistoryEnabled(next !== -1);
  };

  const isHomeVisible = currentRoute.name === 'home';
  const isPlayerRoute = currentRoute.name === 'player';

  return (
    <div className={styles.shell}>
      {!isPlayerRoute && !isPlayerPip && (
        <TabletNavigationRail
          activeTab={activeTab}
          isMalActive={currentRoute.name === 'mal'}
          isHistoryEnabled={isHistoryEnabled}
          syncStatus={{
            isConnected: syncStatus.isConnected,
            profileId: syncStatus.profileId,
            profileName: syncStatus.profileName,
            isPaused: syncStatus.isPaused,
            hasWarning: Boolean(
              syncStatus.lastErrorKind === 'proxy_blocked' &&
                !syncStatus.isErrorDismissed
            ),
          }}
          isMalConnected={isMalConnected}
          onSelectTab={switchTab}
          onProfilePress={() => {
            if (syncStatus.isConnected) setRailProfileOpen(true);
            else setRailConnectOpen(true);
          }}
          onMalPress={() => navigate({ name: 'mal' })}
        />
      )}

      <main
        className={styles.main}
        style={isPlayerRoute ? { padding: 0, overflow: 'hidden' } : undefined}
      >
        {/* HOME kept mounted so search state persists across detail/subpage navigation */}
        <section
          aria-label="HOME"
          className={styles.tabPane}
          style={{ display: isHomeVisible ? 'flex' : 'none' }}
        >
          <HomeView
            searchTriggerToken={searchTriggerToken}
            searchInputRef={searchInputRef}
          />
        </section>

        {currentRoute.name === 'favorites' && (
          <section aria-label="PREFERITI" className={styles.tabPane}>
            <FavoritesView />
          </section>
        )}

        {currentRoute.name === 'history' && (
          <section aria-label="CRONOLOGIA" className={styles.tabPane}>
            <HistoryView />
          </section>
        )}

        {currentRoute.name === 'explore' && (
          <section aria-label="PALINSESTO" className={styles.tabPane}>
            <ExploreView />
          </section>
        )}

        {currentRoute.name === 'anime' && (
          <section
            aria-label="DETTAGLIO ANIME"
            className={styles.tabPane}
            style={{ padding: 0, height: '100%' }}
          >
            <AnimeDetailView
              animeId={currentRoute.animeId}
              initialTitle={currentRoute.title}
              autoPlayEpisode={
                currentRoute.autoPlayEpisode &&
                !consumedDeepLinkKeysRef.current.has(
                  `${currentRoute.animeId}:${currentRoute.autoPlayEpisode}`
                )
                  ? currentRoute.autoPlayEpisode
                  : undefined
              }
              onBack={goBack}
              onPlayEpisode={(anime: AnimeDetail, episode: Episode) => {
                if (currentRoute.autoPlayEpisode) {
                  consumedDeepLinkKeysRef.current.add(
                    `${anime.id}:${currentRoute.autoPlayEpisode}`
                  );
                }
                navigate({
                  name: 'player',
                  animeId: anime.id,
                  episodeId: episode.id,
                  episodeNumber: episode.number,
                  animeTitle: anime.title,
                });
              }}
              onSelectAnime={(item) =>
                navigate({
                  name: 'anime',
                  animeId: item.id,
                  title: item.title,
                })
              }
            />
          </section>
        )}

        {currentRoute.name === 'player' && (
          <section
            aria-label="VIDEO PLAYER"
            className={styles.tabPane}
            style={{ padding: 0, height: '100%' }}
          >
            <VideoPlayerView
              animeId={currentRoute.animeId}
              episodeId={currentRoute.episodeId}
              episodeNumber={currentRoute.episodeNumber}
              animeTitle={currentRoute.animeTitle}
              localUri={currentRoute.localUri}
              onPipModeChange={setIsPlayerPip}
            />
          </section>
        )}

        {currentRoute.name === 'downloads' && (
          <section aria-label="SCARICATI" className={styles.tabPane}>
            <DownloadsView onBack={goBack} />
          </section>
        )}

        {currentRoute.name === 'mal' && (
          <section aria-label="MYANIMELIST" className={styles.tabPane}>
            <MalView />
          </section>
        )}

        {currentRoute.name === 'settings' && (
          <section aria-label="IMPOSTAZIONI" className={styles.tabPane}>
            <h1 className={styles.brandTitle}>IMPOSTAZIONI</h1>

            <SyncSettingsCard
              onOpenDevicesScreen={() =>
                navigate({ name: 'settings-subpage', subpage: 'devices' })
              }
            />

            <MalSyncSummaryCard onOpenMalScreen={() => navigate({ name: 'mal' })} />

            <div className={styles.card}>
              <h2 className={styles.cardTitle}>TEMA OLED & PALETTE DINAMICA</h2>
              <p className={styles.cardDesc}>
                TOCCA UN TEMA PER APPLICARLO. TOCCA DI NUOVO IL TEMA ATTIVO PER INVERTIRE OLED DARK / LIGHT.
              </p>
              <div className={styles.themeGrid}>
                {THEME_PALETTES.map((palette) => {
                  const isActive = family === palette.id;
                  return (
                    <button
                      key={palette.id}
                      type="button"
                      className={`${styles.themeBtn} ${isActive ? styles.themeBtnActive : ''}`}
                      onClick={() => selectThemeFamily(palette.id)}
                      title={palette.name}
                      aria-label={`TEMA ${palette.name}`}
                      aria-pressed={isActive}
                    >
                      <img
                        src={THEME_ICONS[palette.id]}
                        alt=""
                        className={styles.themeIcon}
                        aria-hidden="true"
                      />
                      {isActive && (
                        <span className={styles.modeBadge} aria-hidden="true">
                          {mode === 'dark' ? <Moon size={10} /> : <Sun size={10} />}
                        </span>
                      )}
                    </button>
                  );
                })}

                {family === 'custom' && (
                  <label className={styles.iconBtn} title="COLORE PERSONALIZZATO">
                    <span>HEX</span>
                    <input
                      type="color"
                      value={customColor}
                      onChange={(e) => setCustomColor(e.target.value)}
                      aria-label="COLORE TEMA PERSONALIZZATO"
                    />
                  </label>
                )}
              </div>
            </div>

            <DownloadSettingsCard
              onOpenDownloadsScreen={() => navigate({ name: 'downloads' })}
            />

            <div className={styles.card}>
              <h2 className={styles.cardTitle}>CONSERVAZIONE CRONOLOGIA (STEPSLIDER)</h2>
              <StepSlider
                steps={RETENTION_STEPS}
                value={retention}
                onChange={handleRetentionChange}
                isInactive={(step) => step.value === -1}
                accessibilityLabelPrefix="RITENZIONE CRONOLOGIA"
              />
              <div>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={() => setConfirmOpen(true)}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  <span>TEST CONFIRM MODAL</span>
                </button>
              </div>
            </div>

            <div className={styles.card}>
              <h2 className={styles.cardTitle}>INFO SISTEMA & CHANGELOG</h2>
              <div className={styles.metaGrid}>
                <div className={styles.metaItem}>
                  <span className={styles.metaLabel}>PIATTAFORMA & DEVICE TYPE</span>
                  <span className={styles.metaValue}>
                    {platformInfo.os.toUpperCase()} ({platformInfo.arch.toUpperCase()}) •{' '}
                    {deviceMeta.deviceType.toUpperCase()} ({deviceMeta.deviceName.toUpperCase()})
                  </span>
                </div>
                <div className={styles.metaItem}>
                  <span className={styles.metaLabel}>VERSIONE APP</span>
                  <span className={styles.metaValue}>V{platformInfo.appVersion}</span>
                </div>
              </div>
              <pre className={styles.changelogPre}>{formatChangelog(CURRENT_CHANGELOG)}</pre>
            </div>
          </section>
        )}

        {currentRoute.name === 'settings-subpage' &&
          currentRoute.subpage === 'devices' && (
            <section aria-label="GESTIONE ACCESSI" className={styles.tabPane}>
              <div className={styles.headerWithBack}>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={goBack}
                  aria-label="TORNA INDIETRO"
                >
                  <ArrowLeft size={16} aria-hidden="true" />
                </button>
                <h1 className={styles.brandTitle}>GESTIONE ACCESSI &amp; DISPOSITIVI</h1>
              </div>
              <SyncDevicesCard onDisconnected={goBack} />
            </section>
          )}
      </main>

      <ConfirmModal
        visible={confirmOpen}
        title="CONFERMA OPERAZIONE"
        message="QUESTA FINESTRA MODALE USA IL COMPONENTE IN-APP NATIVO <DIALOG> CON CONTRASTO YIQ E SUPPORTO TASTIERA ESC."
        variant="danger"
        confirmText="CONFERMA"
        cancelText="ANNULLA"
        onConfirm={() => setConfirmOpen(false)}
        onCancel={() => setConfirmOpen(false)}
      />

      <ConfirmModal
        visible={Boolean(pendingSyncDeepLink)}
        title="CONFERMA COLLEGAMENTO KUROSYNC"
        message={
          pendingSyncDeepLink
            ? `RICEVUTO DEEP LINK ${pendingSyncDeepLink.scheme.toUpperCase()}:// (${pendingSyncDeepLink.action.toUpperCase()})${
                pendingSyncDeepLink.targetHost
                  ? ` VERSO ${pendingSyncDeepLink.targetHost.toUpperCase()}`
                  : ''
              }. VUOI PROCEDERE CON L'AZIONE KUROSYNC?`
            : ''
        }
        variant="primary"
        confirmText="PROCEDI"
        cancelText="ANNULLA"
        onConfirm={() => {
          const pending = pendingSyncDeepLink;
          setPendingSyncDeepLink(null);
          if (!pending) return;
          const parsedPayload = parseKuroSyncDeepLink(pending.rawUrl);
          if (parsedPayload?.code && SyncManager.isConnected()) {
            setDeepLinkTvCode(parsedPayload.code);
            return;
          }
          if (parsedPayload?.token) {
            void SyncManager.connectFromDeepLink(pending.rawUrl);
            switchTab('settings');
            return;
          }
          switchTab('settings');
        }}
        onCancel={() => setPendingSyncDeepLink(null)}
      />

      <SyncConnectModal
        visible={railConnectOpen}
        initialTab="manual"
        onClose={() => setRailConnectOpen(false)}
        onSuccess={() => setRailConnectOpen(false)}
      />

      <SyncProfileModal
        visible={railProfileOpen}
        activeProfileId={syncStatus.profileId}
        onClose={() => setRailProfileOpen(false)}
        onProfileSelected={() => setRailProfileOpen(false)}
        onProposeLogin={() => setRailConnectOpen(true)}
      />

      <AuthorizeTvModal
        visible={Boolean(deepLinkTvCode)}
        activeProfileName={syncStatus.profileName}
        activeProfileId={syncStatus.profileId}
        initialCode={deepLinkTvCode || ''}
        onClose={() => setDeepLinkTvCode(null)}
      />
    </div>
  );
};
