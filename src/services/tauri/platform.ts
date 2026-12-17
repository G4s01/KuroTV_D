export interface RuntimePlatformInfo {
  os: string;
  arch: string;
  deviceType: string;
  appVersion: string;
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__)
  );
}

export async function getRuntimePlatformInfo(): Promise<RuntimePlatformInfo> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<RuntimePlatformInfo>('get_runtime_platform');
    } catch {
      // Fallback to browser detection if command fails
    }
  }

  return {
    os: typeof navigator !== 'undefined' && /Win/i.test(navigator.platform) ? 'windows' : 'linux',
    arch: 'x86_64',
    deviceType: 'desktop',
    appVersion: '0.1.0',
  };
}

export async function openExternalUrl(rawUrl: string): Promise<boolean> {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  try {
    const parsed = new URL(trimmed);
    if (!['https:', 'http:'].includes(parsed.protocol.toLowerCase())) {
      return false;
    }
  } catch {
    return false;
  }

  if (isTauriRuntime()) {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(trimmed);
      return true;
    } catch {
      // Fallback to browser open if opener fails
    }
  }

  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(trimmed, '_blank', 'noopener,noreferrer');
    return true;
  }

  return false;
}
