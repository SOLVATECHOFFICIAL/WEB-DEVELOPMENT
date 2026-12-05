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
  cacheKey?: string;
  staleTimeMs?: number;
  appendRefreshOnSignal?: boolean;
}

interface SharedSubscriber<TData> {
  onData: (data: TData) => void;
  onError?: (error: Error) => void;
}

interface SharedChannel<TApi = unknown, TData = unknown> {
  uid: string;
  cacheKey: string;
  endpoint: string;
  mapResponse: (payload: TApi) => TData;
  windowEvents: string[];
  focusThrottleMs: number;
  staleTimeMs: number;
  appendRefreshOnSignal: boolean;
  subscribers: Set<SharedSubscriber<TData>>;
  hasData: boolean;
  lastData?: TData;
  lastFetchAt: number;
  inFlight: Promise<void> | null;
  pendingRefresh: boolean;
  pendingForceRefresh: boolean;
  initialRtdbSeen: boolean;
  rtdbUnsub: Unsubscribe | null;
  fallbackUnsub: Unsubscribe | null;
  disposeTimer: number | null;
  activeListenersAttached: boolean;
  handleWindowEvent: () => void;
  handleVisibility: () => void;
  fetchLatest: (forceRefresh?: boolean) => Promise<void>;
  dispose: () => void;
}

const sharedChannels = new Map<string, SharedChannel<unknown, unknown>>();
const DORMANCY_GRACE_MS = 4_000;

function withRefreshQuery(endpoint: string, forceRefresh: boolean): string {
  if (!forceRefresh) return endpoint;
  return endpoint.includes('?') ? `${endpoint}&refresh=1` : `${endpoint}?refresh=1`;
}

export function clearApiSubscriptionCache(): void {
  for (const channel of sharedChannels.values()) {
    channel.dispose();
  }
  sharedChannels.clear();
}

export function emitAppRefreshEvent(eventName: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(eventName));
  }
  for (const channel of sharedChannels.values()) {
    if (channel.windowEvents.includes(eventName)) {
      channel.lastFetchAt = 0;
      if (channel.subscribers.size > 0) {
        void channel.fetchLatest(true);
      } else {
        channel.hasData = false;
      }
    }
  }
}

