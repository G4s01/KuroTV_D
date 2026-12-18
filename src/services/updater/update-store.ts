import React from 'react';
import type { UpdateCheckResult, UpdateStoreListener } from './types';

/**
 * In-memory observable store sharing the latest OTA update check result
 * between startup modal, TabletNavigationRail badge, and About settings page.
 */
class UpdateStoreImpl {
  private pendingUpdate: UpdateCheckResult | null = null;
  private isDismissedForSession = false;
  private listeners: Set<UpdateStoreListener> = new Set();
  private dismissListeners: Set<(dismissed: boolean) => void> = new Set();

  setPendingUpdate(result: UpdateCheckResult | null): void {
    this.pendingUpdate = result;
    this.notify();
  }

  getPendingUpdate(): UpdateCheckResult | null {
    return this.pendingUpdate;
  }

  clearPendingUpdate(): void {
    this.pendingUpdate = null;
    this.isDismissedForSession = false;
    this.notify();
    this.notifyDismiss();
  }

  setDismissedForSession(dismissed: boolean): void {
    this.isDismissedForSession = dismissed;
    this.notifyDismiss();
  }

  isDismissed(): boolean {
    return this.isDismissedForSession;
  }

  subscribe(listener: UpdateStoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeDismissed(listener: (dismissed: boolean) => void): () => void {
    this.dismissListeners.add(listener);
    return () => {
      this.dismissListeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener(this.pendingUpdate);
      } catch (err) {
        console.warn('[UpdateStore] Listener error:', err);
      }
    }
  }

  private notifyDismiss(): void {
    for (const listener of this.dismissListeners) {
      try {
        listener(this.isDismissedForSession);
      } catch (err) {
        console.warn('[UpdateStore] Dismiss listener error:', err);
      }
    }
  }
}

export const UpdateStore = new UpdateStoreImpl();

export function usePendingUpdate(): UpdateCheckResult | null {
  const [update, setUpdate] = React.useState<UpdateCheckResult | null>(() =>
    UpdateStore.getPendingUpdate()
  );

  React.useEffect(() => {
    setUpdate(UpdateStore.getPendingUpdate());
    return UpdateStore.subscribe((next) => {
      setUpdate(next);
    });
  }, []);

  return update;
}

export function useIsUpdateDismissed(): boolean {
  const [dismissed, setDismissed] = React.useState<boolean>(() => UpdateStore.isDismissed());

  React.useEffect(() => {
    setDismissed(UpdateStore.isDismissed());
    return UpdateStore.subscribeDismissed((next) => {
      setDismissed(next);
    });
  }, []);

  return dismissed;
}
