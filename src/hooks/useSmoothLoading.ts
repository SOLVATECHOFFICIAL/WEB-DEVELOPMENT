import { useEffect, useRef, useState } from 'react';

/**
 * Smoothly drives progress from 0% toward 92% while network work is active,
 * then sweeps rapidly to 100% so views reveal promptly without getting stuck at 92% or 99%.
 */
export function useSmoothLoading(
  isBusy: boolean,
  options?: { maxWaitMs?: number }
): {
  showLoader: boolean;
  progress: number;
} {
  const [showLoader, setShowLoader] = useState<boolean>(isBusy);
  const [progress, setProgress] = useState<number>(isBusy ? 0 : 100);
  const progressRef = useRef<number>(isBusy ? 0 : 100);
  const busyStartedAtRef = useRef<number | null>(null);
  const maxWaitMs = options?.maxWaitMs ?? 14_000;

  useEffect(() => {
    let rafId: number | null = null;
    let doneTimer: number | null = null;
    let lastTime = performance.now();

    if (isBusy) {
      if (busyStartedAtRef.current === null) {
        busyStartedAtRef.current = lastTime;
      }
    } else {
      busyStartedAtRef.current = null;
    }

    if (isBusy && !showLoader) {
      progressRef.current = 0;
      rafId = window.requestAnimationFrame(() => {
        setShowLoader(true);
        setProgress(0);
      });
      return () => {
        if (rafId !== null) window.cancelAnimationFrame(rafId);
      };
    }

    if (!showLoader) {
      return undefined;
    }

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;

      const timedOut =
        isBusy &&
        maxWaitMs > 0 &&
        busyStartedAtRef.current !== null &&
        now - busyStartedAtRef.current >= maxWaitMs;
      const effectiveBusy = isBusy && !timedOut;

      let next = progressRef.current;

      if (effectiveBusy) {
        if (next < 60) {
          next = Math.min(60, next + 120 * dt);
        } else if (next < 85) {
          next = Math.min(85, next + 45 * dt);
        } else if (next < 92) {
          next = Math.min(92, next + 9 * dt);
        }
        progressRef.current = next;
        setProgress(Math.round(next));
        rafId = window.requestAnimationFrame(step);
        return;
      }

      // Network completed (or safety cap reached): finish rapidly and snap >= 99 to 100%.
      const remaining = 100 - next;
      const finishSpeed = Math.max(720, remaining / 0.06);
      next = Math.min(100, next + finishSpeed * dt);
      if (next >= 99) {
        next = 100;
      }
      progressRef.current = next;
      setProgress(Math.round(next));

      if (next >= 100) {
        doneTimer = window.setTimeout(() => {
          setShowLoader(false);
        }, 16);
        return;
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (doneTimer !== null) window.clearTimeout(doneTimer);
    };
  }, [isBusy, showLoader, maxWaitMs]);

  return { showLoader, progress };
}
