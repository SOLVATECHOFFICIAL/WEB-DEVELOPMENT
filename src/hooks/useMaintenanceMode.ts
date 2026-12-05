import { useEffect, useState } from 'react';
import {
  subscribeToMaintenanceStatus,
  type MaintenanceStatusSnapshot,
} from '../services/registrationService';

export interface MaintenanceModeState {
  loading: boolean;
  maintenanceMode: boolean;
  updatedAt?: string;
  updatedByEmail?: string;
}

const MAINTENANCE_CACHE_KEY = 'webdev_maintenance_cache_v1';

function readCachedMaintenanceState(): MaintenanceModeState {
  if (typeof window === 'undefined') {
    return { loading: false, maintenanceMode: false };
  }
  try {
    const raw = window.localStorage.getItem(MAINTENANCE_CACHE_KEY);
    if (!raw) return { loading: false, maintenanceMode: false };
    const parsed = JSON.parse(raw) as Partial<MaintenanceModeState>;
    return {
      loading: false,
      maintenanceMode: parsed.maintenanceMode === true,
      updatedAt:
        typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
      updatedByEmail:
        typeof parsed.updatedByEmail === 'string'
          ? parsed.updatedByEmail
          : undefined,
    };
  } catch {
    return { loading: false, maintenanceMode: false };
  }
}

function writeCachedMaintenanceState(state: MaintenanceModeState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      MAINTENANCE_CACHE_KEY,
      JSON.stringify({
        maintenanceMode: state.maintenanceMode,
        updatedAt: state.updatedAt,
        updatedByEmail: state.updatedByEmail,
      })
    );
  } catch {
    // Ignore storage errors
  }
}

let sharedSnapshot: MaintenanceModeState = readCachedMaintenanceState();

let subscriberCount = 0;
let unsubscribeShared: (() => void) | null = null;
const listeners = new Set<() => void>();

function notifyAll() {
  for (const listener of listeners) {
    listener();
  }
}

function attachSharedSubscription() {
  if (unsubscribeShared) return;
  unsubscribeShared = subscribeToMaintenanceStatus(
    (status: MaintenanceStatusSnapshot) => {
      if (!status.resolved) return;
      sharedSnapshot = {
        loading: false,
        maintenanceMode: status.maintenanceMode,
        updatedAt: status.updatedAt,
        updatedByEmail: status.updatedByEmail,
      };
      writeCachedMaintenanceState(sharedSnapshot);
      notifyAll();
    }
  );
}

function detachSharedSubscriptionIfUnused() {
  if (subscriberCount === 0 && unsubscribeShared) {
    unsubscribeShared();
    unsubscribeShared = null;
  }
}

export function useMaintenanceMode(): MaintenanceModeState {
  const [state, setState] = useState<MaintenanceModeState>(sharedSnapshot);

  useEffect(() => {
    const sync = () => setState(sharedSnapshot);
    listeners.add(sync);
    subscriberCount += 1;
    attachSharedSubscription();
    sync();

    return () => {
      listeners.delete(sync);
      subscriberCount = Math.max(0, subscriberCount - 1);
      detachSharedSubscriptionIfUnused();
    };
  }, []);

  return state;
}
