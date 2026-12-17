import type { DeviceItem } from '@/services/sync';

export type DevicePlatformKey = 'mobile' | 'tv' | 'desktop' | 'web' | string;

export interface PlatformGroup {
  key: DevicePlatformKey;
  label: string;
  priority: number;
  devices: DeviceItem[];
}

export interface ProfileDeviceGroup {
  profileId: string;
  profileName: string;
  isActiveProfile: boolean;
  isUnknownProfile: boolean;
  totalCount: number;
  activeCount: number;
  revokedCount: number;
  platforms: PlatformGroup[];
}

export interface DeviceSummaryCounts {
  activeTotal: number;
  revokedTotal: number;
  activeWeb: number;
  profileCount: number;
}

export interface GroupDevicesOptions {
  activeProfileId?: string;
  activeProfileName?: string;
  currentDeviceId?: string;
}

export function normalizeTimestampMs(
  timestamp: number | null | undefined
): number {
  if (!timestamp || timestamp <= 0) return 0;
  return timestamp > 10_000_000_000 ? timestamp : timestamp * 1000;
}

export function formatDeviceTimestamp(
  timestamp: number | null | undefined
): string {
  const ms = normalizeTimestampMs(timestamp);
  if (!ms) return 'MAI';
  const date = new Date(ms);
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  const timeStr = date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  if (isToday) {
    return `OGGI ALLE ${timeStr}`;
  }
  const dateStr = date.toLocaleDateString([], {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  });
  return `${dateStr} • ${timeStr}`;
}

export function isDeviceRevoked(device: DeviceItem): boolean {
  return device.revoked_at !== null && device.revoked_at !== undefined;
}

export function isCurrentSyncDevice(
  device: DeviceItem,
  currentDeviceId?: string
): boolean {
  const normalizedCurrent = (currentDeviceId || '').trim();
  return Boolean(
    device.is_current || (normalizedCurrent && device.id === normalizedCurrent)
  );
}

export function getOtherActiveDevices(
  devices: DeviceItem[],
  currentDeviceId?: string
): DeviceItem[] {
  return devices.filter(
    (device) =>
      !isDeviceRevoked(device) && !isCurrentSyncDevice(device, currentDeviceId)
  );
}

export function getDeviceTypeLabel(deviceType: string): string {
  const normalized = (deviceType || '').trim().toLowerCase();
  if (normalized === 'desktop') return 'DESKTOP';
  if (normalized === 'web') return 'WEB';
  if (normalized === 'tv') return 'TV';
  if (normalized === 'mobile') return 'MOBILE';
  return (normalized || 'ALTRO').toUpperCase();
}

export function formatDevicePlatformDetail(
  platform: string | null | undefined
): string {
  const clean = (platform || '').trim();
  if (!clean) return 'SCONOSCIUTA';
  return clean.replace(/[-_]+/g, ' ').toUpperCase();
}

export function resolveDevicePlatformGroup(device: DeviceItem): {
  key: DevicePlatformKey;
  label: string;
  priority: number;
} {
  const typeNormalized = (device.device_type || '').trim().toLowerCase();
  if (typeNormalized === 'mobile') {
    return { key: 'mobile', label: 'MOBILE', priority: 0 };
  }
  if (typeNormalized === 'tv') {
    return { key: 'tv', label: 'TV', priority: 1 };
  }
  if (typeNormalized === 'desktop') {
    return { key: 'desktop', label: 'DESKTOP (KUROTV_D)', priority: 2 };
  }
  if (typeNormalized === 'web') {
    return { key: 'web', label: 'WEB', priority: 3 };
  }

  const platformNormalized = (device.platform || '').trim().toLowerCase();
  const fallbackKey = typeNormalized || platformNormalized || 'other';
  const fallbackLabel =
    fallbackKey === 'other' ? 'ALTRO' : formatDevicePlatformDetail(fallbackKey);

  return {
    key: fallbackKey,
    label: fallbackLabel,
    priority: 4,
  };
}

function compareAlphabetical(a: string, b: string): number {
  try {
    return a.localeCompare(b, 'it', { sensitivity: 'base', numeric: true });
  } catch {
    return a.toLowerCase().localeCompare(b.toLowerCase());
  }
}

