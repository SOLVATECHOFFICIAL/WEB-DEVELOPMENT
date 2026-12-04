import { useEffect, useState } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { FirebaseConfigNotice } from '../../components/common/FirebaseConfigNotice';
import { AlertBanner, LoadingState } from '../../components/ui';
import { useAuth } from '../../context/authContext';
import { useSmoothLoading } from '../../hooks/useSmoothLoading';
import { syncClosedClassAbsences } from '../../services/attendanceService';
import { subscribeToLiveClassState } from '../../services/realtimeService';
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
import { StudentAnnouncementsSection } from './StudentAnnouncementsSection';
import { StudentAttendanceSection } from './StudentAttendanceSection';
import { StudentClassesSection } from './StudentClassesSection';
import { StudentHomeSection } from './StudentHomeSection';
import { StudentNotificationsSection } from './StudentNotificationsSection';
import { StudentProfileSection } from './StudentProfileSection';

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
  const meta = STUDENT_SECTION_META[section];

  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [liveClass, setLiveClass] = useState<LiveClassState | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const { showLoader: showProfileLoader, progress: profileProgress } =
    useSmoothLoading(loadingProfile);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;

    const handleSyncError = (err: Error) => {
      setSyncError(getReadableAuthError(err));
    };

    const unsubProfile = subscribeToStudentProfile(
      user.uid,
      (data) => {
        setProfile(data);
        setLoadingProfile(false);
      },
      (err) => {
        handleSyncError(err);
        setLoadingProfile(false);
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
      setNotifications,
      handleSyncError
    );
    const unsubLiveClass = subscribeToLiveClassState(setLiveClass);

    void syncClosedClassAbsences().catch(() => undefined);

    return () => {
      unsubProfile();
      unsubClasses();
      unsubAttendance();
      unsubAnnouncements();
      unsubNotifications();
      unsubLiveClass();
    };
  }, [user]);

  const unreadCount = notifications.filter((item) => !item.read).length;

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
      ) : section === 'overview' ? (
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
    </DashboardLayout>
  );
}
