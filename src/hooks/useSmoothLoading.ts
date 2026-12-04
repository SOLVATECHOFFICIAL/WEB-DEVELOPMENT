import { useEffect, useRef, useState } from 'react';

/**
 * Smoothly drives progress from 0% toward 92% while network work is active,
 * then sweeps continuously to 100% and pauses briefly so the 100% state is
 * clearly shown before revealing the loaded view.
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
        // Real network phase: steady continuous climb without hitting 100% early.
        if (next < 55) {
          next = Math.min(55, next + 92 * dt);
        } else if (next < 82) {
          next = Math.min(82, next + 38 * dt);
        } else if (next < 92) {
          next = Math.min(92, next + 7 * dt);
        }
        progressRef.current = next;
        setProgress(Math.round(next));
        rafId = window.requestAnimationFrame(step);
        return;
      }

      // Network completed: glide smoothly at a consistent fast rate to 100%.
      const remaining = 100 - next;
      const finishSpeed = Math.max(220, remaining / 0.24);
      next = Math.min(100, next + finishSpeed * dt);
      progressRef.current = next;
      setProgress(Math.round(next));

      if (next >= 100) {
        doneTimer = window.setTimeout(() => {
          setShowLoader(false);
        }, 90);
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
