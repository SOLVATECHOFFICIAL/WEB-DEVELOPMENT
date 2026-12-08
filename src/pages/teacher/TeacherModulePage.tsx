import { Suspense, lazy, useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { FirebaseConfigNotice } from '../../components/common/FirebaseConfigNotice';
import { AlertBanner, Button, LoadingState } from '../../components/ui';
import { useAuth } from '../../context/authContext';
import { useToast } from '../../context/toastContext';
import { useSmoothLoading } from '../../hooks/useSmoothLoading';
import { forceRefreshApiChannels } from '../../services/apiSubscription';
import { fetchTeacherSignupStatus } from '../../services/authService';
import { reportRuntimeIssue } from '../../services/diagnosticsService';
import {
  subscribeToAllAttendanceCodes,
  syncClosedClassAbsences,
} from '../../services/attendanceService';
import {
  subscribeForegroundPushMessages,
  subscribeServiceWorkerNavigation,
} from '../../services/pushNotificationService';
import { subscribeToUnreadNotificationCount } from '../../services/realtimeService';
import { subscribeToProgrammeClasses } from '../../services/studentService';
import {
  subscribeToAllAnnouncements,
  subscribeToAllAttendance,
  subscribeToProgrammeSettings,
  subscribeToStudentProfiles,
  subscribeToTeacherAuditLogs,
  subscribeToTeacherNotifications,
} from '../../services/teacherService';
import type {
  AnnouncementRecord,
  ApplicationSettings,
  AttendanceRecord,
  AuditLogRecord,
  ClassRecord,
  NotificationRecord,
  OnlineAttendanceCodeRecord,
  StudentProfile,
} from '../../types/programme';
import { getReadableAuthError } from '../../utils/firebaseErrors';
import { TeacherOverviewSection } from './TeacherOverviewSection';

const TeacherAnnouncementsSection = lazy(() =>
  import('./TeacherAnnouncementsSection').then((m) => ({
    default: m.TeacherAnnouncementsSection,
  }))
);
const TeacherAttendanceSection = lazy(() =>
  import('./TeacherAttendanceSection').then((m) => ({
    default: m.TeacherAttendanceSection,
  }))
);
const TeacherClassesSection = lazy(() =>
  import('./TeacherClassesSection').then((m) => ({
    default: m.TeacherClassesSection,
  }))
);
const TeacherNotificationsSection = lazy(() =>
  import('./TeacherNotificationsSection').then((m) => ({
    default: m.TeacherNotificationsSection,
  }))
);
const TeacherParticipantsPanel = lazy(() =>
  import('./TeacherParticipantsPanel').then((m) => ({
    default: m.TeacherParticipantsPanel,
  }))
);
const TeacherReportsSection = lazy(() =>
  import('./TeacherReportsSection').then((m) => ({
    default: m.TeacherReportsSection,
  }))
);
const TeacherSettingsPanel = lazy(() =>
  import('./TeacherSettingsPanel').then((m) => ({
    default: m.TeacherSettingsPanel,
  }))
);

export type TeacherSectionKey =
  | 'overview'
  | 'participants'
  | 'classes'
  | 'attendance'
  | 'announcements'
  | 'notifications'
  | 'reports'
  | 'settings';

const TEACHER_SECTION_META: Record<
  TeacherSectionKey,
  {
    pageTitle: string;
    sectionLabel: string;
  }
> = {
  overview: {
    pageTitle: 'Teacher Admin Dashboard',
    sectionLabel: 'Overview',
  },
  participants: {
    pageTitle: 'Participants & Applications',
    sectionLabel: 'Participants',
  },
  classes: {
    pageTitle: 'Class Management',
    sectionLabel: 'Classes',
  },
  attendance: {
    pageTitle: 'Attendance Management',
    sectionLabel: 'Attendance',
  },
  announcements: {
    pageTitle: 'Announcements',
    sectionLabel: 'Announcements',
  },
  notifications: {
    pageTitle: 'Notifications',
    sectionLabel: 'Notifications',
  },
  reports: {
    pageTitle: 'Attendance Reports',
    sectionLabel: 'Reports',
  },
  settings: {
    pageTitle: 'Application Settings',
    sectionLabel: 'Settings',
  },
};

const CLOSED_ABSENCE_SYNC_COOLDOWN_MS = 60_000;
const TEACHER_SIGNUP_STATUS_TTL_MS = 5 * 60_000;

let lastClosedAbsenceSyncAt = 0;
let cachedTeacherSignupStatus: {
  seatsFull: boolean;
  teacherCount: number;
  fetchedAt: number;
} | null = null;

function resolveTeacherSectionFromPath(
  pathname: string
): TeacherSectionKey | null {
  const normalized = pathname.replace(/\/+$/, '') || '/teacher';
  if (normalized === '/teacher') return 'overview';
  if (normalized === '/teacher/participants') return 'participants';
  if (normalized === '/teacher/classes') return 'classes';
  if (normalized === '/teacher/attendance') return 'attendance';
  if (normalized === '/teacher/announcements') return 'announcements';
  if (normalized === '/teacher/notifications') return 'notifications';
  if (normalized === '/teacher/reports') return 'reports';
  if (normalized === '/teacher/settings') return 'settings';
  return null;
}

export function TeacherModulePage({
  section: explicitSection,
}: {
  section?: TeacherSectionKey;
} = {}) {
  const { user, canManageTeachers } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const routeSection = resolveTeacherSectionFromPath(location.pathname);
  const section: TeacherSectionKey = explicitSection ?? routeSection ?? 'overview';
  const meta = TEACHER_SECTION_META[section];

  const [profiles, setProfiles] = useState<StudentProfile[]>([]);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [attendanceCodes, setAttendanceCodes] = useState<
    OnlineAttendanceCodeRecord[]
  >([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [profilesLoaded, setProfilesLoaded] = useState(false);
  const [classesLoaded, setClassesLoaded] = useState(false);
  const [attendanceLoaded, setAttendanceLoaded] = useState(false);
  const [announcementsLoaded, setAnnouncementsLoaded] = useState(false);
  const [notificationsLoaded, setNotificationsLoaded] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [initialWaitExpired, setInitialWaitExpired] = useState(false);
  const [rtdbUnreadCount, setRtdbUnreadCount] = useState<number | null>(null);
  const [settings, setSettings] = useState<ApplicationSettings | null>(null);
  const [teacherSeatsFull, setTeacherSeatsFull] = useState<boolean>(() => {
    if (
      cachedTeacherSignupStatus &&
      Date.now() - cachedTeacherSignupStatus.fetchedAt < TEACHER_SIGNUP_STATUS_TTL_MS
    ) {
      return cachedTeacherSignupStatus.seatsFull;
    }
    return false;
  });
  const [teacherCount, setTeacherCount] = useState<number>(() => {
    if (
      cachedTeacherSignupStatus &&
      Date.now() - cachedTeacherSignupStatus.fetchedAt < TEACHER_SIGNUP_STATUS_TTL_MS
    ) {
      return cachedTeacherSignupStatus.teacherCount;
    }
    return 1;
  });
  const [syncError, setSyncError] = useState<string | null>(null);
  const [retryingSync, setRetryingSync] = useState(false);

  const activeSectionReady =
    section === 'classes'
      ? classesLoaded
      : section === 'attendance'
        ? attendanceLoaded || classesLoaded
        : section === 'announcements'
          ? announcementsLoaded
          : section === 'notifications'
            ? notificationsLoaded
            : section === 'settings'
              ? settingsLoaded
              : section === 'participants'
                ? profilesLoaded
                : profilesLoaded || classesLoaded || attendanceLoaded;

  const activeUid = user?.uid ?? null;
  const isBusyLoading = Boolean(activeUid) && !initialWaitExpired && !activeSectionReady;
  const { showLoader, progress } = useSmoothLoading(isBusyLoading, {
    maxWaitMs: 4_500,
  });

  useEffect(() => {
    if (!activeUid) return undefined;

    let active = true;
    const waitCapTimer = window.setTimeout(() => {
      if (active) setInitialWaitExpired(true);
    }, 3_500);

    const handleSyncError = (error: Error) => {
      reportRuntimeIssue(
        'teacher-firestore-sync',
        'firestore-rules',
        'Teacher dashboard Firestore subscription failed',
        error,
        'Check firestore.rules for teacher permissions and verify your Firebase Auth session.'
      );
      if (active) {
        setSyncError(getReadableAuthError(error));
        setRetryingSync(false);
      }
    };

    const unsubProfiles = subscribeToStudentProfiles(
      (data) => {
        if (!active) return;
        // Teachers must never appear in the student participant list
        setProfiles(data.filter((item) => item.uid !== activeUid));
        setProfilesLoaded(true);
        setSyncError(null);
        setRetryingSync(false);
      },
      (error) => {
        handleSyncError(error);
        if (active) setProfilesLoaded(true);
      }
    );

    const unsubClasses = subscribeToProgrammeClasses(
      (data) => {
        if (!active) return;
        setClasses(data);
        setClassesLoaded(true);
        setSyncError(null);
        setRetryingSync(false);
      },
      (error) => {
        handleSyncError(error);
        if (active) setClassesLoaded(true);
      }
    );

    const unsubAttendance = subscribeToAllAttendance(
      (data) => {
        if (!active) return;
        setAttendance(data);
        setAttendanceLoaded(true);
        setSyncError(null);
        setRetryingSync(false);
      },
      (error) => {
        handleSyncError(error);
        if (active) setAttendanceLoaded(true);
      }
    );

    const unsubAttendanceCodes = subscribeToAllAttendanceCodes(
      (data) => {
        if (active) setAttendanceCodes(data);
      },
      handleSyncError
    );

    const unsubAnnouncements = subscribeToAllAnnouncements(
      (data) => {
        if (!active) return;
        setAnnouncements(data);
        setAnnouncementsLoaded(true);
        setSyncError(null);
        setRetryingSync(false);
      },
      (error) => {
        handleSyncError(error);
        if (active) setAnnouncementsLoaded(true);
      }
    );

    const unsubAuditLogs = subscribeToTeacherAuditLogs(
      (data) => {
        if (active) setAuditLogs(data);
      },
      handleSyncError
    );

    const unsubSettings = subscribeToProgrammeSettings(
      (data) => {
        if (!active) return;
        setSettings(data);
        setSettingsLoaded(true);
      },
      (error) => {
        handleSyncError(error);
        if (active) setSettingsLoaded(true);
      }
    );

    const unsubNotifications = subscribeToTeacherNotifications(
      activeUid,
      (data) => {
        if (!active) return;
        setNotifications(data);
        setNotificationsLoaded(true);
      },
      (error) => {
        handleSyncError(error);
        if (active) setNotificationsLoaded(true);
      }
    );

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
      void import('./TeacherParticipantsPanel').catch(() => undefined);
      void import('./TeacherClassesSection').catch(() => undefined);
      void import('./TeacherAttendanceSection').catch(() => undefined);
      void import('./TeacherAnnouncementsSection').catch(() => undefined);
      void import('./TeacherNotificationsSection').catch(() => undefined);
      void import('./TeacherSettingsPanel').catch(() => undefined);
    }, 150);

    if (canManageTeachers) {
      const now = Date.now();
      if (
        !cachedTeacherSignupStatus ||
        now - cachedTeacherSignupStatus.fetchedAt >= TEACHER_SIGNUP_STATUS_TTL_MS
      ) {
        void fetchTeacherSignupStatus()
          .then((status) => {
            if (!active) return;
            const resolvedCount =
              typeof status.teacherCount === 'number' && status.teacherCount > 0
                ? status.teacherCount
                : 1;
            cachedTeacherSignupStatus = {
              seatsFull: status.seatsFull,
              teacherCount: resolvedCount,
              fetchedAt: Date.now(),
            };
            setTeacherSeatsFull(status.seatsFull);
            setTeacherCount(resolvedCount);
          })
          .catch((err) => {
            reportRuntimeIssue(
              'teacher-signup-status-refresh',
              'api',
              'Failed to fetch teacher signup status',
              err
            );
          });
      }
    }

    let absenceSyncTimer: number | null = null;
    const nowMs = Date.now();
    if (nowMs - lastClosedAbsenceSyncAt >= CLOSED_ABSENCE_SYNC_COOLDOWN_MS) {
      lastClosedAbsenceSyncAt = nowMs;
      absenceSyncTimer = window.setTimeout(() => {
        if (!active) return;
        void syncClosedClassAbsences().catch((err) => {
          lastClosedAbsenceSyncAt = 0;
          reportRuntimeIssue(
            'sync-closed-absences',
            'runtime',
            'syncClosedClassAbsences failed',
            err
          );
        });
      }, 1_500);
    }

    return () => {
      active = false;
      window.clearTimeout(prefetchTimer);
      if (absenceSyncTimer !== null) window.clearTimeout(absenceSyncTimer);
      window.clearTimeout(waitCapTimer);
      unsubProfiles();
      unsubClasses();
      unsubAttendance();
      unsubAttendanceCodes();
      unsubAnnouncements();
      unsubAuditLogs();
      unsubSettings();
      unsubNotifications();
      unsubRtdbUnread();
      unsubForegroundPush();
      unsubSwNav();
    };
  }, [activeUid, canManageTeachers, navigate, showToast]);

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

  if (!explicitSection && routeSection === null) {
    return <Navigate to="/teacher" replace />;
  }

  return (
    <DashboardLayout
      role="TEACHER_ADMIN"
      pageTitle={meta.pageTitle}
      sectionLabel={meta.sectionLabel}
      unreadNotifications={unreadCount}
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

      {showLoader ? (
        <LoadingState
          title="Loading Teacher Dashboard"
          description="Please wait..."
          progress={progress}
        />
      ) : (
        <Suspense
          fallback={
            <LoadingState
              title={`Loading ${meta.sectionLabel}`}
              description="Preparing workspace..."
            />
          }
        >
          {section === 'overview' ? (
            <TeacherOverviewSection
              profiles={profiles}
              classes={classes}
              attendance={attendance}
              announcements={announcements}
              auditLogs={auditLogs}
              settings={settings}
              teacherSeatsFull={teacherSeatsFull || Boolean(settings?.teacherSeatsFull)}
              teacherCount={teacherCount}
              loading={!profilesLoaded && !classesLoaded && !attendanceLoaded}
            />
          ) : section === 'participants' ? (
            <TeacherParticipantsPanel
              profiles={profiles}
              auditLogs={auditLogs}
              loading={!profilesLoaded && profiles.length === 0}
              onRefresh={() =>
                forceRefreshApiChannels([
                  'teacher-students',
                  'teacher-audit-logs',
                ])
              }
            />
          ) : section === 'classes' ? (
            <TeacherClassesSection
              classes={classes}
              attendance={attendance}
              attendanceCodes={attendanceCodes}
              profiles={profiles}
              settings={settings}
              loading={!classesLoaded && classes.length === 0}
            />
          ) : section === 'attendance' ? (
            <TeacherAttendanceSection
              attendance={attendance}
              attendanceCodes={attendanceCodes}
              classes={classes}
              profiles={profiles}
              loading={!attendanceLoaded && attendance.length === 0}
            />
          ) : section === 'announcements' ? (
            <TeacherAnnouncementsSection
              announcements={announcements}
              loading={!announcementsLoaded && announcements.length === 0}
            />
          ) : section === 'notifications' ? (
            <TeacherNotificationsSection
              notifications={notifications}
              loading={!notificationsLoaded && notifications.length === 0}
            />
          ) : section === 'reports' ? (
            <TeacherReportsSection
              profiles={profiles}
              classes={classes}
              attendance={attendance}
              teacherCount={teacherCount}
              loading={!profilesLoaded && !classesLoaded && !attendanceLoaded}
            />
          ) : (
            <TeacherSettingsPanel sharedSettings={settings} />
          )}
        </Suspense>
      )}
    </DashboardLayout>
  );
}
