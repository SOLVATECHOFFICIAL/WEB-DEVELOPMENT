import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  createApiSignalSubscription,
  emitAppRefreshEvent,
} from './apiSubscription';
import {
  NOTIFICATIONS_UPDATED_EVENT,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from './notificationService';
import {
  subscribeToLiveStatePath,
  subscribeToUnreadNotificationCount,
} from './realtimeService';
import {
  deduplicateAttendanceRecords,
  getAttendanceWindowState,
  isStudentEligibleForClass,
} from '../../shared/attendance';
import {
  getLagosNow,
  resolveEffectiveClassStatus,
} from '../../shared/classSchedule';
import { auth, db } from '../lib/firebase';
import type {
  AnnouncementRecord,
  AttendanceRecord,
  ClassRecord,
  NotificationRecord,
  StudentProfile,
} from '../types/programme';
import { parseApiResponse } from '../utils/apiResponse';
import { AuthDomainError } from '../utils/firebaseErrors';

export const CLASSES_UPDATED_EVENT = 'webdev-classes-updated';
export const ANNOUNCEMENTS_UPDATED_EVENT = 'webdev-announcements-updated';
export const ATTENDANCE_UPDATED_EVENT = 'webdev-attendance-updated';
export const STUDENT_PROFILE_UPDATED_EVENT = 'webdev-student-profile-updated';

export interface StudentPersonalProfileUpdate {
  firstName: string;
  middleName?: string;
  surname: string;
  whatsappNumber: string;
}

export interface AttendanceSummaryStats {
  presentCount: number;
  absentCount: number;
  excusedCorrectedCount: number;
  heldClassesCount: number;
  percentage: number;
}

export function subscribeToStudentProfile(
  uid: string,
  onData: (profile: StudentProfile | null) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!uid) {
    onData(null);
    return () => {};
  }

  return createApiSignalSubscription<
    { profile?: StudentProfile | null },
    StudentProfile | null
  >({
    cacheKey: `student-profile:${uid}`,
    endpoint: '/api/student/profile',
    appendRefreshOnSignal: false,
    mapResponse: (payload) => payload.profile ?? null,
    onData,
    onError,
    windowEvents: [STUDENT_PROFILE_UPDATED_EVENT],
    subscribeRtdbSignal: (onTrigger) =>
      subscribeToUnreadNotificationCount(uid, () => onTrigger()),
    createFirestoreFallback: () => {
      if (!db) {
        onData(null);
        return () => {};
      }

      return onSnapshot(
        doc(db, 'studentProfiles', uid),
        (snapshot) => {
          onData(
            snapshot.exists() ? (snapshot.data() as StudentProfile) : null
          );
        },
        (error) => {
          onError?.(error);
        }
      );
    },
  });
}

function sortClassesList(items: ClassRecord[]): ClassRecord[] {
  const sorted = [...items];
  sorted.sort((a, b) => {
    const keyA = `${a.scheduledDate || ''}T${a.startTime || ''}|${a.createdAt || ''}`;
    const keyB = `${b.scheduledDate || ''}T${b.startTime || ''}|${b.createdAt || ''}`;
    return keyB.localeCompare(keyA);
  });
  return sorted;
}

export function subscribeToProgrammeClasses(
  onData: (classes: ClassRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return createApiSignalSubscription<{ classes?: ClassRecord[] }, ClassRecord[]>({
    cacheKey: 'programme-classes',
    endpoint: '/api/classes',
    mapResponse: (payload) => sortClassesList(payload.classes ?? []),
    onData,
    onError,
    windowEvents: [CLASSES_UPDATED_EVENT],
    subscribeRtdbSignal: (onTrigger) =>
      subscribeToLiveStatePath('liveState/classesUpdatedAt', () => onTrigger()),
    createFirestoreFallback: () => {
      if (!db) {
        onData([]);
        return () => {};
      }

      const q = query(
        collection(db, 'classes'),
        orderBy('scheduledDate', 'desc'),
        limit(120)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const items = snapshot.docs.map((docSnap) => ({
            ...(docSnap.data() as ClassRecord),
            id: docSnap.id,
          }));
          onData(sortClassesList(items));
        },
        (error) => {
          onError?.(error);
        }
      );
    },
  });
}

