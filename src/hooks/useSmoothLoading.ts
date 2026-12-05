import { useEffect, useRef, useState } from 'react';

/**
 * Smoothly drives progress from 0% toward 92% while network work is active,
 * then sweeps rapidly to 100% so views reveal promptly without unnecessary lag.
 */
export function useSmoothLoading(isBusy: boolean): {
  showLoader: boolean;
  progress: number;
} {
  const [showLoader, setShowLoader] = useState<boolean>(isBusy);
  const [progress, setProgress] = useState<number>(isBusy ? 0 : 100);
  const progressRef = useRef<number>(isBusy ? 0 : 100);

  useEffect(() => {
    let rafId: number | null = null;
    let doneTimer: number | null = null;
    let lastTime = performance.now();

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

      let next = progressRef.current;

      if (isBusy) {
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

      // Network completed: finish rapidly to avoid artificial iOS/mobile stalls.
      const remaining = 100 - next;
      const finishSpeed = Math.max(580, remaining / 0.08);
      next = Math.min(100, next + finishSpeed * dt);
      progressRef.current = next;
      setProgress(Math.round(next));

      if (next >= 100) {
        doneTimer = window.setTimeout(() => {
          setShowLoader(false);
        }, 20);
        return;
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (doneTimer !== null) window.clearTimeout(doneTimer);
    };
  }, [isBusy, showLoader]);

  return { showLoader, progress };
}
