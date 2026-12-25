import React from 'react';
import { useRouter } from '@/router';
import { DownloadService } from '@/services/downloads';
import {
  MalAuthService,
  MalSyncService,
  registerMalCoreHooks,
} from '@/services/mal';
import {
  SyncBrowserAuthService,
  SyncManager,
  isMalAuthCallbackDeepLink,
  parseAnimeWorldDeepLink,
  parseCustomAppDeepLink,
  parseKuroSyncDeepLink,
  type ParsedKuroSyncDeepLink,
  type SyncStatus,
} from '@/services/sync';
import { initDeviceMetadata } from '@/services/sync/device-info';
import { isTauriRuntime } from '@/services/tauri/platform';
import { flushStorageBridge } from '@/services/storage/storage-adapter';
import {
  UpdaterService,
  UpdateStore,
  useIsUpdateDismissed,
  usePendingUpdate,
} from '@/services/updater';
import type { AnimeDetail, Episode } from '@/types';
import { AnimeDetailView, registerAnimeDetailMalSlot } from './anime';
import { ConfirmModal } from './ConfirmModal';
import { DownloadsView } from './downloads';
import { ExploreView } from './explore';
import { FavoritesView } from './favorites';
import { HistoryView } from './history';
import { HomeView } from './home';
import { MalStatusPill, MalView } from './mal';
import { VideoPlayerView } from './player';
import {
  AboutSettingsView,
  AppearanceSettingsView,
  AuthorizeTvModal,
  DownloadsSettingsView,
  HistorySettingsView,
  PlaybackSettingsView,
  SettingsHeader,
  SettingsHubView,
  SourceSettingsView,
  SyncConnectModal,
  SyncDevicesCard,
  SyncProfileModal,
  SyncSettingsPageView,
} from './settings';
import settingsStyles from './settings/settings.module.css';
import { TabletNavigationRail } from './TabletNavigationRail';
import { UpdateModal } from './UpdateModal';
import styles from './AppShell.module.css';

