import { useEffect, useState } from 'react';
import { subscribeToRegistrationStatus } from '../services/registrationService';

const REG_STATUS_CACHE_KEY = 'webdev_reg_status_cache_v1';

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

export function useRegistrationStatus(): {
  loading: boolean;
  registrationOpen: boolean;
} {
  const [state, setState] = useState<{
    loading: boolean;
    registrationOpen: boolean;
  }>(() => ({
    loading: false,
    registrationOpen: readCachedRegistrationOpen(),
  }));

  useEffect(() => {
    const unsub = subscribeToRegistrationStatus((status) => {
      if (status.resolved) {
        try {
          window.localStorage.setItem(
            REG_STATUS_CACHE_KEY,
            String(status.registrationOpen)
          );
        } catch {
          // Ignore storage errors
        }
        setState({
          loading: false,
          registrationOpen: status.registrationOpen,
        });
      }
    });
    return unsub;
  }, []);

  return state;
}
