import { useEffect, useState } from 'react';
import { parseApiResponse } from '../utils/apiResponse';

let cachedServerOffsetMs = 0;
let hasSyncedServerClock = false;

export function useTrustedNow(refreshIntervalMs = 30000): number {
  const [nowMs, setNowMs] = useState<number>(() => Date.now() + cachedServerOffsetMs);

  useEffect(() => {
    let active = true;

    const syncClock = async () => {
      if (hasSyncedServerClock) return;
      try {
        const before = Date.now();
        const res = await fetch('/api/time');
        const parsed = await parseApiResponse<{ serverTimeMs?: number }>(res);
        if (!parsed.ok || !parsed.data) return;
        const after = Date.now();
        if (
          typeof parsed.data.serverTimeMs === 'number' &&
          Number.isFinite(parsed.data.serverTimeMs)
        ) {
          const rttHalf = Math.round((after - before) / 2);
          cachedServerOffsetMs = parsed.data.serverTimeMs + rttHalf - after;
          hasSyncedServerClock = true;
          if (active) {
            setNowMs(Date.now() + cachedServerOffsetMs);
          }
        }
      } catch {
        // Fall back to local clock if /api/time is unreachable
      }
    };

    void syncClock();

    const intervalId = window.setInterval(() => {
      if (active) {
        setNowMs(Date.now() + cachedServerOffsetMs);
      }
    }, refreshIntervalMs);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [refreshIntervalMs]);

  return nowMs;
}
