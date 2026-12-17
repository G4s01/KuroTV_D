import { registerMalMappingRecorder } from '@/services/scraper';
import { registerSyncMalBridge } from '@/services/sync/mal-bridge';
import { MalAuthService } from './auth';
import { notifyMalDataListeners, notifyMalSettingsListeners } from './config';
import { recordAnimeMalMapping } from './id-map-store';
import { MalSyncService } from './sync';

export * from './auth';
export * from './client';
export * from './config';
export * from './http';
export * from './id-map-store';
export * from './mapper';
export * from './sync';
export * from './types';

let malCoreRegistered = false;

/**
 * Registers KuroSync <-> MAL bridge hooks and passive AnimeWorld -> MAL ID mapping recorder.
 * Safe to invoke repeatedly.
 */
export function registerMalCoreHooks(): void {
  if (malCoreRegistered) return;
  malCoreRegistered = true;

  registerSyncMalBridge({
    onScopeChanged: () => {
      MalAuthService.handleSyncScopeChanged();
      MalSyncService.handleSyncScopeChanged();
      notifyMalDataListeners();
    },
    onSettingsSynced: (settings) => {
      notifyMalSettingsListeners(settings);
      notifyMalDataListeners();
    },
  });

  registerMalMappingRecorder((detail) => {
    recordAnimeMalMapping(detail);
  });
}
