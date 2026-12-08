import { useEffect, useRef, useState } from 'react';

/**
 * Smoothly drives progress from 0% toward 98% while network work is active
 * (never freezing at 92%), then sweeps rapidly to 100% once done or after maxWaitMs.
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
  const lastEmittedRef = useRef<number>(isBusy ? 0 : 100);
  const busyStartedAtRef = useRef<number | null>(null);
  const maxWaitMs = options?.maxWaitMs ?? 6_500;

  useEffect(() => {
    let rafId: number | null = null;
    let doneTimer: number | null = null;
    let lastTime = performance.now();

    const commitProgress = (value: number) => {
      const rounded = Math.max(0, Math.min(100, Math.round(value)));
      if (rounded !== lastEmittedRef.current) {
        lastEmittedRef.current = rounded;
        setProgress(rounded);
      }
    };

    if (isBusy) {
      if (busyStartedAtRef.current === null) {
        busyStartedAtRef.current = lastTime;
      }
    } else {
      busyStartedAtRef.current = null;
    }

    if (isBusy && !showLoader) {
      progressRef.current = 0;
      lastEmittedRef.current = 0;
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
        if (next < 65) {
          next = Math.min(65, next + 125 * dt);
        } else if (next < 88) {
          next = Math.min(88, next + 44 * dt);
        } else if (next < 94) {
          next = Math.min(94, next + 10 * dt);
        } else if (next < 98) {
          next = Math.min(98, next + 1.6 * dt);
        }
        progressRef.current = next;
        commitProgress(next);
        rafId = window.requestAnimationFrame(step);
        return;
      }

      // Network completed (or safety cap reached): finish rapidly and snap >= 99 to 100%.
      const remaining = 100 - next;
      const finishSpeed = Math.max(760, remaining / 0.05);
      next = Math.min(100, next + finishSpeed * dt);
      if (next >= 99) {
        next = 100;
      }
      progressRef.current = next;
      commitProgress(next);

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
