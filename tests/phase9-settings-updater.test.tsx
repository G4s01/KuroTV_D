import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { CURRENT_CHANGELOG } from '@/constants/changelog';
import { RouterProvider } from '@/router';
import { AppStorage } from '@/services/storage/app-storage';
import { desktopStorageAdapter } from '@/services/storage/storage-adapter';
import {
  UpdaterService,
  UpdateStore,
  buildOtaRequestHeaders,
  compareSemver,
  getDesktopManifestUrl,
  isDesktopUpdateAvailable,
  normalizeDesktopManifest,
} from '@/services/updater';
import { ThemeProvider } from '@/theme';
import { AboutSettingsView } from '@/components/settings/AboutSettingsView';
import { AppearanceSettingsView } from '@/components/settings/ThemeSettingsCard';
import { HistorySettingsView } from '@/components/settings/HistorySettingsView';
import { PlaybackSettingsView } from '@/components/settings/PlaybackSettingsView';
import { SourceSettingsView } from '@/components/settings/SourceSettingsView';

beforeEach(() => {
  localStorage.clear();
  desktopStorageAdapter.resetForTesting();
  UpdateStore.clearPendingUpdate();
  UpdaterService.setTransportForTesting(null);
});

afterEach(() => {
  UpdateStore.clearPendingUpdate();
  UpdaterService.setTransportForTesting(null);
  vi.restoreAllMocks();
});

describe('Phase 9 — UpdaterService & Read-Only /desktop/ Enforcement', () => {
  it('compares SemVer 2.0.0 versions accurately including pre-releases and build metadata', () => {
    expect(compareSemver('0.1.2', '0.1.1')).toBe(1);
    expect(compareSemver('1.0.0', '1.0.0-beta.1')).toBe(1);
    expect(compareSemver('v1.2.0+build5', '1.2.0')).toBe(0);
    expect(compareSemver('0.1.1', '0.2.0')).toBe(-1);

    expect(isDesktopUpdateAvailable('0.1.1', '0.2.0')).toBe(true);
    expect(isDesktopUpdateAvailable('0.2.0', '0.2.0')).toBe(false);
    expect(isDesktopUpdateAvailable('0.3.0', '0.2.0')).toBe(false);
  });

  it('enforces /desktop/ manifest endpoint scope and never allows TV root or /mobile/ overrides', () => {
    expect(getDesktopManifestUrl()).toBe('https://kuro-tv.g4s01.workers.dev/desktop/latest.json');
    expect(getDesktopManifestUrl('https://kuro-tv.g4s01.workers.dev/manifest.json')).toBe(
      'https://kuro-tv.g4s01.workers.dev/desktop/latest.json'
    );
    expect(getDesktopManifestUrl('https://kuro-tv.g4s01.workers.dev/mobile/manifest.json')).toBe(
      'https://kuro-tv.g4s01.workers.dev/desktop/latest.json'
    );
    expect(getDesktopManifestUrl('https://kuro-tv.g4s01.workers.dev/desktop/manifest.json')).toBe(
      'https://kuro-tv.g4s01.workers.dev/desktop/manifest.json'
    );

    const headers = buildOtaRequestHeaders('secret-ota-123');
    expect(headers.Authorization).toBe('Bearer secret-ota-123');
    expect(headers['X-OTA-Token']).toBe('secret-ota-123');
  });

  it('normalizes Tauri latest.json payloads and detects newer desktop updates via native transport', async () => {
    const parsed = normalizeDesktopManifest(
      {
        version: '0.2.0',
        notes: '## [0.2.0] - 2026-12-20\n\n- Miglioramenti Player Desktop',
        pub_date: '2026-12-20T12:00:00Z',
        platforms: {
          'linux-x86_64': {
            url: 'https://kuro-tv.g4s01.workers.dev/desktop/latest-linux-x86_64.AppImage',
            signature: 'MINISIGN_SIG',
          },
        },
      },
      'linux-x86_64'
    );

    expect(parsed?.version).toBe('0.2.0');
    expect(parsed?.downloadUrl).toContain('/desktop/latest-linux-x86_64.AppImage');
    expect(parsed?.signature).toBe('MINISIGN_SIG');

    const downloadSpy = vi.fn(async (onEvent) => {
      onEvent?.({ event: 'Started', data: { contentLength: 2000 } });
      onEvent?.({ event: 'Progress', data: { chunkLength: 1000 } });
      onEvent?.({ event: 'Progress', data: { chunkLength: 1000 } });
      onEvent?.({ event: 'Finished' });
    });

    UpdaterService.setTransportForTesting({
      checkNative: async () => ({
        version: '9.9.0',
        currentVersion: CURRENT_CHANGELOG.version,
        body: 'Nuove Impostazioni Hub & Spoke',
        date: '2026-12-20T12:00:00Z',
        downloadAndInstall: downloadSpy,
      }),
    });

    const result = await UpdaterService.checkForUpdates();
    expect(result.isUpdateAvailable).toBe(true);
    expect(result.manifest?.version).toBe('9.9.0');
    expect(result.canAutoInstall).toBe(true);

    const progressEvents: number[] = [];
    const installRes = await UpdaterService.downloadAndInstall((p) =>
      progressEvents.push(p.percentage)
    );
    expect(installRes.installed).toBe(true);
    expect(progressEvents).toEqual([0, 50, 100, 100]);
  });
});

