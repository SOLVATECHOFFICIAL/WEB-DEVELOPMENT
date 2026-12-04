import { useEffect, useState } from 'react';
import {
  Bell,
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../../context/authContext';
import { useToast } from '../../context/toastContext';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import {
  subscribeToNotificationPreferences,
  updateNotificationPreferences,
} from '../../services/notificationService';
import {
  detectPushCapabilities,
  enableBrowserPushNotifications,
  requestDeviceNotificationPermission,
  type PushCapabilities,
} from '../../services/pushNotificationService';
import { getReadableAuthError } from '../../utils/firebaseErrors';
import { Button, Modal } from '../ui';

interface InAppAppPromptProps {
  variant?: 'public' | 'dashboard';
}

export function InAppAppPrompt({ variant = 'public' }: InAppAppPromptProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { isInstalled, isOnline, isIos, isAndroid, canPromptNative, promptInstall } =
    usePWAInstall();

  const [caps, setCaps] = useState<PushCapabilities>(() =>
    detectPushCapabilities()
  );
  const [prefsState, setPrefsState] = useState<{
    uid: string;
    pushEnabled: boolean;
  } | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideTab, setGuideTab] = useState<'install' | 'notifications'>(
    'install'
  );
  const [busyPush, setBusyPush] = useState(false);

  useEffect(() => {
    const refreshCaps = () => {
      setCaps(detectPushCapabilities());
    };
    window.addEventListener('focus', refreshCaps);
    document.addEventListener('visibilitychange', refreshCaps);
    return () => {
      window.removeEventListener('focus', refreshCaps);
      document.removeEventListener('visibilitychange', refreshCaps);
    };
  }, []);

  useEffect(() => {
    if (!user?.uid) {
      return undefined;
    }
    const activeUid = user.uid;
    return subscribeToNotificationPreferences(
      activeUid,
      (prefs) => setPrefsState({ uid: activeUid, pushEnabled: prefs.pushEnabled }),
      () => undefined
    );
  }, [user?.uid]);

  const prefsPushEnabled =
    user?.uid && prefsState?.uid === user.uid ? prefsState.pushEnabled : null;
  const needsInstall = !isInstalled;

  // Notification prompt stays visible inside the app until permission is granted
  // (and if signed in, until push alerts are enabled for the account).
  const pushPermissionMissing = caps.permission !== 'granted';
  const accountPushPending =
    Boolean(user) &&
    caps.canEnablePush &&
    caps.vapidConfigured &&
    prefsPushEnabled === false;

  const showNotificationControl =
    caps.isIosBrowserTab ||
    (caps.notificationApiSupported &&
      caps.serviceWorkerSupported &&
      (pushPermissionMissing || accountPushPending));

  const shouldRenderBar = !isOnline || needsInstall || showNotificationControl;

  if (!shouldRenderBar) {
    return null;
  }

  const handleInstallClick = async () => {
    if (canPromptNative) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') {
        showToast({
          tone: 'success',
          title: 'WEBDEV installed',
          description: 'Open WEBDEV from your Home Screen anytime.',
        });
        return;
      }
    }

    setGuideTab('install');
    setGuideOpen(true);
  };

  const handleAllowNotificationsClick = async () => {
    if (caps.isIosBrowserTab) {
      setGuideTab('install');
      setGuideOpen(true);
      return;
    }

    if (caps.permission === 'denied') {
      setGuideTab('notifications');
      setGuideOpen(true);
      return;
    }

    setBusyPush(true);
    try {
      if (user) {
        await enableBrowserPushNotifications();
        await updateNotificationPreferences({
          announcements: true,
          classes: true,
          attendance: true,
          pushEnabled: true,
        });
        setPrefsState({ uid: user.uid, pushEnabled: true });
        showToast({
          tone: 'success',
          title: 'Notifications allowed',
          description: 'You will receive attendance and class alerts on this device.',
        });
      } else {
        const permission = await requestDeviceNotificationPermission();
        if (permission === 'granted') {
          showToast({
            tone: 'success',
            title: 'Notifications allowed',
            description: 'Sign in to link class and attendance alerts to your account.',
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

  const wrapperClass =
    variant === 'public'
      ? 'mx-auto w-full max-w-6xl px-4 pt-3 sm:px-6'
      : 'w-full';

  return (
    <>
      <div className={wrapperClass}>
        <div className="flex flex-col gap-2.5 rounded-xl border border-[#DBEAFE] bg-[#EFF6FF]/90 px-3.5 py-2.5 text-[#102A43] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white sm:mt-0">
              {!isOnline ? (
                <WifiOff className="h-4 w-4" aria-hidden="true" />
              ) : needsInstall ? (
                <Smartphone className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Bell className="h-4 w-4" aria-hidden="true" />
              )}
            </span>

            <div className="min-w-0 flex-1">
              {!isOnline ? (
                <>
                  <p className="text-xs font-semibold text-[#102A43]">
                    Offline mode
                  </p>
                  <p className="text-xs text-[#475569]">
                    Reconnect to submit attendance or sync updates.
                  </p>
                </>
              ) : needsInstall ? (
                <>
                  <p className="text-xs font-semibold text-[#102A43]">
                    {isIos
                      ? 'Add WEBDEV to your iPhone Home Screen'
                      : 'Install WEBDEV App'}
                  </p>
                  <p className="text-xs text-[#475569]">
                    {isIos
                      ? 'Keep it on your Home Screen to open fast and allow iPhone notifications.'
                      : 'Add to your Home Screen for one-tap attendance check-in and alerts.'}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-xs font-semibold text-[#102A43]">
                    {caps.permission === 'denied'
                      ? 'Notifications are blocked'
                      : 'Allow attendance & class notifications'}
                  </p>
                  <p className="text-xs text-[#475569]">
                    {caps.permission === 'denied'
                      ? 'Enable notifications in browser or iPhone settings for reminders.'
                      : 'Get instant alerts when classes open or attendance updates.'}
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {needsInstall ? (
              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={() => void handleInstallClick()}
                className="min-h-[38px]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add to Home Screen</span>
              </Button>
            ) : null}

            {showNotificationControl ? (
              <Button
                type="button"
                size="sm"
                variant={needsInstall ? 'outline' : 'primary'}
                loading={busyPush}
                onClick={() => void handleAllowNotificationsClick()}
                className="min-h-[38px]"
              >
                <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {caps.permission === 'denied'
                    ? 'Enable Alerts'
                    : 'Allow Notifications'}
                </span>
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <Modal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        title={
          guideTab === 'install'
            ? isIos
              ? 'Add WEBDEV to iPhone Home Screen'
              : 'Add WEBDEV to Home Screen'
            : 'Allow Notifications'
        }
        description={
          guideTab === 'install'
            ? 'Follow these quick steps to install the app on your device.'
            : 'Turn on site notifications so class reminders arrive on time.'
        }
        size="sm"
        footer={
          <Button variant="primary" onClick={() => setGuideOpen(false)}>
            Got it
          </Button>
        }
      >
        {guideTab === 'install' ? (
          isIos ? (
            <div className="space-y-3 text-xs text-[#334155]">
              <div className="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <Share className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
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
                <PlusSquare className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-[#102A43]">
                    2. Tap &ldquo;Add to Home Screen&rdquo;
                  </p>
                  <p className="mt-0.5 text-[#64748B]">
                    Scroll the share menu, choose Add to Home Screen, then tap Add.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <Bell className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-[#102A43]">
                    3. Open WEBDEV &amp; Allow Notifications
                  </p>
                  <p className="mt-0.5 text-[#64748B]">
                    Launch WEBDEV from your Home Screen and tap Allow Notifications inside the app.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-xs text-[#334155]">
              <div className="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <MoreVertical className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-[#102A43]">
                    1. Open your browser menu
                  </p>
                  <p className="mt-0.5 text-[#64748B]">
                    {isAndroid
                      ? 'Tap the 3-dot menu (⋮) in the top right of Chrome.'
                      : 'Click the install icon in the address bar or open the browser menu.'}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <PlusSquare className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-[#102A43]">
                    2. Select &ldquo;Add to Home screen&rdquo; or &ldquo;Install app&rdquo;
                  </p>
                  <p className="mt-0.5 text-[#64748B]">
                    Confirm Install so WEBDEV appears on your Home Screen.
                  </p>
                </div>
              </div>
            </div>
          )
        ) : (
          <div className="space-y-3 text-xs text-[#334155]">
            <p className="leading-relaxed">
              Notifications are currently blocked for this site. To allow them:
            </p>
            <ol className="list-decimal space-y-1.5 pl-4 text-[#475569]">
              {isIos ? (
                <>
                  <li>Open your iPhone Settings app and go to Notifications.</li>
                  <li>Select WEBDEV and turn on Allow Notifications.</li>
                  <li>Return to WEBDEV to receive attendance alerts.</li>
                </>
              ) : (
                <>
                  <li>Tap the lock or site-settings icon in your browser bar.</li>
                  <li>Set Notifications to Allow for this website.</li>
                  <li>Reload the page and tap Allow Notifications.</li>
                </>
              )}
            </ol>
          </div>
        )}
      </Modal>
    </>
  );
}