function sortStudentAttendanceList(
  items: AttendanceRecord[]
): AttendanceRecord[] {
  const sorted = [...items];
  sorted.sort((a, b) => {
    const tsA = Date.parse(a.correctedAt || a.markedAt || '') || 0;
    const tsB = Date.parse(b.correctedAt || b.markedAt || '') || 0;
    if (tsB !== tsA) return tsB - tsA;
    return (b.classDate || '').localeCompare(a.classDate || '');
  });
  return sorted;
}

export function subscribeToStudentAttendance(
  uid: string,
  onData: (records: AttendanceRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!uid) {
    onData([]);
    return () => {};
  }

  return createApiSignalSubscription<
    { records?: AttendanceRecord[] },
    AttendanceRecord[]
  >({
    cacheKey: `student-attendance:${uid}`,
    endpoint: '/api/student/attendance',
    appendRefreshOnSignal: false,
    mapResponse: (payload) => sortStudentAttendanceList(payload.records ?? []),
    onData,
    onError,
    windowEvents: [ATTENDANCE_UPDATED_EVENT, CLASSES_UPDATED_EVENT],
    subscribeRtdbSignal: (onTrigger) =>
      subscribeToLiveStatePath('liveState/attendanceUpdatedAt', () =>
        onTrigger()
      ),
    createFirestoreFallback: () => {
      if (!db) {
        onData([]);
        return () => {};
      }

      const q = query(
        collection(db, 'attendance'),
        where('studentUid', '==', uid),
        limit(300)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const items = snapshot.docs.map((docSnap) => ({
            ...(docSnap.data() as AttendanceRecord),
            id: docSnap.id,
          }));
          onData(sortStudentAttendanceList(items));
        },
        (error) => {
          onError?.(error);
        }
      );
    },
  });
}

function sortAnnouncementsList(
  items: AnnouncementRecord[]
): AnnouncementRecord[] {
  const sorted = [...items];
  sorted.sort((a, b) => {
    const tsA = Date.parse(a.publishedAt || a.updatedAt || a.createdAt || '') || 0;
    const tsB = Date.parse(b.publishedAt || b.updatedAt || b.createdAt || '') || 0;
    if (tsB !== tsA) return tsB - tsA;
    const dateA = a.publishedAt || a.updatedAt || a.createdAt || '';
    const dateB = b.publishedAt || b.updatedAt || b.createdAt || '';
    return dateB.localeCompare(dateA);
  });
  return sorted;
}

export function subscribeToPublishedAnnouncements(
  onData: (announcements: AnnouncementRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return createApiSignalSubscription<
    { announcements?: AnnouncementRecord[] },
    AnnouncementRecord[]
  >({
    cacheKey: 'student-announcements',
    endpoint: '/api/announcements',
    mapResponse: (payload) =>
      sortAnnouncementsList(
        (payload.announcements ?? []).filter((item) => item.published === true)
      ),
    onData,
    onError,
    windowEvents: [ANNOUNCEMENTS_UPDATED_EVENT],
    subscribeRtdbSignal: (onTrigger) =>
      subscribeToLiveStatePath('liveState/announcementsUpdatedAt', () =>
        onTrigger()
      ),
    createFirestoreFallback: () => {
      if (!db) {
        onData([]);
        return () => {};
      }

      const q = query(
        collection(db, 'announcements'),
        where('published', '==', true),
        limit(40)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const items = snapshot.docs.map((docSnap) => ({
            ...(docSnap.data() as AnnouncementRecord),
            id: docSnap.id,
          }));
          onData(sortAnnouncementsList(items));
        },
        (error) => {
          onError?.(error);
        }
      );
    },
  });
}