export const AppShell: React.FC = () => {
  const { currentRoute, activeTab, canGoBack, isHistoryEnabled, switchTab, navigate, goBack } =
    useRouter();

  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const consumedDeepLinkKeysRef = React.useRef<Set<string>>(new Set());
  const [searchTriggerToken, setSearchTriggerToken] = React.useState(0);
  const [isPlayerPip, setIsPlayerPip] = React.useState(false);
  const [pendingSyncDeepLink, setPendingSyncDeepLink] =
    React.useState<ParsedKuroSyncDeepLink | null>(null);
  const [syncStatus, setSyncStatus] = React.useState<SyncStatus>(() =>
    SyncManager.getStatus()
  );
  const [railConnectOpen, setRailConnectOpen] = React.useState(false);
  const [railProfileOpen, setRailProfileOpen] = React.useState(false);
  const [isMalConnected, setIsMalConnected] = React.useState(() =>
    MalAuthService.isConnected()
  );
  const [activeDownloadsCount, setActiveDownloadsCount] = React.useState(() =>
    DownloadService.getActiveDownloadsCount()
  );
  const [deepLinkTvCode, setDeepLinkTvCode] = React.useState<string | null>(
    null
  );
  const [autoStartOtaInstall, setAutoStartOtaInstall] = React.useState(false);
  const pendingUpdate = usePendingUpdate();
  const isUpdateDismissed = useIsUpdateDismissed();

  React.useEffect(() => {
    registerMalCoreHooks();
    registerAnimeDetailMalSlot(({ anime }) => <MalStatusPill anime={anime} />);

    let active = true;
    void initDeviceMetadata();
    void UpdaterService.checkForUpdates()
      .then((res) => {
        if (active && res.isUpdateAvailable && res.manifest) {
          UpdateStore.setPendingUpdate(res);
        }
      })
      .catch(() => {});

    const unsubSync = SyncManager.addSyncListener(setSyncStatus);
    const unsubMal = MalAuthService.addAuthListener((malStatus) => {
      setIsMalConnected(malStatus.isConnected);
    });
    const unsubDownloads = DownloadService.addListListener(() => {
      setActiveDownloadsCount(DownloadService.getActiveDownloadsCount());
    });
    if (MalAuthService.isConnected()) {
      void MalSyncService.flushPendingUpdates().catch(() => {});
    }
    return () => {
      active = false;
      unsubSync();
      unsubMal();
      unsubDownloads();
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
      DownloadService.persistCatalogForClose();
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
              Promise.allSettled([
                DownloadService.pauseForAppClose().finally(() =>
                  flushStorageBridge()
                ),
                SyncManager.flushBeforeClose(),
              ]),
              new Promise((resolve) => setTimeout(resolve, 1400)),
            ]);
            await Promise.race([
              flushStorageBridge().catch(() => {}),
              new Promise((resolve) => setTimeout(resolve, 250)),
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

      const hasOpenDialog =
        Boolean(pendingSyncDeepLink || railConnectOpen || railProfileOpen || deepLinkTvCode) ||
        Boolean(pendingUpdate?.isUpdateAvailable && pendingUpdate.manifest && !isUpdateDismissed) ||
        Boolean(typeof document !== 'undefined' && document.querySelector('dialog[open]'));
      if (e.key === 'Escape' && !e.defaultPrevented && !hasOpenDialog && canGoBack) {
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
  }, [
    canGoBack,
    currentRoute.name,
    deepLinkTvCode,
    goBack,
    isUpdateDismissed,
    pendingSyncDeepLink,
    pendingUpdate,
    railConnectOpen,
    railProfileOpen,
    switchTab,
  ]);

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
          if (SyncBrowserAuthService.matchesActivePendingState(rawUrl)) {
            void SyncBrowserAuthService.handleCallbackUrl(rawUrl);
            return;
          }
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
    let unlistenSyncLoopback: (() => void) | undefined;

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

          const unlistenSync = await listen<string>('kuro://sync-oauth-callback', (e) => {
            if (!cancelled && typeof e.payload === 'string' && e.payload.trim()) {
              void SyncBrowserAuthService.handleCallbackUrl(e.payload);
            }
          });
          if (cancelled) {
            unlistenSync();
          } else {
            unlistenSyncLoopback = unlistenSync;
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
      unlistenSyncLoopback?.();
    };
  }, [processDeepLinkUrls]);

  React.useEffect(() => {
    if (currentRoute.name !== 'player' && isPlayerPip) {
      setIsPlayerPip(false);
    }
  }, [currentRoute.name, isPlayerPip]);

  const isHomeVisible = currentRoute.name === 'home';
  const isPlayerRoute = currentRoute.name === 'player';
  const homePaneRef = React.useRef<HTMLElement>(null);
  const homeScrollTopRef = React.useRef(0);
  const isHomeVisibleRef = React.useRef(isHomeVisible);
  isHomeVisibleRef.current = isHomeVisible;

  React.useLayoutEffect(() => {
    if (!isHomeVisible) return;
    const el = homePaneRef.current;
    if (!el) return;
    if (el.scrollTop !== homeScrollTopRef.current) {
      // Force synchronous reflow so WebKitGTK applies the new layout box before restoring scrollTop
      void el.offsetHeight;
      el.scrollTop = homeScrollTopRef.current;
    }
  }, [isHomeVisible]);

  const handleResetHomeScroll = React.useCallback(() => {
    homeScrollTopRef.current = 0;
    if (homePaneRef.current) {
      homePaneRef.current.scrollTop = 0;
    }
  }, []);

  const hasPendingUpdate = Boolean(
    pendingUpdate?.isUpdateAvailable && pendingUpdate.manifest
  );

  return (
    <div className={styles.shell}>
      {!isPlayerRoute && !isPlayerPip && (
        <TabletNavigationRail
          activeTab={activeTab}
          isExploreActive={currentRoute.name === 'explore'}
          isMalActive={currentRoute.name === 'mal'}
          isDownloadsActive={currentRoute.name === 'downloads'}
          activeDownloadsCount={activeDownloadsCount}
          isHistoryEnabled={isHistoryEnabled}
          hasPendingUpdate={hasPendingUpdate}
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
          onExplorePress={() => {
            if (currentRoute.name !== 'explore') navigate({ name: 'explore' });
          }}
          onMalPress={() => {
            if (currentRoute.name !== 'mal') navigate({ name: 'mal' });
          }}
          onDownloadsPress={() => {
            if (currentRoute.name !== 'downloads') navigate({ name: 'downloads' });
          }}
        />
      )}

      <main className={styles.main}>
        {/* HOME kept mounted so search state persists across detail/subpage navigation */}
        <section
          ref={homePaneRef}
          aria-label="HOME"
          className={`${styles.tabPane} ${styles.tabPaneHome}`}
          style={{ display: isHomeVisible ? 'flex' : 'none' }}
          onScroll={(e) => {
            if (isHomeVisibleRef.current) {
              homeScrollTopRef.current = e.currentTarget.scrollTop;
            }
          }}
        >
          <HomeView
            searchTriggerToken={searchTriggerToken}
            searchInputRef={searchInputRef}
            onResetScroll={handleResetHomeScroll}
          />
        </section>

        {currentRoute.name === 'favorites' && (
          <section key="favorites" aria-label="PREFERITI" className={styles.tabPaneFixed}>
            <FavoritesView />
          </section>
        )}

        {currentRoute.name === 'history' && (
          <section key="history" aria-label="CRONOLOGIA" className={styles.tabPaneFixed}>
            <HistoryView />
          </section>
        )}

        {currentRoute.name === 'explore' && (
          <section key="explore" aria-label="PALINSESTO" className={styles.tabPane}>
            <ExploreView />
          </section>
        )}

        {currentRoute.name === 'anime' && (
          <section
            key="anime"
            aria-label="DETTAGLIO ANIME"
            className={styles.tabPaneFixed}
            style={{ padding: 0 }}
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
              returnToPlayerEpisode={currentRoute.returnToPlayer?.episodeNumber}
              onReturnToPlayer={
                currentRoute.returnToPlayer
                  ? () => {
                      const target = currentRoute.returnToPlayer!;
                      navigate({
                        name: 'player',
                        animeId: currentRoute.animeId,
                        episodeId: target.episodeId,
                        episodeNumber: target.episodeNumber,
                        animeTitle: currentRoute.title,
                        episodeDataId: target.episodeDataId,
                        serverId: target.serverId,
                        thumbnail: target.thumbnail,
                        totalEpisodes: target.totalEpisodes,
                        localUri: target.localUri,
                      });
                    }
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
                  episodeDataId: episode.dataId,
                  thumbnail: anime.thumbnail,
                  totalEpisodes: anime.totalEpisodes,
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
            key="player"
            aria-label="VIDEO PLAYER"
            className={styles.tabPaneFixed}
            style={{ padding: 0 }}
          >
            <VideoPlayerView
              animeId={currentRoute.animeId}
              episodeId={currentRoute.episodeId}
              episodeNumber={currentRoute.episodeNumber}
              animeTitle={currentRoute.animeTitle}
              episodeDataId={currentRoute.episodeDataId}
              serverId={currentRoute.serverId}
              thumbnail={currentRoute.thumbnail}
              totalEpisodes={currentRoute.totalEpisodes}
              localUri={currentRoute.localUri}
              onPipModeChange={setIsPlayerPip}
            />
          </section>
        )}

        {currentRoute.name === 'downloads' && (
          <section key="downloads" aria-label="SCARICATI" className={styles.tabPaneFixed}>
            <DownloadsView onBack={goBack} />
          </section>
        )}

        {currentRoute.name === 'mal' && (
          <section key="mal" aria-label="MYANIMELIST" className={styles.tabPaneFixed}>
            <MalView />
          </section>
        )}

        {currentRoute.name === 'settings' && (
          <div key="settings" className={styles.tabPane}>
            <SettingsHubView
              onOpenSubpage={(subpage) => navigate({ name: 'settings-subpage', subpage })}
              onOpenMal={() => navigate({ name: 'mal' })}
              onOpenSyncConnect={() => setRailConnectOpen(true)}
              onOpenProfileModal={() => setRailProfileOpen(true)}
            />
          </div>
        )}

        {currentRoute.name === 'settings-subpage' &&
          currentRoute.subpage === 'appearance' && (
            <div key="settings-appearance" className={styles.tabPane}>
              <AppearanceSettingsView onBack={goBack} />
            </div>
          )}

        {currentRoute.name === 'settings-subpage' &&
          currentRoute.subpage === 'playback' && (
            <div key="settings-playback" className={styles.tabPane}>
              <PlaybackSettingsView onBack={goBack} />
            </div>
          )}

        {currentRoute.name === 'settings-subpage' &&
          currentRoute.subpage === 'sync' && (
            <div key="settings-sync" className={styles.tabPane}>
              <SyncSettingsPageView
                onBack={goBack}
                onOpenDevicesScreen={() =>
                  navigate({ name: 'settings-subpage', subpage: 'devices' })
                }
                onOpenMalScreen={() => navigate({ name: 'mal' })}
              />
            </div>
          )}

        {currentRoute.name === 'settings-subpage' &&
          currentRoute.subpage === 'devices' && (
            <div key="settings-devices" className={styles.tabPane}>
              {syncStatus.isConnected ? (
                <section aria-label="GESTIONE ACCESSI" className={settingsStyles.pageContainer}>
                  <SettingsHeader
                    title="GESTIONE ACCESSI & DISPOSITIVI"
                    subtitle="SESSIONI ATTIVE DESKTOP, MOBILE, TV & WEB"
                    onBack={goBack}
                  />
                  <SyncDevicesCard onDisconnected={goBack} />
                </section>
              ) : (
                <SyncSettingsPageView
                  onBack={goBack}
                  onOpenDevicesScreen={() =>
                    navigate({ name: 'settings-subpage', subpage: 'devices' })
                  }
                  onOpenMalScreen={() => navigate({ name: 'mal' })}
                />
              )}
            </div>
          )}

        {currentRoute.name === 'settings-subpage' &&
          currentRoute.subpage === 'downloads' && (
            <div key="settings-downloads" className={styles.tabPane}>
              <DownloadsSettingsView
                onBack={goBack}
                onOpenDownloadsScreen={() => navigate({ name: 'downloads' })}
              />
            </div>
          )}

        {currentRoute.name === 'settings-subpage' &&
          currentRoute.subpage === 'source' && (
            <div key="settings-source" className={styles.tabPane}>
              <SourceSettingsView onBack={goBack} />
            </div>
          )}

        {currentRoute.name === 'settings-subpage' &&
          currentRoute.subpage === 'history' && (
            <div key="settings-history" className={styles.tabPane}>
              <HistorySettingsView onBack={goBack} />
            </div>
          )}

        {currentRoute.name === 'settings-subpage' &&
          currentRoute.subpage === 'about' && (
            <div key="settings-about" className={styles.tabPane}>
              <AboutSettingsView
                onBack={goBack}
                autoStartInstall={autoStartOtaInstall}
                onAutoStartConsumed={() => setAutoStartOtaInstall(false)}
              />
            </div>
          )}
      </main>

      <UpdateModal
        visible={Boolean(
          hasPendingUpdate &&
            pendingUpdate?.manifest &&
            !isUpdateDismissed &&
            !isPlayerRoute
        )}
        manifest={pendingUpdate?.manifest ?? null}
        currentVersion={pendingUpdate?.currentVersion ?? ''}
        onDismissLater={() => UpdateStore.setDismissedForSession(true)}
        onUpdateNow={() => {
          UpdateStore.setDismissedForSession(true);
          setAutoStartOtaInstall(true);
          navigate({ name: 'settings-subpage', subpage: 'about' });
        }}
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
