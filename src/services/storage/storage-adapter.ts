import { isTauriRuntime } from '@/services/tauri/platform';

export type StoragePrimitive = string | number | boolean;

export interface StorageAdapter {
  getString(key: string): string | undefined;
  set(key: string, value: StoragePrimitive): void;
  getNumber(key: string): number | undefined;
  getBoolean(key: string): boolean | undefined;
  remove(key: string): void;
  clearAll(): void;
  getAllKeys(): string[];
  contains(key: string): boolean;
}

const BROWSER_SNAPSHOT_KEY = 'kuro.kv.snapshot';

function isPrimitive(val: unknown): val is StoragePrimitive {
  return (
    typeof val === 'string' ||
    (typeof val === 'number' && Number.isFinite(val)) ||
    typeof val === 'boolean'
  );
}

class DesktopBridgeStorage implements StorageAdapter {
  private map = new Map<string, StoragePrimitive>();
  private pendingWrites = new Set<Promise<unknown>>();
  private writeQueue: Promise<void> = Promise.resolve();
  private hydrated = false;

  getString(key: string): string | undefined {
    const val = this.map.get(key);
    return typeof val === 'string' ? val : undefined;
  }

  getNumber(key: string): number | undefined {
    const val = this.map.get(key);
    return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
  }

  getBoolean(key: string): boolean | undefined {
    const val = this.map.get(key);
    return typeof val === 'boolean' ? val : undefined;
  }

  contains(key: string): boolean {
    return this.map.has(key);
  }

  getAllKeys(): string[] {
    return Array.from(this.map.keys());
  }

  set(key: string, value: StoragePrimitive): void {
    if (!key) return;
    this.map.set(key, value);
    this.enqueueTauriOp(async () => {
      if (isTauriRuntime()) {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('storage_set', { key, value });
      } else {
        this.persistBrowserSnapshot();
      }
    });
  }

  remove(key: string): void {
    if (!this.map.has(key)) return;
    this.map.delete(key);
    this.enqueueTauriOp(async () => {
      if (isTauriRuntime()) {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('storage_remove', { key });
      } else {
        this.persistBrowserSnapshot();
      }
    });
  }

  clearAll(): void {
    this.map.clear();
    this.enqueueTauriOp(async () => {
      if (isTauriRuntime()) {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('storage_clear_all');
      } else {
        this.persistBrowserSnapshot();
      }
    });
  }

  private enqueueTauriOp(task: () => Promise<void>): void {
    const p = this.writeQueue
      .then(() => task())
      .catch((err) => {
        console.warn('[StorageAdapter] Write-through failed:', err);
      })
      .finally(() => {
        this.pendingWrites.delete(p);
      });
    this.writeQueue = p;
    this.pendingWrites.add(p);
  }

  private persistBrowserSnapshot(): void {
    try {
      if (typeof window !== 'undefined' && typeof window.localStorage?.setItem === 'function') {
        const obj: Record<string, StoragePrimitive> = {};
        for (const [k, v] of this.map.entries()) {
          obj[k] = v;
        }
        window.localStorage.setItem(BROWSER_SNAPSHOT_KEY, JSON.stringify(obj));
      }
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }

  private loadBrowserSnapshot(): void {
    try {
      if (typeof window !== 'undefined' && typeof window.localStorage?.getItem === 'function') {
        const raw = window.localStorage.getItem(BROWSER_SNAPSHOT_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [k, v] of Object.entries(parsed)) {
            if (isPrimitive(v)) {
              this.map.set(k, v);
            }
          }
        }
      }
    } catch {
      // Ignore corrupted localStorage snapshots
    }
  }

  async hydrate(): Promise<void> {
    if (this.hydrated) return;

    if (isTauriRuntime()) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const entries = await invoke<Record<string, unknown>>('storage_get_all');
        this.map.clear();
        if (entries && typeof entries === 'object') {
          for (const [k, v] of Object.entries(entries)) {
            if (isPrimitive(v)) {
              this.map.set(k, v);
            }
          }
        }
        this.hydrated = true;
        return;
      } catch (err) {
        console.warn('[StorageAdapter] Failed to hydrate from Rust storage:', err);
      }
    }

    this.loadBrowserSnapshot();
    this.hydrated = true;
  }

  async flush(): Promise<void> {
    while (this.pendingWrites.size > 0) {
      await Promise.allSettled(Array.from(this.pendingWrites));
    }
  }

  resetForTesting(): void {
    this.map.clear();
    this.hydrated = false;
  }
}

export const desktopStorageAdapter = new DesktopBridgeStorage();
export const storage: StorageAdapter = desktopStorageAdapter;

export async function initStorageBridge(): Promise<void> {
  await desktopStorageAdapter.hydrate();
}

export async function flushStorageBridge(): Promise<void> {
  await desktopStorageAdapter.flush();
}
