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
  requestTimeoutMs?: number;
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
  requestTimeoutMs: number;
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
  retryTimer: number | null;
  retryAttempts: number;
  activeListenersAttached: boolean;
  handleWindowEvent: () => void;
  handleVisibility: () => void;
  fetchLatest: (forceRefresh?: boolean) => Promise<void>;
  dispose: () => void;
}

const sharedChannels = new Map<string, SharedChannel<unknown, unknown>>();
const DORMANCY_GRACE_MS = 4_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 12_000;
const MAX_TRANSIENT_RETRIES = 2;

function withRefreshQuery(endpoint: string, forceRefresh: boolean): string {
  if (!forceRefresh) return endpoint;
  return endpoint.includes('?') ? `${endpoint}&refresh=1` : `${endpoint}?refresh=1`;
}

async function fetchApiWithTimeout(
  targetUrl: string,
  idToken: string,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer =
    typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(targetUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out while loading data from the server.', {
        cause: err,
      });
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Request timed out while loading data from the server.', {
        cause: err,
      });
    }
    throw err;
  } finally {
    if (typeof window !== 'undefined') {
      window.clearTimeout(timer);
    } else {
      clearTimeout(timer);
    }
  }
}

export function clearApiSubscriptionCache(): void {
  for (const channel of sharedChannels.values()) {
    channel.dispose();
  }
  sharedChannels.clear();
}

export async function forceRefreshApiChannels(
  cacheKeys?: string[]
): Promise<void> {
  const filterSet =
    cacheKeys && cacheKeys.length > 0 ? new Set(cacheKeys) : null;
  const tasks: Array<Promise<void>> = [];
  for (const channel of sharedChannels.values()) {
    if (filterSet && !filterSet.has(channel.cacheKey)) continue;
    channel.lastFetchAt = 0;
    channel.retryAttempts = 0;
    if (channel.subscribers.size > 0) {
      tasks.push(channel.fetchLatest(true));
    } else {
      channel.hasData = false;
    }
  }
  await Promise.all(tasks);
}

