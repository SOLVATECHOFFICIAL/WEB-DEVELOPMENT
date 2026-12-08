import { Suspense, lazy, useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Lock, LogOut, MailCheck, RefreshCw } from 'lucide-react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { FirebaseConfigNotice } from '../../components/common/FirebaseConfigNotice';
import {
  AlertBanner,
  Button,
  Card,
  LoadingState,
  StatusBadge,
} from '../../components/ui';
import { useAuth } from '../../context/authContext';
import { useToast } from '../../context/toastContext';
import { useSmoothLoading } from '../../hooks/useSmoothLoading';
import { forceRefreshApiChannels } from '../../services/apiSubscription';
import { resendVerificationEmail } from '../../services/authService';
import { reportRuntimeIssue } from '../../services/diagnosticsService';
import {
  subscribeForegroundPushMessages,
  subscribeServiceWorkerNavigation,
} from '../../services/pushNotificationService';
import {
  subscribeToLiveClassState,
  subscribeToUnreadNotificationCount,
} from '../../services/realtimeService';
import {
  subscribeToProgrammeClasses,
  subscribeToPublishedAnnouncements,
  subscribeToStudentAttendance,
  subscribeToStudentNotifications,
  subscribeToStudentProfile,
} from '../../services/studentService';
import type {
  AnnouncementRecord,
  AttendanceRecord,
  ClassRecord,
  LiveClassState,
  NotificationRecord,
  StudentAccountStatus,
  StudentProfile,
} from '../../types/programme';
import { getReadableAuthError } from '../../utils/firebaseErrors';
import { StudentHomeSection } from './StudentHomeSection';

const StudentAnnouncementsSection = lazy(() =>
  import('./StudentAnnouncementsSection').then((m) => ({
    default: m.StudentAnnouncementsSection,
  }))
);
const StudentAttendanceSection = lazy(() =>
  import('./StudentAttendanceSection').then((m) => ({
    default: m.StudentAttendanceSection,
  }))
);
const StudentClassesSection = lazy(() =>
  import('./StudentClassesSection').then((m) => ({
    default: m.StudentClassesSection,
  }))
);
const StudentNotificationsSection = lazy(() =>
  import('./StudentNotificationsSection').then((m) => ({
    default: m.StudentNotificationsSection,
  }))
);
const StudentProfileSection = lazy(() =>
  import('./StudentProfileSection').then((m) => ({
    default: m.StudentProfileSection,
  }))
);

export type StudentSectionKey =
  | 'overview'
  | 'classes'
  | 'attendance'
  | 'announcements'
  | 'notifications'
  | 'profile';

const STUDENT_SECTION_META: Record<
  StudentSectionKey,
  {
    pageTitle: string;
    sectionLabel: string;
  }
> = {
  overview: {
    pageTitle: 'Student Dashboard',
    sectionLabel: 'Home',
  },
  classes: {
    pageTitle: 'My Classes',
    sectionLabel: 'My Classes',
  },
  attendance: {
    pageTitle: 'My Attendance',
    sectionLabel: 'My Attendance',
  },
  announcements: {
    pageTitle: 'Announcements',
    sectionLabel: 'Announcements',
  },
  notifications: {
    pageTitle: 'Notifications',
    sectionLabel: 'Notifications',
  },
  profile: {
    pageTitle: 'My Profile',
    sectionLabel: 'My Profile',
  },
};

function resolveStudentSectionFromPath(
  pathname: string
): StudentSectionKey | null {
  const normalized = pathname.replace(/\/+$/, '') || '/student';
  if (normalized === '/student') return 'overview';
  if (normalized === '/student/classes') return 'classes';
  if (normalized === '/student/attendance') return 'attendance';
  if (normalized === '/student/announcements') return 'announcements';
  if (normalized === '/student/notifications') return 'notifications';
  if (normalized === '/student/profile' || normalized === '/student/settings') {
    return 'profile';
  }
  return null;
}