function createSharedSubscription<TApi, TData>(
  options: ApiSignalSubscriptionOptions<TApi, TData> & { cacheKey: string }
): Unsubscribe {
  const uid = auth?.currentUser?.uid || 'anon';
  const mapKey = `${uid}:${options.cacheKey}`;
  let channel = sharedChannels.get(mapKey) as
    | SharedChannel<TApi, TData>
    | undefined;

  if (!channel) {
    const focusThrottleMs = options.focusThrottleMs ?? 90_000;
    const staleTimeMs = options.staleTimeMs ?? 120_000;
    const appendRefreshOnSignal = options.appendRefreshOnSignal !== false;
    const windowEvents = options.windowEvents ? [...options.windowEvents] : [];

    const newChannel: SharedChannel<TApi, TData> = {
      uid,
      cacheKey: options.cacheKey,
      endpoint: options.endpoint,
      mapResponse: options.mapResponse,
      windowEvents,
      focusThrottleMs,
      staleTimeMs,
      appendRefreshOnSignal,
      subscribers: new Set(),
      hasData: false,
      lastData: undefined,
      lastFetchAt: 0,
      inFlight: null,
      pendingRefresh: false,
      pendingForceRefresh: false,
      initialRtdbSeen: false,
      rtdbUnsub: null,
      fallbackUnsub: null,
      disposeTimer: null,
      activeListenersAttached: false,
      handleWindowEvent: () => {
        newChannel.lastFetchAt = 0;
        void newChannel.fetchLatest(true);
      },
      handleVisibility: () => {
        if (
          typeof document !== 'undefined' &&
          document.visibilityState === 'visible' &&
          Date.now() - newChannel.lastFetchAt >= newChannel.focusThrottleMs
        ) {
          void newChannel.fetchLatest(false);
        }
      },
      fetchLatest: async (forceRefresh = false) => {
        if (newChannel.fallbackUnsub) return;

        if (newChannel.inFlight) {
          newChannel.pendingRefresh = true;
          if (forceRefresh) {
            newChannel.pendingForceRefresh = true;
          }
          return;
        }

        const run = async () => {
          try {
            const user = auth?.currentUser;
            if (!user) {
              newChannel.rtdbUnsub?.();
              newChannel.rtdbUnsub = null;
              if (!newChannel.fallbackUnsub) {
                newChannel.fallbackUnsub = options.createFirestoreFallback();
              }
              return;
            }

            const idToken = await user.getIdToken();
            const targetUrl = withRefreshQuery(
              newChannel.endpoint,
              forceRefresh && newChannel.appendRefreshOnSignal
            );
            const response = await fetch(targetUrl, {
              method: 'GET',
              headers: {
                Authorization: `Bearer ${idToken}`,
              },
              cache: 'no-store',
            });

            const parsed = await parseApiResponse<TApi>(response);
            if (parsed.ok && parsed.data) {
              const mapped = newChannel.mapResponse(parsed.data);
              newChannel.hasData = true;
              newChannel.lastData = mapped;
              newChannel.lastFetchAt = Date.now();
              for (const sub of newChannel.subscribers) {
                sub.onData(mapped);
              }
              return;
            }

            if (
              parsed.code === 'ADMIN_NOT_CONFIGURED' ||
              parsed.code === 'API_UNAVAILABLE'
            ) {
              newChannel.rtdbUnsub?.();
              newChannel.rtdbUnsub = null;
              if (!newChannel.fallbackUnsub) {
                newChannel.fallbackUnsub = options.createFirestoreFallback();
              }
              return;
            }

            if (
              response.status >= 400 &&
              response.status !== 401 &&
              response.status !== 403
            ) {
              const err = new Error(
                parsed.error || 'Failed to load programme data.'
              );
              for (const sub of newChannel.subscribers) {
                sub.onError?.(err);
              }
            }
          } catch (err) {
            const errorObj =
              err instanceof Error ? err : new Error('Network request failed.');
            for (const sub of newChannel.subscribers) {
              sub.onError?.(errorObj);
            }
          }
        };

        newChannel.inFlight = run().finally(() => {
          newChannel.inFlight = null;
          if (newChannel.pendingRefresh && !newChannel.fallbackUnsub) {
            const nextForce = newChannel.pendingForceRefresh;
            newChannel.pendingRefresh = false;
            newChannel.pendingForceRefresh = false;
            void newChannel.fetchLatest(nextForce);
          }
        });

        await newChannel.inFlight;
      },
      dispose: () => {
        if (newChannel.disposeTimer !== null && typeof window !== 'undefined') {
          window.clearTimeout(newChannel.disposeTimer);
          newChannel.disposeTimer = null;
        }
        if (newChannel.rtdbUnsub) {
          newChannel.rtdbUnsub();
          newChannel.rtdbUnsub = null;
        }
        if (newChannel.fallbackUnsub) {
          newChannel.fallbackUnsub();
          newChannel.fallbackUnsub = null;
        }
        if (newChannel.activeListenersAttached) {
          if (typeof window !== 'undefined') {
            for (const evt of newChannel.windowEvents) {
              window.removeEventListener(evt, newChannel.handleWindowEvent);
            }
          }
          if (typeof document !== 'undefined') {
            document.removeEventListener(
              'visibilitychange',
              newChannel.handleVisibility
            );
          }
          newChannel.activeListenersAttached = false;
        }
        newChannel.initialRtdbSeen = false;
      },
    };

    channel = newChannel;
    sharedChannels.set(mapKey, newChannel as SharedChannel<unknown, unknown>);
  } else {
    channel.mapResponse = options.mapResponse;
  }

  if (channel.disposeTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(channel.disposeTimer);
    channel.disposeTimer = null;
  }

  const subscriber: SharedSubscriber<TData> = {
    onData: options.onData,
    onError: options.onError,
  };
  channel.subscribers.add(subscriber);

  if (!channel.activeListenersAttached) {
    channel.activeListenersAttached = true;
    if (typeof window !== 'undefined') {
      for (const evt of channel.windowEvents) {
        window.addEventListener(evt, channel.handleWindowEvent);
      }
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', channel.handleVisibility);
    }
    if (options.subscribeRtdbSignal && !channel.rtdbUnsub && !channel.fallbackUnsub) {
      channel.initialRtdbSeen = false;
      const activeChannel = channel;
      activeChannel.rtdbUnsub = options.subscribeRtdbSignal(() => {
        if (!activeChannel.initialRtdbSeen) {
          activeChannel.initialRtdbSeen = true;
          return;
        }
        activeChannel.lastFetchAt = 0;
        void activeChannel.fetchLatest(true);
      });
    }
  }

  if (channel.hasData) {
    options.onData(channel.lastData as TData);
  }

  const age = Date.now() - channel.lastFetchAt;
  if (!channel.hasData || age >= channel.staleTimeMs) {
    void channel.fetchLatest(false);
  }

  return () => {
    channel.subscribers.delete(subscriber);
    if (channel.subscribers.size === 0 && typeof window !== 'undefined') {
      if (channel.disposeTimer !== null) {
        window.clearTimeout(channel.disposeTimer);
      }
      channel.disposeTimer = window.setTimeout(() => {
        if (channel.subscribers.size === 0) {
          channel.dispose();
        }
      }, DORMANCY_GRACE_MS);
    }
  };
}

export function createApiSignalSubscription<TApi, TData>(
  options: ApiSignalSubscriptionOptions<TApi, TData>
): Unsubscribe {
  if (options.cacheKey) {
    return createSharedSubscription({
      ...options,
      cacheKey: options.cacheKey,
    });
  }

  let disposed = false;
  let fallbackUnsub: Unsubscribe | null = null;
  let rtdbUnsub: Unsubscribe | null = null;
  let inFlight: Promise<void> | null = null;
  let pendingRefresh = false;
  let pendingForce = false;
  let lastFetchAt = 0;
  let initialRtdbSeen = false;
  const focusThrottleMs = options.focusThrottleMs ?? 90_000;
  const appendRefreshOnSignal = options.appendRefreshOnSignal !== false;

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

  const fetchLatest = async (forceRefresh = false) => {
    if (disposed || fallbackUnsub) return;

    if (inFlight) {
      pendingRefresh = true;
      if (forceRefresh) {
        pendingForce = true;
      }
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
        const response = await fetch(
          withRefreshQuery(
            options.endpoint,
            forceRefresh && appendRefreshOnSignal
          ),
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${idToken}`,
            },
            cache: 'no-store',
          }
        );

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

        if (
          response.status >= 400 &&
          response.status !== 401 &&
          response.status !== 403
        ) {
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
        const nextForce = pendingForce;
        pendingRefresh = false;
        pendingForce = false;
        void fetchLatest(nextForce);
      }
    });

    await inFlight;
  };

  const handleWindowEvent = () => {
    void fetchLatest(true);
  };

  const handleVisibility = () => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      Date.now() - lastFetchAt >= focusThrottleMs
    ) {
      void fetchLatest(false);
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
      void fetchLatest(true);
    });
  }

  void fetchLatest(false);

  return () => {
    disposed = true;
    stopApiListeners();
    if (fallbackUnsub) {
      fallbackUnsub();
      fallbackUnsub = null;
    }
  };
}