export function emitAppRefreshEvent(eventName: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(eventName));
  }
  for (const channel of sharedChannels.values()) {
    if (channel.windowEvents.includes(eventName)) {
      channel.lastFetchAt = 0;
      channel.retryAttempts = 0;
      if (channel.subscribers.size > 0) {
        void channel.fetchLatest(false);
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
    const focusThrottleMs = options.focusThrottleMs ?? 15_000;
    const staleTimeMs = options.staleTimeMs ?? 30_000;
    const appendRefreshOnSignal = options.appendRefreshOnSignal !== false;
    const requestTimeoutMs =
      options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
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
      requestTimeoutMs,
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
      retryTimer: null,
      retryAttempts: 0,
      activeListenersAttached: false,
      handleWindowEvent: () => {
        newChannel.lastFetchAt = 0;
        void newChannel.fetchLatest(false);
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

        if (newChannel.retryTimer !== null && typeof window !== 'undefined') {
          window.clearTimeout(newChannel.retryTimer);
          newChannel.retryTimer = null;
        }

        const scheduleTransientRetry = (err: Error, elapsedMs: number) => {
          const canRetry =
            typeof window !== 'undefined' &&
            newChannel.subscribers.size > 0 &&
            !newChannel.hasData &&
            newChannel.retryAttempts < MAX_TRANSIENT_RETRIES;

          if (canRetry && elapsedMs < 4_500) {
            const delayMs = 1_400 * (newChannel.retryAttempts + 1);
            newChannel.retryAttempts += 1;
            newChannel.retryTimer = window.setTimeout(() => {
              newChannel.retryTimer = null;
              if (newChannel.subscribers.size > 0 && !newChannel.fallbackUnsub) {
                void newChannel.fetchLatest(false);
              }
            }, delayMs);
            return;
          }

          for (const sub of newChannel.subscribers) {
            sub.onError?.(err);
          }

          if (canRetry) {
            newChannel.retryAttempts += 1;
            newChannel.retryTimer = window.setTimeout(() => {
              newChannel.retryTimer = null;
              if (newChannel.subscribers.size > 0 && !newChannel.fallbackUnsub) {
                void newChannel.fetchLatest(false);
              }
            }, 4_000);
          }
        };

        const run = async () => {
          const startedAt = Date.now();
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

            let idToken = await user.getIdToken();
            const targetUrl = withRefreshQuery(
              newChannel.endpoint,
              forceRefresh && newChannel.appendRefreshOnSignal
            );
            let response = await fetchApiWithTimeout(
              targetUrl,
              idToken,
              newChannel.requestTimeoutMs
            );

            if (response.status === 401) {
              idToken = await user.getIdToken(true);
              response = await fetchApiWithTimeout(
                targetUrl,
                idToken,
                newChannel.requestTimeoutMs
              );
            }

            const parsed = await parseApiResponse<TApi>(response);
            if (parsed.ok && parsed.data) {
              const mapped = newChannel.mapResponse(parsed.data);
              newChannel.hasData = true;
              newChannel.lastData = mapped;
              newChannel.lastFetchAt = Date.now();
              newChannel.retryAttempts = 0;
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

            if (response.status >= 500) {
              scheduleTransientRetry(
                new Error(parsed.error || 'Failed to load programme data.'),
                Date.now() - startedAt
              );
              return;
            }

            if (response.status >= 400) {
              const err = new Error(
                parsed.error ||
                  (response.status === 401 || response.status === 403
                    ? 'Session authorization expired or is still syncing. Tap Retry or refresh the page.'
                    : 'Failed to load programme data.')
              );
              for (const sub of newChannel.subscribers) {
                sub.onError?.(err);
              }
            }
          } catch (err) {
            const errorObj =
              err instanceof Error ? err : new Error('Network request failed.');
            scheduleTransientRetry(errorObj, Date.now() - startedAt);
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
        if (newChannel.retryTimer !== null && typeof window !== 'undefined') {
          window.clearTimeout(newChannel.retryTimer);
          newChannel.retryTimer = null;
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
    channel.appendRefreshOnSignal = options.appendRefreshOnSignal !== false;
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
        void activeChannel.fetchLatest(false);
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
  let retryTimer: number | null = null;
  let retryAttempts = 0;
  let hasData = false;
  let pendingRefresh = false;
  let pendingForce = false;
  let lastFetchAt = 0;
  let initialRtdbSeen = false;
  const focusThrottleMs = options.focusThrottleMs ?? 15_000;
  const appendRefreshOnSignal = options.appendRefreshOnSignal !== false;
  const requestTimeoutMs =
    options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

  const stopApiListeners = () => {
    if (retryTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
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

    if (retryTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }

    const handleTransientError = (err: Error, elapsedMs: number) => {
      if (disposed) return;
      const canRetry =
        typeof window !== 'undefined' &&
        !hasData &&
        retryAttempts < MAX_TRANSIENT_RETRIES;

      if (canRetry && elapsedMs < 4_500) {
        const delayMs = 1_400 * (retryAttempts + 1);
        retryAttempts += 1;
        retryTimer = window.setTimeout(() => {
          retryTimer = null;
          if (!disposed && !fallbackUnsub) {
            void fetchLatest(false);
          }
        }, delayMs);
        return;
      }

      options.onError?.(err);

      if (canRetry) {
        retryAttempts += 1;
        retryTimer = window.setTimeout(() => {
          retryTimer = null;
          if (!disposed && !fallbackUnsub) {
            void fetchLatest(false);
          }
        }, 4_000);
      }
    };

    const run = async () => {
      const startedAt = Date.now();
      try {
        const user = auth?.currentUser;
        if (!user) {
          stopApiListeners();
          fallbackUnsub = options.createFirestoreFallback();
          return;
        }

        let idToken = await user.getIdToken();
        const targetUrl = withRefreshQuery(
          options.endpoint,
          forceRefresh && appendRefreshOnSignal
        );
        let response = await fetchApiWithTimeout(
          targetUrl,
          idToken,
          requestTimeoutMs
        );

        if (response.status === 401 && !disposed) {
          idToken = await user.getIdToken(true);
          response = await fetchApiWithTimeout(
            targetUrl,
            idToken,
            requestTimeoutMs
          );
        }

        const parsed = await parseApiResponse<TApi>(response);
        if (disposed) return;

        if (parsed.ok && parsed.data) {
          hasData = true;
          retryAttempts = 0;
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

        if (response.status >= 500) {
          handleTransientError(
            new Error(parsed.error || 'Failed to load programme data.'),
            Date.now() - startedAt
          );
          return;
        }

        if (response.status >= 400) {
          options.onError?.(
            new Error(
              parsed.error ||
                (response.status === 401 || response.status === 403
                  ? 'Session authorization expired or is still syncing. Please refresh or sign in again.'
                  : 'Failed to load programme data.')
            )
          );
        }
      } catch (err) {
        if (!disposed) {
          handleTransientError(
            err instanceof Error ? err : new Error('Network request failed.'),
            Date.now() - startedAt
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
    lastFetchAt = 0;
    void fetchLatest(false);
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
      lastFetchAt = 0;
      void fetchLatest(false);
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
