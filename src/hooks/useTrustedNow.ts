import { useEffect, useState } from 'react';
import { parseApiResponse } from '../utils/apiResponse';

let cachedServerOffsetMs = 0;
let lastServerSyncAtMs = 0;
let inFlightClockSync: Promise<void> | null = null;
const SERVER_CLOCK_SYNC_INTERVAL_MS = 40_000;

export function useTrustedNow(refreshIntervalMs = 30000): number {
  const [nowMs, setNowMs] = useState<number>(() => Date.now() + cachedServerOffsetMs);

  useEffect(() => {
    let active = true;

    const syncClock = async (force = false) => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState !== 'visible' &&
        lastServerSyncAtMs > 0
      ) {
        return;
      }
      const now = Date.now();
      if (!force && now - lastServerSyncAtMs < SERVER_CLOCK_SYNC_INTERVAL_MS) {
        return;
      }
      if (inFlightClockSync) {
        await inFlightClockSync;
        if (active) {
          setNowMs(Date.now() + cachedServerOffsetMs);
        }
        return;
      }

      inFlightClockSync = (async () => {
        try {
          const before = Date.now();
          const res = await fetch('/api/time', { cache: 'no-store' });
          const parsed = await parseApiResponse<{ serverTimeMs?: number }>(res);
          if (!parsed.ok || !parsed.data) return;
          const after = Date.now();
          if (
            typeof parsed.data.serverTimeMs === 'number' &&
            Number.isFinite(parsed.data.serverTimeMs)
          ) {
            const rttHalf = Math.round((after - before) / 2);
            cachedServerOffsetMs = parsed.data.serverTimeMs + rttHalf - after;
            lastServerSyncAtMs = after;
            if (active) {
              setNowMs(Date.now() + cachedServerOffsetMs);
            }
          }
        } catch {
          // Fall back to local clock if /api/time is unreachable
        }
      })().finally(() => {
        inFlightClockSync = null;
      });

      await inFlightClockSync;
    };

    void syncClock(lastServerSyncAtMs === 0);

    const intervalId = window.setInterval(() => {
      if (active) {
        setNowMs(Date.now() + cachedServerOffsetMs);
        void syncClock(false);
      }
    }, refreshIntervalMs);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [refreshIntervalMs]);

  return nowMs;
}
