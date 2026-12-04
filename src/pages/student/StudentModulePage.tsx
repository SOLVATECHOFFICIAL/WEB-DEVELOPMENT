import { Suspense, lazy, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { FirebaseConfigNotice } from '../../components/common/FirebaseConfigNotice';
import { AlertBanner, LoadingState } from '../../components/ui';
import { useAuth } from '../../context/authContext';
import { useToast } from '../../context/toastContext';
import { useSmoothLoading } from '../../hooks/useSmoothLoading';
import { syncClosedClassAbsences } from '../../services/attendanceService';
import {
  subscribeForegroundPushMessages,
  subscribeServiceWorkerNavigation,
  syncExistingPushTokenIfGranted,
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
  StudentProfile,
} from '../../types/programme';
import { getReadableAuthError } from '../../utils/firebaseErrors';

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
const StudentHomeSection = lazy(() =>
  import('./StudentHomeSection').then((m) => ({
    default: m.StudentHomeSection,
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

export function StudentModulePage({ section }: { section: StudentSectionKey }) {
  const { user, studentId } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const meta = STUDENT_SECTION_META[section];

  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [notificationsLoaded, setNotificationsLoaded] = useState(false);
  const [rtdbUnreadCount, setRtdbUnreadCount] = useState<number | null>(null);
  const [liveClass, setLiveClass] = useState<LiveClassState | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const { showLoader: showProfileLoader, progress: profileProgress } =
    useSmoothLoading(loadingProfile);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;

    let active = true;
    const handleSyncError = (err: Error) => {
      if (active) setSyncError(getReadableAuthError(err));
    };

    const unsubProfile = subscribeToStudentProfile(
      user.uid,
      (data) => {
        if (!active) return;
        setProfile(data);
        setLoadingProfile(false);
      },
      (err) => {
        handleSyncError(err);
        if (active) setLoadingProfile(false);
      }
    );

    const unsubClasses = subscribeToProgrammeClasses(setClasses, handleSyncError);
    const unsubAttendance = subscribeToStudentAttendance(
      user.uid,
      setAttendance,
      handleSyncError
    );
    const unsubAnnouncements = subscribeToPublishedAnnouncements(
      setAnnouncements,
      handleSyncError
    );
    const unsubNotifications = subscribeToStudentNotifications(
      user.uid,
      (items) => {
        if (!active) return;
        setNotifications(items);
        setNotificationsLoaded(true);
      },
      handleSyncError
    );
    const unsubRtdbUnread = subscribeToUnreadNotificationCount(
      user.uid,
      (count) => {
        if (active) setRtdbUnreadCount(count);
      }
    );
    const unsubLiveClass = subscribeToLiveClassState(setLiveClass);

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
    void syncClosedClassAbsences().catch(() => undefined);

    return () => {
      active = false;
      unsubProfile();
      unsubClasses();
      unsubAttendance();
      unsubAnnouncements();
      unsubNotifications();
      unsubRtdbUnread();
      unsubLiveClass();
      unsubForegroundPush();
      unsubSwNav();
    };
  }, [user, navigate, showToast]);

  const firestoreUnreadCount = notifications.filter((item) => !item.read).length;
  const unreadCount = notificationsLoaded
    ? firestoreUnreadCount
    : (rtdbUnreadCount ?? firestoreUnreadCount);

  return (
    <DashboardLayout
      role="STUDENT"
      pageTitle={meta.pageTitle}
      sectionLabel={meta.sectionLabel}
      unreadNotifications={unreadCount}
    >
      <FirebaseConfigNotice compact />

      {syncError ? <AlertBanner tone="error" message={syncError} /> : null}

      {showProfileLoader ? (
        <LoadingState
          title="Loading Student Dashboard"
          description="Please wait..."
          progress={profileProgress}
        />
      ) : (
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
              classes={classes}
              attendance={attendance}
              announcements={announcements}
              notifications={notifications}
              liveClass={liveClass}
            />
          ) : section === 'classes' ? (
            <StudentClassesSection classes={classes} attendance={attendance} />
          ) : section === 'attendance' ? (
            <StudentAttendanceSection
              records={attendance}
              classes={classes}
              profile={profile}
            />
          ) : section === 'announcements' ? (
            <StudentAnnouncementsSection announcements={announcements} />
          ) : section === 'notifications' ? (
            <StudentNotificationsSection notifications={notifications} />
          ) : (
            <StudentProfileSection profile={profile} studentId={studentId} />
          )}
        </Suspense>
      )}
    </DashboardLayout>
  );
}
