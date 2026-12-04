import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface InstalledRelatedApp {
  id?: string;
  platform?: string;
  url?: string;
}

declare global {
  interface Window {
    __webdevDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

const PWA_PERMANENTLY_INSTALLED_KEY = 'webdev_pwa_installed_permanently';
const PWA_A2HS_DISMISS_UNTIL_KEY = 'webdev_pwa_a2hs_dismiss_until';
const A2HS_REAPPEAR_COOLDOWN_MS = 20 * 60 * 1000;

function readPermanentInstallFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(PWA_PERMANENTLY_INSTALLED_KEY) === 'true';
  } catch {
    return false;
  }
}

function writePermanentInstallFlag(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PWA_PERMANENTLY_INSTALLED_KEY, 'true');
    window.localStorage.removeItem(PWA_A2HS_DISMISS_UNTIL_KEY);
  } catch {
    // Ignore storage access errors in restricted modes
  }
}

function readDismissUntil(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(PWA_A2HS_DISMISS_UNTIL_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeDismissUntil(timestampMs: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      PWA_A2HS_DISMISS_UNTIL_KEY,
      String(timestampMs)
    );
  } catch {
    // Ignore storage access errors
  }
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    window.matchMedia?.('(display-mode: minimal-ui)').matches === true ||
    Boolean((window.navigator as { standalone?: boolean }).standalone)
  );
}

function detectPlatformFlags() {
  if (typeof window === 'undefined') {
    return { isIos: false, isAndroid: false };
  }
  const ua = window.navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' &&
      window.navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  return { isIos, isAndroid };
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(() =>
      typeof window !== 'undefined'
        ? (window.__webdevDeferredInstallPrompt ?? null)
        : null
    );
  const [isStandalone, setIsStandalone] = useState<boolean>(() =>
    detectStandalone()
  );
  const [permanentlyInstalled, setPermanentlyInstalled] = useState<boolean>(
    () => detectStandalone() || readPermanentInstallFlag()
  );
  const [dismissUntil, setDismissUntil] = useState<number>(() =>
    readDismissUntil()
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [{ isIos, isAndroid }] = useState(() => detectPlatformFlags());

  const markInstalledPermanently = useCallback(() => {
    writePermanentInstallFlag();
    window.__webdevDeferredInstallPrompt = null;
    setDeferredPrompt(null);
    setPermanentlyInstalled(true);
  }, []);

  useEffect(() => {
    if (detectStandalone()) {
      writePermanentInstallFlag();
    }

    const syncInstalledState = () => {
      const standalone = detectStandalone();
      setIsStandalone(standalone);
      if (standalone || readPermanentInstallFlag()) {
        if (standalone) {
          writePermanentInstallFlag();
        }
        setPermanentlyInstalled(true);
      }
      setDismissUntil(readDismissUntil());
      setNowMs(Date.now());
    };

    const navWithRelatedApps = window.navigator as Navigator & {
      getInstalledRelatedApps?: () => Promise<InstalledRelatedApp[]>;
    };
    if (typeof navWithRelatedApps.getInstalledRelatedApps === 'function') {
      void navWithRelatedApps
        .getInstalledRelatedApps()
        .then((apps) => {
          if (Array.isArray(apps) && apps.length > 0) {
            markInstalledPermanently();
          }
        })
        .catch(() => undefined);
    }

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      const promptEvent = event as BeforeInstallPromptEvent;
      window.__webdevDeferredInstallPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      markInstalledPermanently();
    };

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    const handleVisibilityOrFocus = () => {
      syncInstalledState();
    };

    const handleStorage = (event: StorageEvent) => {
      if (
        event.key === PWA_PERMANENTLY_INSTALLED_KEY ||
        event.key === PWA_A2HS_DISMISS_UNTIL_KEY
      ) {
        syncInstalledState();
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('storage', handleStorage);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    const mediaQuery = window.matchMedia?.('(display-mode: standalone)');
    mediaQuery?.addEventListener?.('change', syncInstalledState);

    const cooldownInterval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60 * 1000);

    return () => {
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt
      );
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      mediaQuery?.removeEventListener?.('change', syncInstalledState);
      window.clearInterval(cooldownInterval);
    };
  }, [markInstalledPermanently]);

  const dismissInstallBanner = useCallback(() => {
    const nextUntil = Date.now() + A2HS_REAPPEAR_COOLDOWN_MS;
    writeDismissUntil(nextUntil);
    setDismissUntil(nextUntil);
    setNowMs(Date.now());
  }, []);

  const promptInstall = useCallback(async (): Promise<
    'accepted' | 'dismissed' | 'unavailable'
  > => {
    const promptEvent =
      deferredPrompt ?? window.__webdevDeferredInstallPrompt ?? null;
    if (!promptEvent) {
      return 'unavailable';
    }

    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        markInstalledPermanently();
      } else {
        dismissInstallBanner();
      }
      return outcome;
    } catch {
      return 'unavailable';
    }
  }, [deferredPrompt, dismissInstallBanner, markInstalledPermanently]);

  const isInstalled = isStandalone || permanentlyInstalled;
  const inDismissCooldown = nowMs < dismissUntil;
  const canShowInstallBanner = !isInstalled && !inDismissCooldown;

  return {
    isInstalled,
    isStandalone,
    isOnline,
    isIos,
    isAndroid,
    canPromptNative: Boolean(deferredPrompt),
    canShowInstallBanner,
    dismissInstallBanner,
    markInstalledPermanently,
    promptInstall,
  };
}
