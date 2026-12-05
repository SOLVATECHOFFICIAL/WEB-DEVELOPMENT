import type { Unsubscribe } from 'firebase/firestore';
import { auth } from '../lib/firebase';
import { parseApiResponse } from '../utils/apiResponse';

export interface ApiSignalSubscriptionOptions<TApi, TData> {
  endpoint: string;
  mapResponse: (payload: TApi) => TData;
  onData: (data: TData) => void;
  onError?: (error: Error) => void;
  windowEvents?: string[];
  subscribeRtdbSignal?: (onTrigger: () => void) => Unsubscribe;
  createFirestoreFallback: () => Unsubscribe;
  focusThrottleMs?: number;
}

export function emitAppRefreshEvent(eventName: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(eventName));
}

export function createApiSignalSubscription<TApi, TData>(
  options: ApiSignalSubscriptionOptions<TApi, TData>
): Unsubscribe {
  let disposed = false;
  let fallbackUnsub: Unsubscribe | null = null;
  let rtdbUnsub: Unsubscribe | null = null;
  let inFlight: Promise<void> | null = null;
  let pendingRefresh = false;
  let lastFetchAt = 0;
  let initialRtdbSeen = false;
  const focusThrottleMs = options.focusThrottleMs ?? 45_000;

  const stopApiListeners = () => {
    if (rtdbUnsub) {
      rtdbUnsub();
      rtdbUnsub = null;
    }
    if (typeof window !== 'undefined' && options.windowEvents) {
      for (const evt of options.windowEvents) {
        window.removeEventListener(evt, handleWindowEvent);
      }
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
  };

  const fetchLatest = async () => {
    if (disposed || fallbackUnsub) return;

    if (inFlight) {
      pendingRefresh = true;
      return;
    }

    const run = async () => {
      try {
        const user = auth?.currentUser;
        if (!user) {
          stopApiListeners();
          fallbackUnsub = options.createFirestoreFallback();
          return;
        }

        const idToken = await user.getIdToken();
        const response = await fetch(options.endpoint, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
          cache: 'no-store',
        });

        const parsed = await parseApiResponse<TApi>(response);
        if (disposed) return;

        if (parsed.ok && parsed.data) {
          lastFetchAt = Date.now();
          options.onData(options.mapResponse(parsed.data));
          return;
        }

        if (
          parsed.code === 'ADMIN_NOT_CONFIGURED' ||
          parsed.code === 'API_UNAVAILABLE'
        ) {
          stopApiListeners();
          fallbackUnsub = options.createFirestoreFallback();
          return;
        }

        if (response.status >= 400 && response.status !== 401 && response.status !== 403) {
          options.onError?.(
            new Error(parsed.error || 'Failed to load programme data.')
          );
        }
      } catch (err) {
        if (!disposed) {
          options.onError?.(
            err instanceof Error ? err : new Error('Network request failed.')
          );
        }
      }
    };

    inFlight = run().finally(() => {
      inFlight = null;
      if (pendingRefresh && !disposed && !fallbackUnsub) {
        pendingRefresh = false;
        void fetchLatest();
      }
    });

    await inFlight;
  };

  const handleWindowEvent = () => {
    void fetchLatest();
  };

  const handleVisibility = () => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      Date.now() - lastFetchAt >= focusThrottleMs
    ) {
      void fetchLatest();
    }
  };

  if (typeof window !== 'undefined' && options.windowEvents) {
    for (const evt of options.windowEvents) {
      window.addEventListener(evt, handleWindowEvent);
    }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }

  if (options.subscribeRtdbSignal) {
    rtdbUnsub = options.subscribeRtdbSignal(() => {
      if (!initialRtdbSeen) {
        initialRtdbSeen = true;
        return;
      }
      void fetchLatest();
    });
  }

  void fetchLatest();

  return () => {
    disposed = true;
    stopApiListeners();
    if (fallbackUnsub) {
      fallbackUnsub();
      fallbackUnsub = null;
    }
  };
}