function sortNotificationsList(
  items: NotificationRecord[]
): NotificationRecord[] {
  const sorted = [...items];
  sorted.sort((a, b) => {
    const tsA = Date.parse(a.createdAt || '') || 0;
    const tsB = Date.parse(b.createdAt || '') || 0;
    if (tsB !== tsA) return tsB - tsA;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
  return sorted;
}

export function subscribeToStudentNotifications(
  uid: string,
  onData: (notifications: NotificationRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!uid) {
    onData([]);
    return () => {};
  }

  return createApiSignalSubscription<
    { notifications?: NotificationRecord[] },
    NotificationRecord[]
  >({
    cacheKey: `notifications:${uid}`,
    endpoint: '/api/notifications',
    mapResponse: (payload) =>
      sortNotificationsList(payload.notifications ?? []),
    onData,
    onError,
    windowEvents: [NOTIFICATIONS_UPDATED_EVENT],
    subscribeRtdbSignal: (onTrigger) =>
      subscribeToUnreadNotificationCount(uid, () => onTrigger()),
    createFirestoreFallback: () => {
      if (!db) {
        onData([]);
        return () => {};
      }

      const q = query(
        collection(db, 'notifications'),
        where('userId', '==', uid),
        limit(80)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const items = snapshot.docs.map((docSnap) => ({
            ...(docSnap.data() as NotificationRecord),
            id: docSnap.id,
          }));
          onData(sortNotificationsList(items));
        },
        (error) => {
          onError?.(error);
        }
      );
    },
  });
}

export async function markStudentNotificationRead(
  notificationId: string
): Promise<void> {
  await markNotificationAsRead(notificationId);
}

export async function markAllStudentNotificationsRead(
  notificationIds: string[]
): Promise<void> {
  await markAllNotificationsAsRead(notificationIds);
}

export async function updateStudentPersonalProfile(
  input: StudentPersonalProfileUpdate
): Promise<{
  firstName: string;
  middleName: string;
  surname: string;
  fullName: string;
  whatsappNumber: string;
  updatedAt: string;
}> {
  if (!auth?.currentUser) {
    throw new AuthDomainError(
      'not-authenticated',
      'Sign in with your approved student account first.'
    );
  }

  const idToken = await auth.currentUser.getIdToken(true);
  const response = await fetch('/api/student/profile', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      firstName: input.firstName.trim(),
      middleName: input.middleName?.trim() || '',
      surname: input.surname.trim(),
      whatsappNumber: input.whatsappNumber.trim(),
    }),
  });

  const parsed = await parseApiResponse<{
    firstName: string;
    middleName: string;
    surname: string;
    fullName: string;
    whatsappNumber: string;
    updatedAt: string;
  }>(response);

  if (parsed.ok && parsed.data) {
    emitAppRefreshEvent(STUDENT_PROFILE_UPDATED_EVENT);
    return parsed.data;
  }

  if (
    (parsed.code === 'ADMIN_NOT_CONFIGURED' ||
      parsed.code === 'API_UNAVAILABLE') &&
    db
  ) {
    const firstName = input.firstName.trim();
    const middleName = input.middleName?.trim() || '';
    const surname = input.surname.trim();
    const fullName = [firstName, middleName, surname].filter(Boolean).join(' ');
    const whatsappNumber = input.whatsappNumber.trim();
    const now = new Date().toISOString();

    await updateDoc(doc(db, 'studentProfiles', auth.currentUser.uid), {
      firstName,
      middleName,
      surname,
      fullName,
      whatsappNumber,
      updatedAt: now,
    });

    await updateDoc(doc(db, 'users', auth.currentUser.uid), {
      displayName: fullName,
      updatedAt: now,
    }).catch(() => undefined);

    emitAppRefreshEvent(STUDENT_PROFILE_UPDATED_EVENT);
    return {
      firstName,
      middleName,
      surname,
      fullName,
      whatsappNumber,
      updatedAt: now,
    };
  }

  throw new AuthDomainError(
    parsed.code || 'profile-update-failed',
    parsed.error || 'Failed to update personal profile information.'
  );
}