describe('Phase 9 — Hub & Spoke Settings Views & Startup Update Modal', () => {
  it('shows startup UpdateModal, dismisses to rail badge on PIÙ TARDI, and opens About changelog tabs', async () => {
    UpdaterService.setTransportForTesting({
      checkNative: async () => ({
        version: '9.9.0',
        currentVersion: CURRENT_CHANGELOG.version,
        body: 'Release test v9.9.0',
        downloadAndInstall: vi.fn(async (onEvent) => {
          onEvent?.({ event: 'Started', data: { contentLength: 100 } });
          onEvent?.({ event: 'Finished' });
        }),
      }),
    });

    render(<App />);

    await waitFor(() =>
      expect(screen.getByTestId('update-modal')).toBeInTheDocument()
    );
    expect(screen.getByText('NUOVA V9.9.0')).toBeInTheDocument();

    // Dismissing keeps pending update badge on Settings rail button
    fireEvent.click(screen.getByTestId('update-modal-later-btn'));
    await waitFor(() =>
      expect(screen.queryByTestId('update-modal')).not.toBeInTheDocument()
    );

    const settingsRailBtn = screen.getByLabelText('IMPOSTAZIONI - AGGIORNAMENTO DISPONIBILE');
    fireEvent.click(settingsRailBtn);

    // Hub loads with Hero Card, Update Banner, and all category rows
    expect(screen.getByTestId('settings-hero-card')).toBeInTheDocument();
    expect(screen.getByTestId('settings-update-banner')).toBeInTheDocument();
    expect(screen.getByTestId('settings-row-appearance')).toBeInTheDocument();
    expect(screen.getByTestId('settings-row-playback')).toBeInTheDocument();
    expect(screen.getByTestId('settings-row-sync')).toBeInTheDocument();
    expect(screen.queryByTestId('settings-row-devices')).not.toBeInTheDocument();
    expect(screen.getByTestId('settings-row-mal')).toBeInTheDocument();
    expect(screen.getByTestId('settings-row-downloads')).toBeInTheDocument();
    expect(screen.getByTestId('settings-row-source')).toBeInTheDocument();
    expect(screen.getByTestId('settings-row-history')).toBeInTheDocument();
    expect(screen.getByTestId('settings-row-about')).toBeInTheDocument();

    // Open Sync spoke: GESTIONE ACCESSI must be hidden while disconnected
    fireEvent.click(screen.getByTestId('settings-row-sync'));
    expect(screen.getByTestId('sync-settings-card')).toBeInTheDocument();
    expect(screen.queryByTestId('sync-open-devices-btn')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('settings-back-btn'));
    expect(screen.getByTestId('settings-hero-card')).toBeInTheDocument();

    // Navigate into About spoke via Update Banner
    fireEvent.click(screen.getByTestId('settings-update-banner'));
    const changelogHeading = screen.getByText(/CHANGELOG V9\.9\.0 \(NUOVO\)/);
    const otaHeading = screen.getByText('AGGIORNAMENTI OTA IN-APP');
    expect(changelogHeading).toBeInTheDocument();
    expect(otaHeading).toBeInTheDocument();
    // Changelog must appear before OTA Updates in DOM order
    expect(
      changelogHeading.compareDocumentPosition(otaHeading) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.getByTestId('about-changelog-text')).toHaveTextContent('RELEASE TEST V9.9.0');

    // Switch back to Current Changelog tab
    fireEvent.click(screen.getByTestId('changelog-tab-current'));
    expect(screen.getByTestId('about-changelog-text')).toHaveTextContent(
      CURRENT_CHANGELOG.version
    );

    // Return to Hub via Back button
    fireEvent.click(screen.getByTestId('settings-back-btn'));
    expect(screen.getByTestId('settings-hero-card')).toBeInTheDocument();
  });

  it('triggers download & relaunch from UpdateModal AGGIORNA ORA button cleanly', async () => {
    const relaunchSpy = vi.fn(async () => true);
    UpdaterService.setTransportForTesting({
      checkNative: async () => ({
        version: '9.9.1',
        currentVersion: CURRENT_CHANGELOG.version,
        body: 'Hotfix Minisign',
        downloadAndInstall: vi.fn(async (onEvent) => {
          onEvent?.({ event: 'Started', data: { contentLength: 500 } });
          onEvent?.({ event: 'Progress', data: { chunkLength: 500 } });
          onEvent?.({ event: 'Finished' });
        }),
      }),
      relaunch: relaunchSpy,
    });

    render(<App />);
    await waitFor(() =>
      expect(screen.getByTestId('update-modal')).toBeInTheDocument()
    );

    fireEvent.click(screen.getByTestId('update-modal-update-btn'));

    await waitFor(() =>
      expect(screen.getByTestId('ota-installed')).toBeInTheDocument()
    );
    fireEvent.click(screen.getByTestId('ota-relaunch-btn'));
    expect(relaunchSpy).toHaveBeenCalledTimes(1);
  });

  it('persists Appearance, Playback, Source, and History subpage preferences using ConfirmModal', () => {
    const onBack = vi.fn();

    const { rerender } = render(
      <ThemeProvider>
        <RouterProvider>
          <AppearanceSettingsView onBack={onBack} />
        </RouterProvider>
      </ThemeProvider>
    );

    fireEvent.click(screen.getByTestId('theme-palette-pikachu'));
    expect(AppStorage.getSettings().themeFamily).toBe('pikachu');

    fireEvent.click(screen.getByTestId('appearance-compact-toggle'));
    fireEvent.click(screen.getByTestId('appearance-fullscreen-toggle'));
    expect(AppStorage.getSettings().compactMode).toBe(true);
    expect(AppStorage.getSettings().launchPlayerFullscreen).toBe(true);

    rerender(
      <ThemeProvider>
        <RouterProvider>
          <PlaybackSettingsView onBack={onBack} />
        </RouterProvider>
      </ThemeProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'MODALITÀ ANISKIP AUTO' }));
    expect(AppStorage.getAniSkipSettings().mode).toBe('auto');

    fireEvent.click(screen.getByTestId('external-player-mpv'));
    expect(AppStorage.getExternalPlayer()).toBe('mpv');

    rerender(
      <ThemeProvider>
        <RouterProvider>
          <SourceSettingsView onBack={onBack} />
        </RouterProvider>
      </ThemeProvider>
    );

    fireEvent.click(screen.getByTestId('source-tld-tv'));
    expect(AppStorage.getTld()).toBe('tv');
    expect(screen.getByTestId('source-notice')).toHaveTextContent('.TV');

    fireEvent.change(screen.getByTestId('source-custom-url-input'), {
      target: { value: 'https://www.animeworld.ac' },
    });
    fireEvent.click(screen.getByTestId('source-apply-btn'));
    expect(AppStorage.getTld()).toBe('ac');

    rerender(
      <ThemeProvider>
        <RouterProvider>
          <HistorySettingsView onBack={onBack} />
        </RouterProvider>
      </ThemeProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'RITENZIONE CRONOLOGIA EPISODI OFF' }));
    expect(AppStorage.getHistoryRetentionDays()).toBe(-1);

    fireEvent.click(screen.getByTestId('clear-watch-history-btn'));
    expect(
      screen.getByRole('heading', { name: 'SVUOTA CRONOLOGIA VISIONI' })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ELIMINA' }));
    expect(screen.getByText('CRONOLOGIA VISIONI SVUOTATA.')).toBeInTheDocument();
  });

  it('displays formatted error diagnostics on AboutSettingsView when OTA check fails', async () => {
    UpdaterService.setTransportForTesting({
      checkNative: async () => {
        throw new Error('HTTP 401 Unauthorized OTA Token');
      },
    });

    render(
      <ThemeProvider>
        <AboutSettingsView onBack={vi.fn()} />
      </ThemeProvider>
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('ota-check-btn'));
    });

    await waitFor(() =>
      expect(screen.getByTestId('ota-error-box')).toHaveTextContent(
        'TOKEN OTA NON VALIDO O NON AUTORIZZATO'
      )
    );
  });
});
