import { isTauriRuntime } from '@/services/tauri/platform';

export interface DeviceMetadata {
  deviceName: string;
  deviceType: 'desktop';
  platform: 'windows' | 'linux' | string;
}

const GENERIC_NAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'desktop',
  'pc',
  'computer',
  'workstation',
  'linux',
  'windows',
  'unknown',
  'generic',
  'device',
]);

function isGenericName(name?: string | null): boolean {
  if (!name || typeof name !== 'string') return true;
  const clean = name.trim().toLowerCase();
  return clean.length === 0 || GENERIC_NAMES.has(clean);
}

function detectBrowserPlatform(): 'windows' | 'linux' {
  if (typeof navigator !== 'undefined') {
    const ua = `${navigator.platform || ''} ${navigator.userAgent || ''}`.toLowerCase();
    if (ua.includes('win')) return 'windows';
  }
  return 'linux';
}

let cachedMetadata: DeviceMetadata | null = null;

export async function initDeviceMetadata(): Promise<DeviceMetadata> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const raw = await invoke<DeviceMetadata>('get_device_metadata');
      if (raw && raw.deviceName) {
        cachedMetadata = {
          deviceName: isGenericName(raw.deviceName)
            ? raw.platform === 'windows'
              ? 'KuroTV Windows'
              : 'KuroTV Linux'
            : raw.deviceName.trim(),
          deviceType: 'desktop',
          platform: raw.platform || detectBrowserPlatform(),
        };
        return cachedMetadata;
      }
    } catch {
      // Fallback safely below
    }
  }

  const platform = detectBrowserPlatform();
  cachedMetadata = {
    deviceName: platform === 'windows' ? 'KuroTV Windows' : 'KuroTV Linux',
    deviceType: 'desktop',
    platform,
  };
  return cachedMetadata;
}

export function getDeviceName(): string {
  if (cachedMetadata?.deviceName) {
    return cachedMetadata.deviceName;
  }
  const platform = detectBrowserPlatform();
  return platform === 'windows' ? 'KuroTV Windows' : 'KuroTV Linux';
}

export function getDeviceMetadata(): DeviceMetadata {
  if (cachedMetadata) {
    return cachedMetadata;
  }
  const platform = detectBrowserPlatform();
  return {
    deviceName: getDeviceName(),
    deviceType: 'desktop',
    platform,
  };
}

export function resetDeviceMetadataCacheForTesting(): void {
  cachedMetadata = null;
}