export function calculateAttendanceSummary(
  records: AttendanceRecord[],
  classes: ClassRecord[],
  studentProfile?: StudentProfile | null,
  nowMs: number = Date.now()
): AttendanceSummaryStats {
  const cancelledClassIds = new Set(
    classes.filter((c) => c.status === 'cancelled').map((c) => c.id)
  );

  const dedupedRecords = deduplicateAttendanceRecords(records).filter(
    (r) => !cancelledClassIds.has(r.classId)
  );

  const presentRecords = dedupedRecords.filter((r) => r.status === 'present');
  const presentClassIds = new Set(presentRecords.map((r) => r.classId));
  const absentRecords = dedupedRecords.filter((r) => r.status === 'absent');
  const recordedClassIds = new Set(dedupedRecords.map((r) => r.classId));

  const presentCount = presentRecords.length;
  const excusedCorrectedCount = presentRecords.filter(
    (r) => r.excusedCorrection === true
  ).length;

  const eligibilityProfile = studentProfile ?? { accountStatus: 'APPROVED' };
  const eligibleClosedClasses = classes.filter((c) => {
    if (c.status === 'cancelled') return false;
    const windowInfo = getAttendanceWindowState(c, nowMs);
    const isClosedOrHeld =
      windowInfo.state === 'closed' ||
      c.status === 'completed' ||
      c.held === true;
    if (!isClosedOrHeld) return false;
    return (
      recordedClassIds.has(c.id) ||
      isStudentEligibleForClass(eligibilityProfile, c, nowMs)
    );
  });

  const eligibleClassIds = new Set(eligibleClosedClasses.map((c) => c.id));
  for (const cid of presentClassIds) {
    eligibleClassIds.add(cid);
  }
  for (const r of absentRecords) {
    eligibleClassIds.add(r.classId);
  }

  const heldClassesCount = eligibleClassIds.size;
  const pendingAutoAbsentCount = eligibleClosedClasses.filter(
    (c) => !recordedClassIds.has(c.id)
  ).length;
  const absentCount = absentRecords.length + pendingAutoAbsentCount;

  const percentage =
    heldClassesCount > 0
      ? Math.min(100, Math.round((presentCount / heldClassesCount) * 100))
      : 0;

  return {
    presentCount,
    absentCount,
    excusedCorrectedCount,
    heldClassesCount,
    percentage,
  };
}

export function getLocalTodayIsoDate(nowMs?: number): string {
  return getLagosNow(nowMs).date;
}

export function classifyClasses(
  classes: ClassRecord[],
  nowMs?: number
): {
  upcoming: ClassRecord[];
  previous: ClassRecord[];
  pastHeld: ClassRecord[];
  cancelled: ClassRecord[];
  todayClasses: ClassRecord[];
  nextClass: ClassRecord | null;
} {
  const today = getLagosNow(nowMs).date;

  const upcoming: ClassRecord[] = [];
  const previous: ClassRecord[] = [];
  const pastHeld: ClassRecord[] = [];
  const cancelled: ClassRecord[] = [];

  for (const item of classes) {
    const effective = resolveEffectiveClassStatus(item, nowMs);
    if (effective === 'cancelled') {
      cancelled.push(item);
      previous.push(item);
    } else if (effective === 'completed') {
      pastHeld.push(item);
      previous.push(item);
    } else {
      upcoming.push(item);
    }
  }

  const byNewestDesc = (a: ClassRecord, b: ClassRecord) => {
    const keyA = `${a.scheduledDate || ''}T${a.startTime || ''}|${a.createdAt || ''}`;
    const keyB = `${b.scheduledDate || ''}T${b.startTime || ''}|${b.createdAt || ''}`;
    return keyB.localeCompare(keyA);
  };

  const upcomingChronological = [...upcoming].sort((a, b) =>
    `${a.scheduledDate || ''}T${a.startTime || ''}`.localeCompare(
      `${b.scheduledDate || ''}T${b.startTime || ''}`
    )
  );
  const nextClass = upcomingChronological[0] ?? null;

  upcoming.sort(byNewestDesc);
  previous.sort(byNewestDesc);
  pastHeld.sort(byNewestDesc);
  cancelled.sort(byNewestDesc);

  const todayClasses = upcoming
    .filter((item) => item.scheduledDate === today)
    .sort(byNewestDesc);

  return {
    upcoming,
    previous,
    pastHeld,
    cancelled,
    todayClasses,
    nextClass,
  };
}
