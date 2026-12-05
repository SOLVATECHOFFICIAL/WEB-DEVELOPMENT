import { useEffect, useState } from 'react';
import { subscribeToRegistrationStatus } from '../services/registrationService';

const REG_STATUS_CACHE_KEY = 'webdev_reg_status_cache_v1';

interface RegistrationStatusState {
  loading: boolean;
  registrationOpen: boolean;
}

function readCachedRegistrationOpen(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(REG_STATUS_CACHE_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
  } catch {
    // Ignore storage errors
  }
  return true;
}

let sharedSnapshot: RegistrationStatusState = {
  loading: false,
  registrationOpen: readCachedRegistrationOpen(),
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
  unsubscribeShared = subscribeToRegistrationStatus((status) => {
    if (!status.resolved) return;
    try {
      window.localStorage.setItem(
        REG_STATUS_CACHE_KEY,
        String(status.registrationOpen)
      );
    } catch {
      // Ignore storage errors
    }
    sharedSnapshot = {
      loading: false,
      registrationOpen: status.registrationOpen,
    };
    notifyAll();
  });
}

function detachSharedSubscriptionIfUnused() {
  if (subscriberCount === 0 && unsubscribeShared) {
    unsubscribeShared();
    unsubscribeShared = null;
  }
}

export function useRegistrationStatus(): {
  loading: boolean;
  registrationOpen: boolean;
} {
  const [state, setState] = useState<RegistrationStatusState>(sharedSnapshot);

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
