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

let sharedSnapshot: MaintenanceModeState = {
  loading: true,
  maintenanceMode: false,
};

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
