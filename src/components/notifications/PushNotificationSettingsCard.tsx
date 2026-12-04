import { useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Lock,
  Smartphone,
} from 'lucide-react';
import { AlertBanner, Button, Card } from '../ui';
import { useAuth } from '../../context/authContext';
import { useToast } from '../../context/toastContext';
import {
  getDefaultNotificationPreferences,
  subscribeToNotificationPreferences,
  updateNotificationPreferences,
} from '../../services/notificationService';
import {
  detectPushCapabilities,
  disableBrowserPushNotifications,
  enableBrowserPushNotifications,
  type PushCapabilities,
} from '../../services/pushNotificationService';
import type { NotificationPreferencesRecord } from '../../types/programme';
import { getReadableAuthError } from '../../utils/firebaseErrors';

interface PushNotificationSettingsCardProps {
  roleLabel?: string;
}

export function PushNotificationSettingsCard({
  roleLabel = 'programme',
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
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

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
      setPrefs(updated);
      setCaps(detectPushCapabilities());
      showToast({
        tone: 'success',
        title: 'Browser push alerts enabled',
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

  const isPushActive =
    prefs.pushEnabled && caps.permission === 'granted' && caps.canEnablePush;

  return (
    <div className="space-y-6">
      {feedbackError ? (
        <AlertBanner tone="error" message={feedbackError} />
      ) : null}

      <Card padding="md">
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <BellRing
                  className="h-4 w-4 text-[#2563EB]"
                  aria-hidden="true"
                />
                <h2 className="font-display text-base font-semibold text-[#102A43]">
                  Device Push Alerts
                </h2>
              </div>
              <p className="text-sm text-[#64748B]">
                Receive alerts on this browser or installed mobile app when new{' '}
                {roleLabel} updates arrive.
              </p>
            </div>

            {!caps.isIosBrowserTab &&
            caps.notificationApiSupported &&
            caps.serviceWorkerSupported ? (
              <div className="shrink-0">
                {isPushActive ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleDisablePush()}
                    loading={pushBusy}
                  >
                    <BellOff className="h-4 w-4" aria-hidden="true" />
                    <span>Turn Off Push Alerts</span>
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={() => void handleEnablePush()}
                    loading={pushBusy}
                    disabled={caps.permission === 'denied' || !caps.vapidConfigured}
                  >
                    <Bell className="h-4 w-4" aria-hidden="true" />
                    <span>Enable Push Notifications</span>
                  </Button>
                )}
              </div>
            ) : null}
          </div>

          {isPushActive ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]"
                aria-hidden="true"
              />
              <p>
                Push alerts are active on this device. Your notification
                category preferences below determine which alerts trigger push
                delivery.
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
                  Ordinary browser tabs on iPhone and iPad do not support Web
                  Push notifications. To receive push alerts on iOS:
                </p>
                <ol className="list-decimal pl-4 space-y-0.5 text-[#334155]">
                  <li>Tap the Share button in Safari.</li>
                  <li>Choose &ldquo;Add to Home Screen&rdquo; and confirm Add.</li>
                  <li>
                    Open WEBDEV from your Home Screen icon, then return here to
                    enable push alerts.
                  </li>
                </ol>
              </div>
            </div>
          ) : caps.permission === 'denied' ? (
            <AlertBanner
              tone="warning"
              title="Browser notifications are blocked"
              message="Notifications were previously blocked for this site. Open your browser's site permissions to allow notifications, then return here to enable push alerts."
            />
          ) : !caps.notificationApiSupported || !caps.serviceWorkerSupported ? (
            <AlertBanner
              tone="info"
              message="Background browser push notifications are not supported by this browser. Your in-app Notification Centre continues to update in real time."
            />
          ) : !caps.vapidConfigured ? (
            <AlertBanner
              tone="info"
              message="Push delivery credentials are not yet configured on this deployment. In-app Notification Centre alerts remain active."
            />
          ) : null}

          {caps.isAndroid ? (
            <p className="text-xs text-[#64748B] leading-relaxed">
              On Android Chrome, notifications work even when the tab or browser
              is closed, subject to device battery optimization settings, system
              notification permissions, and active network connectivity.
            </p>
          ) : null}
        </div>
      </Card>

      <Card padding="md">
        <div className="space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#102A43]">
              Notification Categories
            </h2>
            <p className="mt-0.5 text-sm text-[#64748B]">
              Choose which non-essential updates create notifications and push
              alerts for your account.
            </p>
          </div>

          <div className="divide-y divide-[#E2E8F0]">
            <label className="flex items-start justify-between gap-4 py-3 first:pt-0 cursor-pointer">
              <div>
                <p className="text-sm font-medium text-[#172033]">
                  Announcements
                </p>
                <p className="text-xs text-[#64748B]">
                  New and pinned programme notices published by Teacher Admins.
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
                <p className="text-sm font-medium text-[#172033]">
                  Class Schedule Updates
                </p>
                <p className="text-xs text-[#64748B]">
                  Newly scheduled classes, reschedules, venue updates, and
                  cancellations.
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
                <p className="text-sm font-medium text-[#172033]">
                  Attendance Confirmations &amp; Corrections
                </p>
                <p className="text-xs text-[#64748B]">
                  Confirmation when your attendance is recorded or updated to
                  Excused.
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
                  Account approvals, status updates, and security notices remain
                  enabled at all times.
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
    </div>
  );
}
