import { Suspense, lazy, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
  syncExistingPushTokenIfGranted,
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
const TeacherOverviewSection = lazy(() =>
  import('./TeacherOverviewSection').then((m) => ({
    default: m.TeacherOverviewSection,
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

export function TeacherModulePage({ section }: { section: TeacherSectionKey }) {
  const { user, canManageTeachers } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();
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

  const isBusyLoading = Boolean(user) && !initialWaitExpired && !activeSectionReady;
  const { showLoader, progress } = useSmoothLoading(isBusyLoading, {
    maxWaitMs: 8_000,
  });

  useEffect(() => {
    if (!user) return undefined;

    let active = true;
    const waitCapTimer = window.setTimeout(() => {
      if (active) setInitialWaitExpired(true);
    }, 6_000);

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
        setProfiles(data.filter((item) => item.uid !== user.uid));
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
      user.uid,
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
      user.uid,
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

    void syncExistingPushTokenIfGranted().catch(() => undefined);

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

    const nowMs = Date.now();
    if (nowMs - lastClosedAbsenceSyncAt >= CLOSED_ABSENCE_SYNC_COOLDOWN_MS) {
      lastClosedAbsenceSyncAt = nowMs;
      void syncClosedClassAbsences().catch((err) => {
        lastClosedAbsenceSyncAt = 0;
        reportRuntimeIssue(
          'sync-closed-absences',
          'runtime',
          'syncClosedClassAbsences failed',
          err
        );
      });
    }

    return () => {
      active = false;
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
  }, [user, canManageTeachers, navigate, showToast]);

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