export function StudentModulePage({
  section: explicitSection,
}: {
  section?: StudentSectionKey;
} = {}) {
  const {
    user,
    studentStatus,
    studentId,
    statusReason,
    refreshSession,
    signOutUser,
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const routeSection = resolveStudentSectionFromPath(location.pathname);
  const section: StudentSectionKey = explicitSection ?? routeSection ?? 'overview';
  const meta = STUDENT_SECTION_META[section];

  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [classesLoaded, setClassesLoaded] = useState(false);
  const [attendanceLoaded, setAttendanceLoaded] = useState(false);
  const [announcementsLoaded, setAnnouncementsLoaded] = useState(false);
  const [notificationsLoaded, setNotificationsLoaded] = useState(false);
  const [initialWaitExpired, setInitialWaitExpired] = useState(false);
  const [rtdbUnreadCount, setRtdbUnreadCount] = useState<number | null>(null);
  const [liveClass, setLiveClass] = useState<LiveClassState | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [retryingSync, setRetryingSync] = useState(false);

  const [resendingEmail, setResendingEmail] = useState(false);
  const [refreshingStatus, setRefreshingStatus] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{
    tone: 'info' | 'success' | 'error';
    message: string;
  } | null>(null);

  const activeUid = user?.uid ?? null;
  const emailVerified = Boolean(user?.emailVerified);
  const rawProfileOrSessionStatus =
    profile?.accountStatus &&
    !(emailVerified && profile.accountStatus === 'EMAIL_VERIFICATION_PENDING')
      ? profile.accountStatus
      : studentStatus;
  const resolvedAccountStatus: StudentAccountStatus = !emailVerified
    ? 'EMAIL_VERIFICATION_PENDING'
    : rawProfileOrSessionStatus === 'EMAIL_VERIFICATION_PENDING' ||
        !rawProfileOrSessionStatus
      ? 'AWAITING_APPROVAL'
      : rawProfileOrSessionStatus;
  const resolvedReason = profile?.statusReason ?? statusReason;
  const isApproved = emailVerified && resolvedAccountStatus === 'APPROVED';

  const sectionReady = !isApproved
    ? profileLoaded
    : section === 'classes'
      ? classesLoaded
      : section === 'attendance'
        ? attendanceLoaded || classesLoaded
        : section === 'announcements'
          ? announcementsLoaded
          : section === 'notifications'
            ? notificationsLoaded
            : section === 'profile'
              ? profileLoaded
              : profileLoaded || classesLoaded || attendanceLoaded;

  const isBusyLoading = Boolean(activeUid) && !initialWaitExpired && !sectionReady;
  const { showLoader: showProfileLoader, progress: profileProgress } =
    useSmoothLoading(isBusyLoading, { maxWaitMs: 4_500 });

  useEffect(() => {
    if (!activeUid) return;

    let active = true;
    const waitCapTimer = window.setTimeout(() => {
      if (active) setInitialWaitExpired(true);
    }, 3_500);

    const handleSyncError = (err: Error) => {
      reportRuntimeIssue(
        'student-profile-sync',
        'firestore-rules',
        'Student Firestore subscription failed',
        err,
        'Check firestore.rules for student permissions and verify your Firebase Auth session.'
      );
      if (active) {
        setSyncError(getReadableAuthError(err));
        setRetryingSync(false);
      }
    };

    const unsubProfile = subscribeToStudentProfile(
      activeUid,
      (data) => {
        if (!active) return;
        setProfile(data);
        setProfileLoaded(true);
        setSyncError(null);
        setRetryingSync(false);
      },
      (err) => {
        handleSyncError(err);
        if (active) setProfileLoaded(true);
      }
    );

    const unsubNotifications = emailVerified
      ? subscribeToStudentNotifications(
          activeUid,
          (items) => {
            if (!active) return;
            setNotifications(items);
            setNotificationsLoaded(true);
          },
          (err) => {
            handleSyncError(err);
            if (active) setNotificationsLoaded(true);
          }
        )
      : (() => {
          setNotificationsLoaded(true);
          return () => {};
        })();

    const unsubRtdbUnread = subscribeToUnreadNotificationCount(
      activeUid,
      (count) => {
        if (active) setRtdbUnreadCount(count);
      }
    );

    const unsubForegroundPush = subscribeForegroundPushMessages((payload) => {
      showToast({
        tone: 'info',
        title: payload.title,
        description: payload.body,
      });
    });

    const unsubSwNav = subscribeServiceWorkerNavigation((route) => {
      navigate(route);
    });

    const prefetchTimer = window.setTimeout(() => {
      void import('./StudentClassesSection').catch(() => undefined);
      void import('./StudentAnnouncementsSection').catch(() => undefined);
      void import('./StudentNotificationsSection').catch(() => undefined);
      void import('./StudentProfileSection').catch(() => undefined);
    }, 150);

    return () => {
      active = false;
      window.clearTimeout(prefetchTimer);
      window.clearTimeout(waitCapTimer);
      unsubProfile();
      unsubNotifications();
      unsubRtdbUnread();
      unsubForegroundPush();
      unsubSwNav();
    };
  }, [activeUid, emailVerified, navigate, showToast]);

  useEffect(() => {
    if (!activeUid || !isApproved) {
      return undefined;
    }

    let active = true;
    const handleSyncError = (err: Error) => {
      reportRuntimeIssue(
        'student-module-sync',
        'firestore-rules',
        'Student module Firestore subscription failed',
        err,
        'Check firestore.rules for classes, attendance, and announcements.'
      );
      if (active) {
        setSyncError(getReadableAuthError(err));
        setRetryingSync(false);
      }
    };

    const unsubClasses = subscribeToProgrammeClasses(
      (data) => {
        if (!active) return;
        setClasses(data);
        setClassesLoaded(true);
        setSyncError(null);
        setRetryingSync(false);
      },
      (err) => {
        handleSyncError(err);
        if (active) setClassesLoaded(true);
      }
    );
    const unsubAttendance = subscribeToStudentAttendance(
      activeUid,
      (data) => {
        if (!active) return;
        setAttendance(data);
        setAttendanceLoaded(true);
        setSyncError(null);
        setRetryingSync(false);
      },
      (err) => {
        handleSyncError(err);
        if (active) setAttendanceLoaded(true);
      }
    );
    const unsubAnnouncements = subscribeToPublishedAnnouncements(
      (data) => {
        if (!active) return;
        setAnnouncements(data);
        setAnnouncementsLoaded(true);
      },
      (err) => {
        handleSyncError(err);
        if (active) setAnnouncementsLoaded(true);
      }
    );
    const unsubLiveClass = subscribeToLiveClassState(setLiveClass);

    return () => {
      active = false;
      unsubClasses();
      unsubAttendance();
      unsubAnnouncements();
      unsubLiveClass();
    };
  }, [activeUid, isApproved]);

  const handleRetrySync = () => {
    setSyncError(null);
    setRetryingSync(true);
    void forceRefreshApiChannels().finally(() => {
      setRetryingSync(false);
    });
  };

  const firestoreUnreadCount = notifications.filter((item) => !item.read).length;
  const unreadCount = notificationsLoaded
    ? firestoreUnreadCount
    : (rtdbUnreadCount ?? firestoreUnreadCount);

  const handleResendVerification = async () => {
    setStatusFeedback(null);
    setResendingEmail(true);
    try {
      await resendVerificationEmail();
      setStatusFeedback({
        tone: 'success',
        message: `Verification link sent to ${user?.email}. Open your inbox and click the link, then tap Refresh Status.`,
      });
      showToast({
        tone: 'success',
        title: 'Verification email sent',
        description: 'Check your email inbox and spam folder.',
      });
    } catch (error) {
      setStatusFeedback({
        tone: 'error',
        message: getReadableAuthError(error),
      });
    } finally {
      setResendingEmail(false);
    }
  };

  const handleRefreshVerification = async () => {
    setStatusFeedback(null);
    setRefreshingStatus(true);
    try {
      await refreshSession();
      if (user) {
        await forceRefreshApiChannels([`student-profile:${user.uid}`]);
      }
      setStatusFeedback({
        tone: 'info',
        message: 'Account status checked.',
      });
    } catch (error) {
      setStatusFeedback({
        tone: 'error',
        message: getReadableAuthError(error),
      });
    } finally {
      setRefreshingStatus(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOutUser();
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  const lockBannerMeta = (() => {
    if (!emailVerified || resolvedAccountStatus === 'EMAIL_VERIFICATION_PENDING') {
      return {
        badgeLabel: 'Email Verification Pending',
        badgeTone: 'warning' as const,
        heading: 'Email verification required',
        description: `Verification link sent to ${user?.email || 'your email'}.`,
      };
    }
    if (resolvedAccountStatus === 'AWAITING_APPROVAL') {
      return {
        badgeLabel: 'Pending Approval',
        badgeTone: 'info' as const,
        heading: 'Application pending instructor approval',
        description: 'Your email is verified. Access begins once approved.',
      };
    }
    if (resolvedAccountStatus === 'REJECTED') {
      return {
        badgeLabel: 'Not Approved',
        badgeTone: 'danger' as const,
        heading: 'Application not approved',
        description: 'Contact a programme instructor for assistance.',
      };
    }
    return {
      badgeLabel: 'Suspended',
      badgeTone: 'danger' as const,
      heading: 'Account suspended',
      description: 'Contact a programme instructor to restore access.',
    };
  })();

  if (!explicitSection && routeSection === null) {
    return <Navigate to="/student" replace />;
  }

  return (
    <DashboardLayout
      role="STUDENT"
      pageTitle={meta.pageTitle}
      sectionLabel={meta.sectionLabel}
      unreadNotifications={unreadCount}
      navigationLocked={!isApproved}
    >
      <FirebaseConfigNotice compact />

      {syncError ? (
        <AlertBanner
          tone="error"
          message={syncError}
          action={
            <Button
              size="sm"
              variant="outline"
              loading={retryingSync}
              onClick={handleRetrySync}
            >
              {!retryingSync ? (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              ) : null}
              <span>{retryingSync ? 'Retrying...' : 'Retry'}</span>
            </Button>
          }
        />
      ) : null}

      {!showProfileLoader && !isApproved ? (
        <Card padding="md" className="border-[#DBEAFE] bg-white">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Lock className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                <StatusBadge
                  label={lockBannerMeta.badgeLabel}
                  tone={lockBannerMeta.badgeTone}
                />
              </div>
              <h2 className="font-display text-lg font-bold text-[#102A43]">
                {lockBannerMeta.heading}
              </h2>
              <p className="text-sm leading-relaxed text-[#475569]">
                {lockBannerMeta.description}
              </p>
              {resolvedReason ? (
                <p className="text-xs font-medium text-[#102A43]">
                  Instructor Note: {resolvedReason}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!emailVerified ||
              resolvedAccountStatus === 'EMAIL_VERIFICATION_PENDING' ? (
                <>
                  <Button
                    size="sm"
                    onClick={() => void handleResendVerification()}
                    loading={resendingEmail}
                    disabled={refreshingStatus || signingOut}
                  >
                    {!resendingEmail ? (
                      <MailCheck className="h-4 w-4" aria-hidden="true" />
                    ) : null}
                    <span>
                      {resendingEmail ? 'Sending...' : 'Resend Verification Link'}
                    </span>
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleRefreshVerification()}
                    loading={refreshingStatus}
                    disabled={resendingEmail || signingOut}
                  >
                    {!refreshingStatus ? (
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    ) : null}
                    <span>
                      {refreshingStatus ? 'Checking...' : 'Refresh Status'}
                    </span>
                  </Button>
                </>
              ) : resolvedAccountStatus === 'AWAITING_APPROVAL' ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleRefreshVerification()}
                  loading={refreshingStatus}
                  disabled={signingOut}
                >
                  {!refreshingStatus ? (
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  ) : null}
                  <span>
                    {refreshingStatus ? 'Checking...' : 'Check Approval Status'}
                  </span>
                </Button>
              ) : null}

              <Button
                size="sm"
                variant="outline"
                loading={signingOut}
                disabled={signingOut}
                onClick={() => void handleSignOut()}
              >
                {!signingOut ? (
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                ) : null}
                <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
              </Button>
            </div>
          </div>

          {statusFeedback ? (
            <div className="mt-4">
              <AlertBanner
                tone={statusFeedback.tone}
                message={statusFeedback.message}
              />
            </div>
          ) : null}
        </Card>
      ) : null}

      {showProfileLoader ? (
        <LoadingState
          title="Loading Student Dashboard"
          description="Please wait..."
          progress={profileProgress}
        />
      ) : (
        <div
          aria-disabled={!isApproved}
          inert={!isApproved ? true : undefined}
          className={
            !isApproved
              ? 'pointer-events-none select-none grayscale opacity-45'
              : undefined
          }
        >
          <Suspense
            fallback={
              <LoadingState
                title={`Loading ${meta.sectionLabel}`}
                description="Preparing section..."
              />
            }
          >
            {section === 'overview' ? (
              <StudentHomeSection
                profile={profile}
                studentId={studentId}
                accountStatus={resolvedAccountStatus}
                emailVerified={emailVerified}
                classes={classes}
                attendance={attendance}
                announcements={announcements}
                notifications={notifications}
                liveClass={liveClass}
              />
            ) : section === 'classes' ? (
              <StudentClassesSection
                classes={classes}
                attendance={attendance}
                loading={!classesLoaded && classes.length === 0}
              />
            ) : section === 'attendance' ? (
              <StudentAttendanceSection
                records={attendance}
                classes={classes}
                profile={profile}
                loading={!attendanceLoaded || !classesLoaded}
              />
            ) : section === 'announcements' ? (
              <StudentAnnouncementsSection announcements={announcements} />
            ) : section === 'notifications' ? (
              <StudentNotificationsSection notifications={notifications} />
            ) : (
              <StudentProfileSection profile={profile} studentId={studentId} />
            )}
          </Suspense>
        </div>
      )}
    </DashboardLayout>
  );
}
