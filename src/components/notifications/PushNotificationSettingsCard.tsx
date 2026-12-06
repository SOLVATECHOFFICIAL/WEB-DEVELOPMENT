import { useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Lock,
  Send,
  Smartphone,
} from 'lucide-react';
import { AlertBanner, Button, Card, StatusBadge } from '../ui';
import { useAuth } from '../../context/authContext';
import { useToast } from '../../context/toastContext';
import {
  getDefaultNotificationPreferences,
  subscribeToNotificationPreferences,
  updateNotificationPreferences,
} from '../../services/notificationService';
import {
  clearPushPromptAccepted,
  detectPushCapabilities,
  disableBrowserPushNotifications,
  enableBrowserPushNotifications,
  markPushPromptAccepted,
  sendTestPushNotification,
  subscribeNotificationPermissionChanges,
  type PushCapabilities,
} from '../../services/pushNotificationService';
import type { NotificationPreferencesRecord } from '../../types/programme';
import { getReadableAuthError } from '../../utils/firebaseErrors';

interface PushNotificationSettingsCardProps {
  roleLabel?: string;
  compact?: boolean;
}

export function PushNotificationSettingsCard({
  roleLabel = 'programme',
  compact = false,
}: PushNotificationSettingsCardProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [prefs, setPrefs] = useState<NotificationPreferencesRecord>(() =>
    getDefaultNotificationPreferences(user?.uid || '')
  );
  const [caps, setCaps] = useState<PushCapabilities>(() =>
    detectPushCapabilities()
  );
  const [savingCategory, setSavingCategory] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribeCaps = subscribeNotificationPermissionChanges(
      (nextCaps) => {
        setCaps(nextCaps);
      }
    );
    return () => {
      unsubscribeCaps();
    };
  }, []);

  useEffect(() => {
    if (!user?.uid) return undefined;
    return subscribeToNotificationPreferences(
      user.uid,
      (next) => setPrefs(next),
      () => undefined
    );
  }, [user?.uid]);

  const handleToggleCategory = async (
    key: 'announcements' | 'classes' | 'attendance',
    nextValue: boolean
  ) => {
    setFeedbackError(null);
    setSavingCategory(key);
    try {
      const updated = await updateNotificationPreferences({
        announcements:
          key === 'announcements' ? nextValue : prefs.announcements,
        classes: key === 'classes' ? nextValue : prefs.classes,
        attendance: key === 'attendance' ? nextValue : prefs.attendance,
        pushEnabled: prefs.pushEnabled,
      });
      setPrefs(updated);
      showToast({
        tone: 'success',
        title: 'Notification preferences saved',
      });
    } catch (error) {
      setFeedbackError(getReadableAuthError(error));
    } finally {
      setSavingCategory(null);
    }
  };

  const handleEnablePush = async () => {
    setFeedbackError(null);
    setPushBusy(true);
    try {
      await enableBrowserPushNotifications();
      const updated = await updateNotificationPreferences({
        announcements: prefs.announcements,
        classes: prefs.classes,
        attendance: prefs.attendance,
        pushEnabled: true,
      });
      markPushPromptAccepted();
      setPrefs(updated);
      setCaps(detectPushCapabilities());
      showToast({
        tone: 'success',
        title: 'Real-time push alerts enabled',
        description: 'You will receive alerts for key updates on this device.',
      });
    } catch (error) {
      setCaps(detectPushCapabilities());
      setFeedbackError(getReadableAuthError(error));
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setFeedbackError(null);
    setPushBusy(true);
    try {
      await disableBrowserPushNotifications();
      const updated = await updateNotificationPreferences({
        announcements: prefs.announcements,
        classes: prefs.classes,
        attendance: prefs.attendance,
        pushEnabled: false,
      });
      clearPushPromptAccepted();
      setPrefs(updated);
      setCaps(detectPushCapabilities());
      showToast({
        tone: 'info',
        title: 'Browser push alerts turned off',
        description: 'In-app notifications remain available on your dashboard.',
      });
    } catch (error) {
      setFeedbackError(getReadableAuthError(error));
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestAlert = async () => {
    setFeedbackError(null);
    setTestBusy(true);
    try {
      const result = await sendTestPushNotification();
      showToast({
        tone: result.pushSent > 0 ? 'success' : 'info',
        title:
          result.pushSent > 0
            ? `Test notification sent (${result.pushSent} device${result.pushSent === 1 ? '' : 's'})`
            : 'Saved to your Notifications list',
        description:
          result.pushSent > 0
            ? 'Check your browser notification banner and Notifications list.'
            : 'No active push token was found on another device yet; tap Enable Push Alerts on mobile Chrome to link it.',
      });
    } catch (error) {
      setFeedbackError(getReadableAuthError(error));
    } finally {
      setTestBusy(false);
    }
  };

  const explicitlyDisabled =
    Boolean(prefs.updatedAt) && prefs.pushEnabled === false;
  const isPushActive =
    caps.permission === 'granted' &&
    caps.canEnablePush &&
    !explicitlyDisabled &&
    (prefs.pushEnabled || !prefs.updatedAt);

  const deviceControlsSupported =
    !caps.isIosBrowserTab &&
    caps.notificationApiSupported &&
    caps.serviceWorkerSupported;

  return (
    <div className={compact ? 'space-y-3' : 'space-y-6'}>
      {feedbackError ? (
        <AlertBanner tone="error" message={feedbackError} />
      ) : null}

      <Card padding="md">
        <div className="space-y-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <BellRing
                  className="h-4 w-4 text-[#2563EB]"
                  aria-hidden="true"
                />
                <h2 className="font-display text-base font-semibold text-[#102A43]">
                  Real-Time Push Alerts
                </h2>
                <StatusBadge
                  label={
                    caps.isIosBrowserTab
                      ? 'Home Screen Required'
                      : caps.permission === 'denied'
                        ? 'Blocked'
                        : isPushActive
                          ? 'Active'
                          : 'Off'
                  }
                  tone={
                    caps.isIosBrowserTab
                      ? 'info'
                      : caps.permission === 'denied'
                        ? 'warning'
                        : isPushActive
                          ? 'success'
                          : 'neutral'
                  }
                  withIcon={false}
                />
              </div>
              <p className="text-sm text-[#64748B]">
                Receive live alerts on this{' '}
                {caps.isIos
                  ? 'iPhone Home Screen app'
                  : caps.isAndroid
                    ? 'Android device or browser'
                    : 'device'}{' '}
                when {roleLabel} updates or class reminders arrive—even when your browser tab is closed.
              </p>
            </div>

            {deviceControlsSupported ? (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {isPushActive ? (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleSendTestAlert()}
                      loading={testBusy}
                      disabled={pushBusy}
                    >
                      {!testBusy ? (
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : null}
                      <span>{testBusy ? 'Sending...' : 'Send Test Alert'}</span>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleDisablePush()}
                      loading={pushBusy}
                      disabled={testBusy}
                    >
                      {!pushBusy ? (
                        <BellOff className="h-4 w-4" aria-hidden="true" />
                      ) : null}
                      <span>{pushBusy ? 'Updating...' : 'Turn Off Alerts'}</span>
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    onClick={() => void handleEnablePush()}
                    loading={pushBusy}
                    disabled={caps.permission === 'denied' || !caps.vapidConfigured}
                  >
                    {!pushBusy ? (
                      <Bell className="h-4 w-4" aria-hidden="true" />
                    ) : null}
                    <span>{pushBusy ? 'Enabling...' : 'Enable Push Alerts'}</span>
                  </Button>
                )}
              </div>
            ) : null}
          </div>

          {!compact && isPushActive ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]"
                aria-hidden="true"
              />
              <p>
                Real-time alerts are active on this device. You will receive
                timed class countdowns (30 min, 15 min, 5 min, and class start),
                separate attendance open/closing alerts, and schedule updates
                on your device and in your Notifications list.
              </p>
            </div>
          ) : null}

          {caps.isIosBrowserTab ? (
            <div className="flex items-start gap-3 rounded-lg border border-blue-200 bg-[#EFF6FF] p-3.5 text-xs text-[#102A43]">
              <Smartphone
                className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]"
                aria-hidden="true"
              />
              <div className="space-y-1.5">
                <p className="font-semibold">
                  iPhone &amp; iPad Push Requires Home Screen App Installation
                </p>
                <p className="text-[#475569] leading-relaxed">
                  Ordinary Safari tabs on iPhone and iPad do not support Web
                  Push notifications. To turn on iPhone push alerts:
                </p>
                <ol className="list-decimal pl-4 space-y-0.5 text-[#334155]">
                  <li>Tap Share in Safari.</li>
                  <li>Choose &ldquo;Add to Home Screen&rdquo; and tap Add.</li>
                  <li>
                    Open WEBDEV from your Home Screen icon, then tap Enable
                    Push Alerts here.
                  </li>
                </ol>
              </div>
            </div>
          ) : caps.permission === 'denied' ? (
            <AlertBanner
              tone="warning"
              title="Browser notifications are blocked"
              message="Notifications were turned off or blocked for this site. Open your browser site permissions to Allow notifications, then return here to turn on push alerts."
            />
          ) : !caps.notificationApiSupported || !caps.serviceWorkerSupported ? (
            <AlertBanner
              tone="info"
              message="Background browser push notifications are not supported by this browser. Your in-app Notification Centre updates in real time."
            />
          ) : !caps.vapidConfigured ? (
            <AlertBanner
              tone="info"
              message="Push delivery is not configured for this environment yet. In-app notifications remain active."
            />
          ) : null}

          {!compact && caps.isAndroid ? (
            <p className="text-xs text-[#64748B] leading-relaxed">
              On Android Chrome, notifications arrive both in your browser and
              when added to your Home Screen, even when Chrome is closed.
            </p>
          ) : null}
        </div>
      </Card>

      {!compact ? (
        <Card padding="md">
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#102A43]">
                Notification Categories
              </h2>
              <p className="mt-0.5 text-sm text-[#64748B]">
                Choose which updates create in-app and background push alerts
                for your account.
              </p>
            </div>

            <div className="divide-y divide-[#E2E8F0]">
              <label className="flex items-start justify-between gap-4 py-3 first:pt-0 cursor-pointer">
                <div>
                  <p className="text-sm font-semibold text-[#172033]">
                    Announcements
                  </p>
                  <p className="text-xs text-[#64748B]">
                    New and pinned programme notices published by instructors.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.announcements}
                  disabled={savingCategory === 'announcements'}
                  onChange={(e) =>
                    void handleToggleCategory('announcements', e.target.checked)
                  }
                  className="mt-1 h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
                />
              </label>

              <label className="flex items-start justify-between gap-4 py-3 cursor-pointer">
                <div>
                  <p className="text-sm font-semibold text-[#172033]">
                    Class Schedule &amp; Reminders
                  </p>
                  <p className="text-xs text-[#64748B]">
                    30-minute, 15-minute, 5-minute, and start-time class alerts,
                    plus new sessions, reschedules, and cancellations.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.classes}
                  disabled={savingCategory === 'classes'}
                  onChange={(e) =>
                    void handleToggleCategory('classes', e.target.checked)
                  }
                  className="mt-1 h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
                />
              </label>

              <label className="flex items-start justify-between gap-4 py-3 cursor-pointer">
                <div>
                  <p className="text-sm font-semibold text-[#172033]">
                    Attendance Alerts &amp; Confirmations
                  </p>
                  <p className="text-xs text-[#64748B]">
                    Check-in confirmations, window opening/closing alerts, and
                    excused attendance updates.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.attendance}
                  disabled={savingCategory === 'attendance'}
                  onChange={(e) =>
                    void handleToggleCategory('attendance', e.target.checked)
                  }
                  className="mt-1 h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
                />
              </label>

              <div className="flex items-start justify-between gap-4 pt-3 pb-0">
                <div>
                  <div className="flex items-center gap-1.5">
                    <Lock
                      className="h-3.5 w-3.5 text-[#64748B]"
                      aria-hidden="true"
                    />
                    <p className="text-sm font-medium text-[#172033]">
                      Essential Security &amp; Account Alerts
                    </p>
                  </div>
                  <p className="text-xs text-[#64748B]">
                    Account approvals, status updates, and security notices
                    remain enabled at all times.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked
                  disabled
                  aria-label="Essential security and account alerts (always enabled)"
                  className="mt-1 h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] opacity-60 cursor-not-allowed"
                />
              </div>
            </div>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