function compareDevicesInPlatform(a: DeviceItem, b: DeviceItem): number {
  const aRevoked = isDeviceRevoked(a);
  const bRevoked = isDeviceRevoked(b);
  if (aRevoked !== bRevoked) {
    return aRevoked ? 1 : -1;
  }

  const nameA = (a.name || '').trim() || 'DISPOSITIVO SENZA NOME';
  const nameB = (b.name || '').trim() || 'DISPOSITIVO SENZA NOME';
  const nameDiff = compareAlphabetical(nameA, nameB);
  if (nameDiff !== 0) return nameDiff;

  const tsA = normalizeTimestampMs(a.last_seen_at || a.created_at);
  const tsB = normalizeTimestampMs(b.last_seen_at || b.created_at);
  if (tsA !== tsB) return tsB - tsA;

  return compareAlphabetical(a.id || '', b.id || '');
}

export function groupAndSortDevices(
  devices: DeviceItem[],
  options: GroupDevicesOptions = {}
): ProfileDeviceGroup[] {
  const activeProfileId = (options.activeProfileId || '').trim();
  const activeProfileName = (options.activeProfileName || '').trim();
  const currentDeviceId = (options.currentDeviceId || '').trim();

  const profileBuckets = new Map<
    string,
    {
      profileId: string;
      profileName: string;
      isUnknownProfile: boolean;
      devices: DeviceItem[];
    }
  >();

  for (const device of devices) {
    const rawProfileId = (device.profile_id || '').trim();
    const profileId = rawProfileId || 'unknown';
    const isUnknown = !rawProfileId;

    const existing = profileBuckets.get(profileId);
    const candidateName = (device.profile_name || '').trim();

    if (existing) {
      existing.devices.push(device);
      if (
        (!existing.profileName || existing.profileName === existing.profileId) &&
        candidateName
      ) {
        existing.profileName = candidateName;
      }
    } else {
      const resolvedName =
        candidateName ||
        (activeProfileId && profileId === activeProfileId && activeProfileName
          ? activeProfileName
          : '') ||
        (isUnknown ? 'PROFILO SCONOSCIUTO' : profileId);

      profileBuckets.set(profileId, {
        profileId,
        profileName: resolvedName,
        isUnknownProfile: isUnknown,
        devices: [device],
      });
    }
  }

  const profileGroups: ProfileDeviceGroup[] = [];

  for (const bucket of profileBuckets.values()) {
    const isActiveProfile = Boolean(
      (activeProfileId && bucket.profileId === activeProfileId) ||
        bucket.devices.some((d) => isCurrentSyncDevice(d, currentDeviceId))
    );

    const platformMap = new Map<string, PlatformGroup>();
    let activeCount = 0;
    let revokedCount = 0;

    for (const device of bucket.devices) {
      if (isDeviceRevoked(device)) revokedCount += 1;
      else activeCount += 1;

      const meta = resolveDevicePlatformGroup(device);
      const existingPlatform = platformMap.get(meta.key);
      if (existingPlatform) {
        existingPlatform.devices.push(device);
      } else {
        platformMap.set(meta.key, {
          key: meta.key,
          label: meta.label,
          priority: meta.priority,
          devices: [device],
        });
      }
    }

    const sortedPlatforms = Array.from(platformMap.values())
      .map((pg) => ({
        ...pg,
        devices: [...pg.devices].sort(compareDevicesInPlatform),
      }))
      .sort((a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        return compareAlphabetical(a.label, b.label);
      });

    profileGroups.push({
      profileId: bucket.profileId,
      profileName: bucket.profileName,
      isActiveProfile,
      isUnknownProfile: bucket.isUnknownProfile,
      totalCount: bucket.devices.length,
      activeCount,
      revokedCount,
      platforms: sortedPlatforms,
    });
  }

  profileGroups.sort((a, b) => {
    if (a.isActiveProfile !== b.isActiveProfile) {
      return a.isActiveProfile ? -1 : 1;
    }
    if (a.isUnknownProfile !== b.isUnknownProfile) {
      return a.isUnknownProfile ? 1 : -1;
    }
    const nameDiff = compareAlphabetical(a.profileName, b.profileName);
    if (nameDiff !== 0) return nameDiff;
    return compareAlphabetical(a.profileId, b.profileId);
  });

  return profileGroups;
}

export function computeDeviceSummaryCounts(
  devices: DeviceItem[],
  profileCount: number
): DeviceSummaryCounts {
  let activeTotal = 0;
  let revokedTotal = 0;
  let activeWeb = 0;

  for (const device of devices) {
    if (isDeviceRevoked(device)) {
      revokedTotal += 1;
    } else {
      activeTotal += 1;
      if ((device.device_type || '').trim().toLowerCase() === 'web') {
        activeWeb += 1;
      }
    }
  }

  return { activeTotal, revokedTotal, activeWeb, profileCount };
}
