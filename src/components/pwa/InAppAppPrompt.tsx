import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Bell,
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/authContext';
import { useToast } from '../../context/toastContext';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import {
  subscribeToNotificationPreferences,
  updateNotificationPreferences,
} from '../../services/notificationService';
import {
  clearPushPromptAccepted,
  detectPushCapabilities,
  dismissPushPromptTemporarily,
  enableBrowserPushNotifications,
  markPushPromptAccepted,
  readPushPromptDismissUntil,
  requestDeviceNotificationPermission,
  subscribeNotificationPermissionChanges,
  syncExistingPushTokenIfGranted,
  type PushCapabilities,
} from '../../services/pushNotificationService';
import { getReadableAuthError } from '../../utils/firebaseErrors';
import { Button, Modal } from '../ui';

type TopBannerMode = 'offline' | 'install' | 'push';

export function InAppAppPrompt() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const {
    isOnline,
    isIos,
    isAndroid,
    canPromptNative,
    canShowInstallBanner,
    dismissInstallBanner,
    promptInstall,
  } = usePWAInstall();

  const [caps, setCaps] = useState<PushCapabilities>(() =>
    detectPushCapabilities()
  );
  const [prefsState, setPrefsState] = useState<{
    uid: string;
    pushEnabled: boolean;
    explicitlyDisabled: boolean;
  } | null>(null);
  const [pushDismissUntil, setPushDismissUntil] = useState<number>(() =>
    readPushPromptDismissUntil()
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideTab, setGuideTab] = useState<'install' | 'notifications'>(
    'install'
  );
  const [busyPush, setBusyPush] = useState(false);

  // Swipe-to-dismiss state
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [exitingDirection, setExitingDirection] = useState<
    'up' | 'left' | 'right' | null
  >(null);
  const dragStartRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeNotificationPermissionChanges((nextCaps) => {
      setCaps(nextCaps);
      setPushDismissUntil(readPushPromptDismissUntil());
      setNowMs(Date.now());
    });

    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60 * 1000);

    return () => {
      unsubscribe();
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!user?.uid) {
      return undefined;
    }
    const activeUid = user.uid;
    return subscribeToNotificationPreferences(
      activeUid,
      (prefs) => {
        const explicitlyDisabled =
          Boolean(prefs.updatedAt) && prefs.pushEnabled === false;
        setPrefsState({
          uid: activeUid,
          pushEnabled: prefs.pushEnabled,
          explicitlyDisabled,
        });
      },
      () => undefined
    );
  }, [user?.uid]);

  const userPrefsLoaded = Boolean(user?.uid && prefsState?.uid === user.uid);
  const explicitlyDisabled = userPrefsLoaded
    ? Boolean(prefsState?.explicitlyDisabled)
    : false;

  // True only when browser notifications are allowed AND the user has not disabled/turned off push
  const isPushActiveAndAccepted =
    caps.permission === 'granted' && !explicitlyDisabled;

  // Keep local acceptance & FCM token synced whenever push is active, or clear if revoked
  useEffect(() => {
    if (!caps.notificationApiSupported || caps.isIosBrowserTab) {
      return;
    }
    if (isPushActiveAndAccepted) {
      markPushPromptAccepted();
      if (user?.emailVerified) {
        void syncExistingPushTokenIfGranted().catch(() => undefined);
      }
    } else if (caps.permission !== 'granted' || explicitlyDisabled) {
      clearPushPromptAccepted();
    }
  }, [
    caps.isIosBrowserTab,
    caps.notificationApiSupported,
    caps.permission,
    explicitlyDisabled,
    isPushActiveAndAccepted,
    user?.emailVerified,
  ]);

  // Platform rule:
  // - iPhone/iPad (iOS): ONLY prompt when added to Home Screen (isStandalonePwa === true)
  // - Android & Desktop: prompt reasonably on normal website OR when added to Home Screen
  const platformEligibleForPush =
    caps.notificationApiSupported &&
    caps.serviceWorkerSupported &&
    (!caps.isIos || caps.isStandalonePwa);

  const pushInDismissCooldown = nowMs < pushDismissUntil;
  const shouldShowPushBanner =
    isOnline &&
    !canShowInstallBanner &&
    platformEligibleForPush &&
    !isPushActiveAndAccepted &&
    !pushInDismissCooldown;

  const activeMode: TopBannerMode | null = !isOnline
    ? 'offline'
    : canShowInstallBanner
      ? 'install'
      : shouldShowPushBanner
        ? 'push'
        : null;

  const commitDismiss = useCallback(
    (mode: TopBannerMode | null) => {
      if (mode === 'install') {
        dismissInstallBanner();
      } else if (mode === 'push') {
        const nextUntil = dismissPushPromptTemporarily(
          caps.permission === 'denied'
        );
        setPushDismissUntil(nextUntil);
        setNowMs(Date.now());
      }
      setExitingDirection(null);
      setDragOffset({ x: 0, y: 0 });
      setIsDragging(false);
    },
    [caps.permission, dismissInstallBanner]
  );

  const triggerSwipeDismiss = useCallback(
    (direction: 'up' | 'left' | 'right') => {
      if (!activeMode || activeMode === 'offline' || exitingDirection) return;
      setExitingDirection(direction);
      setIsDragging(false);
      window.setTimeout(() => {
        commitDismiss(activeMode);
      }, 190);
    },
    [activeMode, commitDismiss, exitingDirection]
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!activeMode || activeMode === 'offline' || exitingDirection) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a')) {
      return;
    }
    dragStartRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moved: false,
    };
    setIsDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (!start || start.pointerId !== event.pointerId) return;

    const dx = event.clientX - start.x;
    const rawDy = event.clientY - start.y;
    const dy = rawDy > 0 ? Math.min(rawDy * 0.25, 14) : rawDy;

    if (Math.abs(dx) > 4 || Math.abs(rawDy) > 4) {
      start.moved = true;
    }

    setDragOffset({ x: dx, y: dy });
  };

  const handlePointerUpOrCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (!start || start.pointerId !== event.pointerId) return;
    dragStartRef.current = null;

    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore
    }

    if (dragOffset.y < -36) {
      triggerSwipeDismiss('up');
      return;
    }
    if (dragOffset.x < -72) {
      triggerSwipeDismiss('left');
      return;
    }
    if (dragOffset.x > 72) {
      triggerSwipeDismiss('right');
      return;
    }

    setIsDragging(false);
    setDragOffset({ x: 0, y: 0 });
  };

  const handleInstallClick = async () => {
    if (canPromptNative) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') {
        showToast({
          tone: 'success',
          title: 'WEBDEV added to Home Screen',
          description: 'Launch WEBDEV anytime from your Home Screen.',
        });
        return;
      }
      if (outcome === 'dismissed') {
        return;
      }
    }

    setGuideTab('install');
    setGuideOpen(true);
  };

  const handleAllowNotificationsClick = async () => {
    if (caps.permission === 'denied') {
      setGuideTab('notifications');
      setGuideOpen(true);
      return;
    }

    setBusyPush(true);
    try {
      if (user && user.emailVerified) {
        await enableBrowserPushNotifications();
        await updateNotificationPreferences({
          announcements: true,
          classes: true,
          attendance: true,
          pushEnabled: true,
        });
        markPushPromptAccepted();
        setPrefsState({
          uid: user.uid,
          pushEnabled: true,
          explicitlyDisabled: false,
        });
        showToast({
          tone: 'success',
          title: 'Notifications enabled',
          description: 'Real-time class and attendance alerts are now active.',
        });
      } else {
        const permission = await requestDeviceNotificationPermission();
        if (permission === 'granted') {
          markPushPromptAccepted();
          if (user) {
            await updateNotificationPreferences({
              announcements: true,
              classes: true,
              attendance: true,
              pushEnabled: true,
            }).catch(() => undefined);
            setPrefsState({
              uid: user.uid,
              pushEnabled: true,
              explicitlyDisabled: false,
            });
          }
          showToast({
            tone: 'success',
            title: 'Notifications enabled',
            description: user
              ? 'Alerts are enabled and will sync automatically.'
              : 'Alerts are enabled on this device.',
          });
        } else if (permission === 'denied') {
          setGuideTab('notifications');
          setGuideOpen(true);
        }
      }
      setCaps(detectPushCapabilities());
    } catch (error) {
      setCaps(detectPushCapabilities());
      showToast({
        tone: 'error',
        title: 'Notification setup',
        description: getReadableAuthError(error),
      });
    } finally {
      setBusyPush(false);
    }
  };

  const bannerTransform = exitingDirection
    ? exitingDirection === 'up'
      ? 'translate3d(0, -140%, 0)'
      : exitingDirection === 'left'
        ? 'translate3d(-120%, 0, 0)'
        : 'translate3d(120%, 0, 0)'
    : `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`;

  return (
    <>
      {activeMode ? (
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center px-3 sm:px-4"
        >
          <div
            role="region"
            aria-label={
              activeMode === 'offline'
                ? 'Offline status'
                : activeMode === 'install'
                  ? 'Add to Home Screen prompt'
                  : 'Push notification prompt'
            }
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUpOrCancel}
            onPointerCancel={handlePointerUpOrCancel}
            style={{
              transform: bannerTransform,
              opacity: exitingDirection ? 0 : 1,
              touchAction: activeMode === 'offline' ? 'auto' : 'none',
            }}
            className={`pointer-events-auto w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-white/95 px-3.5 py-2.5 text-[#102A43] shadow-[0_12px_32px_rgba(16,42,67,0.14)] backdrop-blur-md ${
              !isDragging && !exitingDirection
                ? 'animate-webdev-top-banner transition-[transform,opacity] duration-200 ease-out'
                : isDragging
                  ? ''
                  : 'transition-[transform,opacity] duration-200 ease-out'
            }`}
          >
            <div className="flex items-center gap-3">
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white ${
                  activeMode === 'offline'
                    ? 'bg-[#D97706]'
                    : activeMode === 'install'
                      ? 'bg-[#2563EB]'
                      : 'bg-[#102A43]'
                }`}
              >
                {activeMode === 'offline' ? (
                  <WifiOff className="h-4 w-4" aria-hidden="true" />
                ) : activeMode === 'install' ? (
                  <Smartphone className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Bell className="h-4 w-4" aria-hidden="true" />
                )}
              </span>

              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-[#102A43]">
                  {activeMode === 'offline'
                    ? 'You are offline'
                    : activeMode === 'install'
                      ? 'Add WEBDEV to Home Screen'
                      : caps.permission === 'denied'
                        ? 'Notifications are blocked'
                        : explicitlyDisabled
                          ? 'Real-time alerts are turned off'
                          : 'Turn on real-time alerts'}
                </p>
                <p className="truncate text-[11px] text-[#64748B]">
                  {activeMode === 'offline'
                    ? 'Some live actions pause until connected'
                    : activeMode === 'install'
                      ? 'Quick launch app · Swipe away to hide'
                      : caps.permission === 'denied'
                        ? 'Allow alerts in browser settings · Swipe to hide'
                        : 'Get instant class & attendance push alerts'}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {activeMode === 'install' ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => void handleInstallClick()}
                    className="min-h-[34px] px-3"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add</span>
                  </Button>
                ) : activeMode === 'push' ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    loading={busyPush}
                    onClick={() => void handleAllowNotificationsClick()}
                    className="min-h-[34px] px-3"
                  >
                    <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {caps.permission === 'denied' ? 'Settings' : 'Allow'}
                    </span>
                  </Button>
                ) : null}

                {activeMode !== 'offline' ? (
                  <button
                    type="button"
                    onClick={() => triggerSwipeDismiss('up')}
                    aria-label="Dismiss notification"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#102A43] cursor-pointer"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>

            {activeMode !== 'offline' ? (
              <div className="mt-1.5 flex justify-center" aria-hidden="true">
                <span className="h-1 w-9 rounded-sm bg-[#E2E8F0]" />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <Modal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        title={
          guideTab === 'install'
            ? isIos
              ? 'Add WEBDEV to iPhone Home Screen'
              : 'Add WEBDEV to Home Screen'
            : 'Allow Real-Time Notifications'
        }
        description={
          guideTab === 'install'
            ? 'Install WEBDEV on your Home Screen in two quick steps.'
            : 'Re-enable notifications in your device or browser settings.'
        }
        size="sm"
        footer={
          <Button
            variant="primary"
            onClick={() => {
              setGuideOpen(false);
              if (guideTab === 'install') {
                dismissInstallBanner();
              }
            }}
          >
            Got it
          </Button>
        }
      >
        {guideTab === 'install' ? (
          isIos ? (
            <div className="space-y-3 text-xs text-[#334155]">
              <div className="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <Share
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold text-[#102A43]">
                    1. Tap Share in Safari
                  </p>
                  <p className="mt-0.5 text-[#64748B]">
                    Tap the Share icon at the bottom or top bar of Safari.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <PlusSquare
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold text-[#102A43]">
                    2. Tap &ldquo;Add to Home Screen&rdquo;
                  </p>
                  <p className="mt-0.5 text-[#64748B]">
                    Choose Add to Home Screen, tap Add, then launch WEBDEV from
                    your Home Screen to enable iPhone push alerts.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-xs text-[#334155]">
              <div className="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <MoreVertical
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold text-[#102A43]">
                    1. Open your browser menu
                  </p>
                  <p className="mt-0.5 text-[#64748B]">
                    {isAndroid
                      ? 'Tap the 3-dot menu (⋮) in Chrome.'
                      : 'Click the install icon in the address bar or open your browser menu.'}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <PlusSquare
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold text-[#102A43]">
                    2. Tap &ldquo;Add to Home screen&rdquo; or &ldquo;Install app&rdquo;
                  </p>
                  <p className="mt-0.5 text-[#64748B]">
                    Confirm Install so WEBDEV stays on your device.
                  </p>
                </div>
              </div>
            </div>
          )
        ) : (
          <div className="space-y-3 text-xs text-[#334155]">
            <p className="leading-relaxed">
              Notifications are currently blocked for this site. To receive
              real-time push alerts:
            </p>
            <ol className="list-decimal space-y-1.5 pl-4 text-[#475569]">
              {isIos ? (
                <>
                  <li>Open iPhone Settings and select Notifications.</li>
                  <li>Tap WEBDEV and turn on Allow Notifications.</li>
                  <li>Return to WEBDEV to receive alerts.</li>
                </>
              ) : (
                <>
                  <li>Tap the lock or site-settings icon in the address bar.</li>
                  <li>Change Notifications to Allow.</li>
                  <li>Reload or return here to sync push alerts.</li>
                </>
              )}
            </ol>
          </div>
        )}
      </Modal>
    </>
  );
}
