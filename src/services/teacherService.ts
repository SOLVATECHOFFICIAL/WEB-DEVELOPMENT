import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  createApiSignalSubscription,
  emitAppRefreshEvent,
} from './apiSubscription';
import { NOTIFICATIONS_UPDATED_EVENT } from './notificationService';
import {
  subscribeToLiveStatePath,
  subscribeToUnreadNotificationCount,
} from './realtimeService';
import {
  ANNOUNCEMENTS_UPDATED_EVENT,
  ATTENDANCE_UPDATED_EVENT,
  CLASSES_UPDATED_EVENT,
} from './studentService';
import {
  DEFAULT_ATTENDANCE_RADIUS_METERS,
  PROGRAMME_TIMEZONE,
  getClassLifecyclePermissions,
} from '../../shared/classSchedule';
import { auth, db } from '../lib/firebase';
import type {
  AnnouncementCategory,
  AnnouncementRecord,
  ApplicationSettings,
  AttendanceRecord,
  AuditLogRecord,
  ClassRecord,
  NotificationRecord,
  StudentProfile,
} from '../types/programme';
import { parseApiResponse } from '../utils/apiResponse';
import { AuthDomainError } from '../utils/firebaseErrors';

export const AUDIT_LOGS_UPDATED_EVENT = 'webdev-audit-logs-updated';
export const STUDENTS_UPDATED_EVENT = 'webdev-students-updated';
export const SETTINGS_UPDATED_EVENT = 'webdev-settings-updated';
const CODES_UPDATED_EVENT = 'webdev-attendance-codes-updated';

export type TeacherClassAction = 'CREATE' | 'EDIT' | 'RESCHEDULE' | 'CANCEL';

export interface TeacherClassMutationInput {
  action: TeacherClassAction;
  classId?: string;
  title?: string;
  subName?: string;
  description?: string;
  trackId?: string;
  scheduledDate?: string;
  startTime?: string;
  endTime?: string;
  attendanceOpensAt?: string;
  attendanceClosesAt?: string;
  attendanceType?: 'physical' | 'online';
  attendanceRadiusMeters?: number;
  location?: string;
  locationAddress?: string;
  latitude?: number;
  longitude?: number;
  locationAccuracyMeters?: number;
  locationConfirmedAt?: string;
  saveAsDefaultLocation?: boolean;
  meetingPlatform?: 'whatsapp';
  meetingLink?: string;
  whatsappInstructions?: string;
  reason?: string;
  notifyParticipants?: boolean;
}

export type TeacherAnnouncementAction =
  | 'CREATE'
  | 'UPDATE'
  | 'PUBLISH'
  | 'UNPUBLISH'
  | 'PIN'
  | 'UNPIN'
  | 'DELETE';

export interface TeacherAnnouncementMutationInput {
  action: TeacherAnnouncementAction;
  announcementId?: string;
  title?: string;
  body?: string;
  category?: AnnouncementCategory;
  audience?: 'all' | 'approved_students' | 'track';
  trackId?: string;
  priority?: 'normal' | 'important';
  pinned?: boolean;
  publishNow?: boolean;
}

export interface ProgrammePreferencesInput {
  defaultAttendanceType: 'physical' | 'online';
  physicalLocationName: string;
  physicalLocationAddress: string;
  physicalLatitude?: number;
  physicalLongitude?: number;
  physicalLocationAccuracyMeters?: number;
  physicalLocationConfirmedAt?: string;
  defaultAttendanceRadiusMeters?: number;
  defaultAttendanceWindowMinutes: number;
  supportContactEmail: string;
}

// =============================================================================
// Shared Real-Time Firestore Subscriptions (Synced across all 3 Teacher Admins)
// =============================================================================

function sortStudentProfilesList(items: StudentProfile[]): StudentProfile[] {
  const sorted = [...items];
  sorted.sort((a, b) => {
    const tsA = Date.parse(a.createdAt || a.updatedAt || '') || 0;
    const tsB = Date.parse(b.createdAt || b.updatedAt || '') || 0;
    if (tsB !== tsA) return tsB - tsA;
    return (b.createdAt || b.updatedAt || '').localeCompare(
      a.createdAt || a.updatedAt || ''
    );
  });
  return sorted;
}

export function subscribeToStudentProfiles(
  onData: (profiles: StudentProfile[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return createApiSignalSubscription<
    { students?: StudentProfile[] },
    StudentProfile[]
  >({
    cacheKey: 'teacher-students',
    endpoint: '/api/teacher/students',
    mapResponse: (payload) => sortStudentProfilesList(payload.students ?? []),
    onData,
    onError,
    windowEvents: [STUDENTS_UPDATED_EVENT, AUDIT_LOGS_UPDATED_EVENT],
    subscribeRtdbSignal: (onTrigger) =>
      subscribeToLiveStatePath('liveDashboard/studentsUpdatedAt', () =>
        onTrigger()
      ),
    createFirestoreFallback: () => {
      if (!db) {
        onData([]);
        return () => {};
      }

      const q = query(
        collection(db, 'studentProfiles'),
        orderBy('createdAt', 'desc'),
        limit(400)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const items = snapshot.docs.map((docSnap) => ({
            ...(docSnap.data() as StudentProfile),
            uid: docSnap.id,
          }));
          onData(sortStudentProfilesList(items));
        },
        (error) => {
          onError?.(error);
        }
      );
    },
  });
}

export function subscribeToProgrammeSettings(
  onData: (settings: ApplicationSettings | null) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return createApiSignalSubscription<
    { settings?: ApplicationSettings | null },
    ApplicationSettings | null
  >({
    cacheKey: 'teacher-programme-settings',
    endpoint: '/api/teacher/programme-settings',
    mapResponse: (payload) => payload.settings ?? null,
    onData,
    onError,
    windowEvents: [SETTINGS_UPDATED_EVENT],
    subscribeRtdbSignal: (onTrigger) =>
      subscribeToLiveStatePath('liveDashboard/settingsUpdatedAt', () =>
        onTrigger()
      ),
    createFirestoreFallback: () => {
      if (!db) {
        onData(null);
        return () => {};
      }

      return onSnapshot(
        doc(db, 'applicationSettings', 'programme'),
        (snapshot) => {
          onData(
            snapshot.exists()
              ? (snapshot.data() as ApplicationSettings)
              : null
          );
        },
        (error) => {
          onError?.(error);
        }
      );
    },
  });
}

function sortTeacherAttendanceList(
  items: AttendanceRecord[]
): AttendanceRecord[] {
  const sorted = [...items];
  sorted.sort((a, b) => {
    const tsA = Date.parse(a.correctedAt || a.markedAt || '') || 0;
    const tsB = Date.parse(b.correctedAt || b.markedAt || '') || 0;
    if (tsB !== tsA) return tsB - tsA;
    const keyA = a.correctedAt || a.markedAt || a.classDate || '';
    const keyB = b.correctedAt || b.markedAt || b.classDate || '';
    return keyB.localeCompare(keyA);
  });
  return sorted;
}

export function subscribeToAllAttendance(
  onData: (records: AttendanceRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return createApiSignalSubscription<
    { records?: AttendanceRecord[] },
    AttendanceRecord[]
  >({
    cacheKey: 'teacher-attendance',
    endpoint: '/api/teacher/attendance',
    mapResponse: (payload) => sortTeacherAttendanceList(payload.records ?? []),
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
        orderBy('markedAt', 'desc'),
        limit(1500)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const items = snapshot.docs.map((docSnap) => ({
            ...(docSnap.data() as AttendanceRecord),
            id: docSnap.id,
          }));
          onData(sortTeacherAttendanceList(items));
        },
        (error) => {
          onError?.(error);
        }
      );
    },
  });
}

function sortTeacherAnnouncements(
  items: AnnouncementRecord[]
): AnnouncementRecord[] {
  const sorted = [...items];
  sorted.sort((a, b) => {
    const tsA = Date.parse(a.publishedAt || a.updatedAt || a.createdAt || '') || 0;
    const tsB = Date.parse(b.publishedAt || b.updatedAt || b.createdAt || '') || 0;
    if (tsB !== tsA) return tsB - tsA;
    const keyA = a.publishedAt || a.updatedAt || a.createdAt || '';
    const keyB = b.publishedAt || b.updatedAt || b.createdAt || '';
    return keyB.localeCompare(keyA);
  });
  return sorted;
}

export function subscribeToAllAnnouncements(
  onData: (announcements: AnnouncementRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return createApiSignalSubscription<
    { announcements?: AnnouncementRecord[] },
    AnnouncementRecord[]
  >({
    cacheKey: 'teacher-announcements',
    endpoint: '/api/announcements',
    mapResponse: (payload) =>
      sortTeacherAnnouncements(payload.announcements ?? []),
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
        orderBy('createdAt', 'desc'),
        limit(60)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const items = snapshot.docs.map((docSnap) => ({
            ...(docSnap.data() as AnnouncementRecord),
            id: docSnap.id,
          }));
          onData(sortTeacherAnnouncements(items));
        },
        (error) => {
          onError?.(error);
        }
      );
    },
  });
}

function sortAuditLogs(items: AuditLogRecord[]): AuditLogRecord[] {
  const sorted = [...items];
  sorted.sort((a, b) => {
    const tsA = Date.parse(a.timestamp || '') || 0;
    const tsB = Date.parse(b.timestamp || '') || 0;
    if (tsB !== tsA) return tsB - tsA;
    return (b.timestamp || '').localeCompare(a.timestamp || '');
  });
  return sorted;
}

export function subscribeToTeacherAuditLogs(
  onData: (logs: AuditLogRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return createApiSignalSubscription<
    { logs?: AuditLogRecord[] },
    AuditLogRecord[]
  >({
    cacheKey: 'teacher-audit-logs',
    endpoint: '/api/teacher/audit-logs',
    mapResponse: (payload) => sortAuditLogs(payload.logs ?? []),
    onData,
    onError,
    windowEvents: [
      AUDIT_LOGS_UPDATED_EVENT,
      CLASSES_UPDATED_EVENT,
      ANNOUNCEMENTS_UPDATED_EVENT,
    ],
    subscribeRtdbSignal: (onTrigger) => {
      let mountSignalSent = false;
      const makeHandler = () => {
        let ownInitialSeen = false;
        return () => {
          if (!ownInitialSeen) {
            ownInitialSeen = true;
            if (!mountSignalSent) {
              mountSignalSent = true;
              onTrigger();
            }
            return;
          }
          onTrigger();
        };
      };

      const unsubClasses = subscribeToLiveStatePath(
        'liveState/classesUpdatedAt',
        makeHandler()
      );
      const unsubAnnouncements = subscribeToLiveStatePath(
        'liveState/announcementsUpdatedAt',
        makeHandler()
      );
      const unsubAttendance = subscribeToLiveStatePath(
        'liveState/attendanceUpdatedAt',
        makeHandler()
      );

      return () => {
        unsubClasses();
        unsubAnnouncements();
        unsubAttendance();
      };
    },
    createFirestoreFallback: () => {
      if (!db) {
        onData([]);
        return () => {};
      }

      const q = query(
        collection(db, 'auditLogs'),
        orderBy('timestamp', 'desc'),
        limit(60)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const items = snapshot.docs.map((docSnap) => ({
            ...(docSnap.data() as AuditLogRecord),
            id: docSnap.id,
          }));
          onData(sortAuditLogs(items));
        },
        (error) => {
          onError?.(error);
        }
      );
    },
  });
}

function sortTeacherNotifications(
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

export function subscribeToTeacherNotifications(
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
      sortTeacherNotifications(payload.notifications ?? []),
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
          onData(sortTeacherNotifications(items));
        },
        (error) => {
          onError?.(error);
        }
      );
    },
  });
}

// =============================================================================
// Authorized Teacher Actions
// =============================================================================

async function postAuthorizedTeacherAction<TResponse>(
  endpoint: string,
  body: unknown
): Promise<{ ok: true; data: TResponse } | { ok: false; code: string; error: string }> {
  if (!auth?.currentUser) {
    throw new AuthDomainError(
      'not-authenticated',
      'Sign in as an authorized Teacher Admin first.'
    );
  }

  const idToken = await auth.currentUser.getIdToken(true);
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  const parsed = await parseApiResponse<TResponse>(response);
  if (parsed.ok && parsed.data) {
    return {
      ok: true,
      data: parsed.data,
    };
  }

  return {
    ok: false,
    code: parsed.code || 'request-failed',
    error: parsed.error || 'Unable to complete the requested action.',
  };
}

export async function deleteStudentAccount(params: {
  studentUid: string;
  reason: string;
}): Promise<{ studentUid: string; deletedAt: string }> {
  const result = await postAuthorizedTeacherAction<{
    studentUid: string;
    deletedAt: string;
  }>('/api/teacher/delete-student', params);

  if (result.ok) {
    emitAppRefreshEvent(STUDENTS_UPDATED_EVENT);
    emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
    return result.data;
  }

  if (
    (result.code === 'ADMIN_NOT_CONFIGURED' ||
      result.code === 'API_UNAVAILABLE') &&
    db &&
    auth?.currentUser
  ) {
    const now = new Date().toISOString();
    await Promise.all([
      deleteDoc(doc(db, 'studentProfiles', params.studentUid)),
      deleteDoc(doc(db, 'applications', params.studentUid)).catch(
        () => undefined
      ),
    ]);
    emitAppRefreshEvent(STUDENTS_UPDATED_EVENT);
    emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
    return { studentUid: params.studentUid, deletedAt: now };
  }

  throw new AuthDomainError(result.code, result.error);
}

export async function mutateTeacherClass(
  input: TeacherClassMutationInput
): Promise<{
  classId: string;
  status: string;
  updatedAt: string;
  notificationsQueued?: number;
}> {
  const result = await postAuthorizedTeacherAction<{
    classId: string;
    status: string;
    updatedAt: string;
    notificationsQueued?: number;
  }>('/api/teacher/classes', input);

  if (result.ok) {
    emitAppRefreshEvent(CLASSES_UPDATED_EVENT);
    emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
    if (
      input.action === 'CREATE' &&
      input.attendanceType !== 'online' &&
      input.saveAsDefaultLocation !== false
    ) {
      emitAppRefreshEvent(SETTINGS_UPDATED_EVENT);
    }
    if (input.action === 'CANCEL') {
      emitAppRefreshEvent(ATTENDANCE_UPDATED_EVENT);
      emitAppRefreshEvent(CODES_UPDATED_EVENT);
    }
    return result.data;
  }

  if ((result.code === 'ADMIN_NOT_CONFIGURED' || result.code === 'API_UNAVAILABLE') && db && auth?.currentUser) {
    const now = new Date().toISOString();
    const isOnline = input.attendanceType === 'online';
    const radius =
      typeof input.attendanceRadiusMeters === 'number'
        ? input.attendanceRadiusMeters
        : DEFAULT_ATTENDANCE_RADIUS_METERS;

    if (input.action === 'CREATE') {
      const ref = doc(collection(db, 'classes'));
      await setDoc(ref, {
        id: ref.id,
        title: (input.title || '').trim(),
        ...(input.subName?.trim() ? { subName: input.subName.trim() } : {}),
        description: (input.description || '').trim(),
        ...(input.trackId ? { trackId: input.trackId } : {}),
        instructorUid: auth.currentUser.uid,
        instructorName:
          auth.currentUser.displayName || auth.currentUser.email || 'Teacher Admin',
        timezone: PROGRAMME_TIMEZONE,
        scheduledDate: input.scheduledDate || '',
        startTime: input.startTime || '',
        endTime: input.endTime || '',
        attendanceOpensAt: input.attendanceOpensAt || input.startTime || '',
        attendanceClosesAt: input.attendanceClosesAt || input.endTime || '',
        attendanceType: isOnline ? 'online' : 'physical',
        deliveryMode: isOnline ? 'virtual' : 'in_person',
        ...(isOnline
          ? {
              meetingPlatform: 'whatsapp',
              meetingLink: (input.meetingLink || '').trim(),
              whatsappInstructions: (input.whatsappInstructions || '').trim(),
              locationOrLink: (input.meetingLink || '').trim(),
            }
          : {
              attendanceRadiusMeters: radius,
              location: (input.location || '').trim(),
              locationAddress: (input.locationAddress || '').trim(),
              ...(typeof input.latitude === 'number' &&
              typeof input.longitude === 'number'
                ? {
                    latitude: input.latitude,
                    longitude: input.longitude,
                    ...(typeof input.locationAccuracyMeters === 'number'
                      ? { locationAccuracyMeters: input.locationAccuracyMeters }
                      : {}),
                    locationConfirmedAt: input.locationConfirmedAt || now,
                  }
                : {}),
              locationOrLink: (input.location || '').trim(),
            }),
        status: 'scheduled',
        held: false,
        createdAt: now,
        updatedAt: now,
      });

      if (!isOnline && input.saveAsDefaultLocation !== false && input.location?.trim()) {
        await setDoc(
          doc(db, 'applicationSettings', 'programme'),
          {
            id: 'programme',
            programmeName: 'WEBDEV — Web Development Skill Acquisition Programme',
            physicalLocationName: input.location.trim(),
            ...(input.locationAddress
              ? { physicalLocationAddress: input.locationAddress.trim() }
              : {}),
            defaultAttendanceRadiusMeters: radius,
            ...(typeof input.latitude === 'number' &&
            typeof input.longitude === 'number'
              ? {
                  physicalLatitude: input.latitude,
                  physicalLongitude: input.longitude,
                  ...(typeof input.locationAccuracyMeters === 'number'
                    ? { physicalLocationAccuracyMeters: input.locationAccuracyMeters }
                    : {}),
                  physicalLocationConfirmedAt: input.locationConfirmedAt || now,
                  physicalLocationConfirmedByUid: auth.currentUser.uid,
                }
              : {}),
            updatedAt: now,
            updatedByUid: auth.currentUser.uid,
          },
          { merge: true }
        ).catch(() => undefined);
      }

      emitAppRefreshEvent(CLASSES_UPDATED_EVENT);
      emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
      return { classId: ref.id, status: 'scheduled', updatedAt: now };
    }

    if (input.classId) {
      const ref = doc(db, 'classes', input.classId);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const existingClass = snap.data() as ClassRecord;
        const lifecycle = getClassLifecyclePermissions(existingClass, Date.now());
        if (input.action === 'CANCEL' && !lifecycle.canCancel) {
          throw new AuthDomainError(
            lifecycle.isFinished ? 'CLASS_FINISHED' : 'ALREADY_CANCELLED',
            lifecycle.isFinished
              ? 'This class has already finished and cannot be cancelled.'
              : 'This class is already cancelled.'
          );
        }
        if (input.action === 'RESCHEDULE' && !lifecycle.canReschedule) {
          throw new AuthDomainError(
            lifecycle.isFinished ? 'CLASS_FINISHED' : 'CLASS_ALREADY_STARTED',
            lifecycle.isFinished
              ? 'This class has already finished and cannot be rescheduled.'
              : 'This class has already started and is now permanent. Rescheduling is no longer allowed.'
          );
        }
        if (input.action === 'EDIT' && !lifecycle.canEdit) {
          throw new AuthDomainError(
            lifecycle.isFinished ? 'CLASS_FINISHED' : 'CLASS_ALREADY_STARTED',
            lifecycle.isFinished
              ? 'This class has already finished and cannot be edited.'
              : 'This class has already started and is now permanent. Editing is no longer allowed.'
          );
        }
      }

      if (input.action === 'CANCEL') {
        await updateDoc(ref, {
          status: 'cancelled',
          held: false,
          absencesFinalizedAt: null,
          cancelledAt: now,
          cancelledByUid: auth.currentUser.uid,
          ...(input.reason ? { cancelledReason: input.reason.trim() } : {}),
          updatedAt: now,
        });
        emitAppRefreshEvent(CLASSES_UPDATED_EVENT);
        emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
        return { classId: input.classId, status: 'cancelled', updatedAt: now };
      }
      if (input.action === 'RESCHEDULE') {
        await updateDoc(ref, {
          scheduledDate: input.scheduledDate || '',
          startTime: input.startTime || '',
          endTime: input.endTime || '',
          ...(input.attendanceOpensAt
            ? { attendanceOpensAt: input.attendanceOpensAt }
            : {}),
          ...(input.attendanceClosesAt
            ? { attendanceClosesAt: input.attendanceClosesAt }
            : {}),
          status: 'rescheduled',
          rescheduledAt: now,
          ...(input.reason ? { rescheduleReason: input.reason.trim() } : {}),
          updatedAt: now,
        });
        emitAppRefreshEvent(CLASSES_UPDATED_EVENT);
        emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
        return { classId: input.classId, status: 'rescheduled', updatedAt: now };
      }
      if (input.action === 'EDIT') {
        await updateDoc(ref, {
          title: (input.title || '').trim(),
          subName: (input.subName || '').trim(),
          description: (input.description || '').trim(),
          trackId: input.trackId || '',
          ...(input.scheduledDate ? { scheduledDate: input.scheduledDate } : {}),
          ...(input.startTime ? { startTime: input.startTime } : {}),
          ...(input.endTime ? { endTime: input.endTime } : {}),
          ...(input.attendanceOpensAt
            ? { attendanceOpensAt: input.attendanceOpensAt }
            : {}),
          ...(input.attendanceClosesAt
            ? { attendanceClosesAt: input.attendanceClosesAt }
            : {}),
          attendanceType: isOnline ? 'online' : 'physical',
          deliveryMode: isOnline ? 'virtual' : 'in_person',
          ...(isOnline
            ? {
                meetingPlatform: 'whatsapp',
                meetingLink: (input.meetingLink || '').trim(),
                whatsappInstructions: (input.whatsappInstructions || '').trim(),
                locationOrLink: (input.meetingLink || '').trim(),
              }
            : {
                attendanceRadiusMeters: radius,
                location: (input.location || '').trim(),
                locationAddress: (input.locationAddress || '').trim(),
                ...(typeof input.latitude === 'number' &&
                typeof input.longitude === 'number'
                  ? {
                      latitude: input.latitude,
                      longitude: input.longitude,
                      ...(typeof input.locationAccuracyMeters === 'number'
                        ? { locationAccuracyMeters: input.locationAccuracyMeters }
                        : {}),
                      locationConfirmedAt: input.locationConfirmedAt || now,
                    }
                  : {}),
                locationOrLink: (input.location || '').trim(),
              }),
          updatedAt: now,
        });
        emitAppRefreshEvent(CLASSES_UPDATED_EVENT);
        emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
        return { classId: input.classId, status: 'scheduled', updatedAt: now };
      }
    }
  }

  throw new AuthDomainError(result.code, result.error);
}

export async function correctAttendanceToExcused(params: {
  recordId: string;
  reason: string;
}): Promise<{ recordId: string; status: 'present'; correctedAt: string }> {
  const result = await postAuthorizedTeacherAction<{
    recordId: string;
    status: 'present';
    correctedAt: string;
  }>('/api/teacher/attendance-correct', params);

  if (result.ok) {
    emitAppRefreshEvent(ATTENDANCE_UPDATED_EVENT);
    emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
    return result.data;
  }

  if ((result.code === 'ADMIN_NOT_CONFIGURED' || result.code === 'API_UNAVAILABLE') && db && auth?.currentUser) {
    const now = new Date().toISOString();
    await updateDoc(doc(db, 'attendance', params.recordId), {
      status: 'present',
      excusedCorrection: true,
      correctionReason: params.reason.trim(),
      markedBy: 'teacher',
      teacherUid: auth.currentUser.uid,
      correctedAt: now,
    });
    emitAppRefreshEvent(ATTENDANCE_UPDATED_EVENT);
    emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
    return { recordId: params.recordId, status: 'present', correctedAt: now };
  }

  throw new AuthDomainError(result.code, result.error);
}

export async function mutateTeacherAnnouncement(
  input: TeacherAnnouncementMutationInput
): Promise<{ announcementId: string; published: boolean; updatedAt: string }> {
  const result = await postAuthorizedTeacherAction<{
    announcementId: string;
    published: boolean;
    updatedAt: string;
  }>('/api/teacher/announcements', input);

  if (result.ok) {
    emitAppRefreshEvent(ANNOUNCEMENTS_UPDATED_EVENT);
    emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
    return result.data;
  }

  if ((result.code === 'ADMIN_NOT_CONFIGURED' || result.code === 'API_UNAVAILABLE') && db && auth?.currentUser) {
    const now = new Date().toISOString();
    if (input.action === 'CREATE') {
      const ref = doc(collection(db, 'announcements'));
      const published = Boolean(input.publishNow);
      const pinned = Boolean(input.pinned);
      await setDoc(ref, {
        id: ref.id,
        title: (input.title || '').trim(),
        body: (input.body || '').trim(),
        category: input.category || 'general',
        audience: input.audience || 'all',
        ...(input.audience === 'track' && input.trackId
          ? { trackId: input.trackId }
          : {}),
        priority: input.priority === 'important' ? 'important' : 'normal',
        pinned,
        ...(pinned ? { pinnedAt: now, pinnedByUid: auth.currentUser.uid } : {}),
        authorUid: auth.currentUser.uid,
        authorName:
          auth.currentUser.displayName || auth.currentUser.email || 'Teacher Admin',
        published,
        ...(published ? { publishedAt: now } : {}),
        createdAt: now,
        updatedAt: now,
      });
      emitAppRefreshEvent(ANNOUNCEMENTS_UPDATED_EVENT);
      emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
      return { announcementId: ref.id, published, updatedAt: now };
    }
    if (input.announcementId) {
      const ref = doc(db, 'announcements', input.announcementId);
      if (input.action === 'DELETE') {
        await deleteDoc(ref);
        emitAppRefreshEvent(ANNOUNCEMENTS_UPDATED_EVENT);
        emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
        return { announcementId: input.announcementId, published: false, updatedAt: now };
      }
      if (input.action === 'PIN' || input.action === 'UNPIN') {
        const nextPinned = input.action === 'PIN';
        await updateDoc(ref, {
          pinned: nextPinned,
          ...(nextPinned ? { pinnedAt: now, pinnedByUid: auth.currentUser.uid } : {}),
          updatedAt: now,
        });
        emitAppRefreshEvent(ANNOUNCEMENTS_UPDATED_EVENT);
        emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
        return {
          announcementId: input.announcementId,
          published: true,
          updatedAt: now,
        };
      }
      if (input.action === 'PUBLISH' || input.action === 'UNPUBLISH') {
        const nextPublished = input.action === 'PUBLISH';
        await updateDoc(ref, {
          published: nextPublished,
          ...(nextPublished ? { publishedAt: now } : {}),
          updatedAt: now,
        });
        emitAppRefreshEvent(ANNOUNCEMENTS_UPDATED_EVENT);
        emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
        return {
          announcementId: input.announcementId,
          published: nextPublished,
          updatedAt: now,
        };
      }
      if (input.action === 'UPDATE') {
        const nextPublished = Boolean(input.publishNow);
        const pinned = Boolean(input.pinned);
        await updateDoc(ref, {
          title: (input.title || '').trim(),
          body: (input.body || '').trim(),
          category: input.category || 'general',
          audience: input.audience || 'all',
          trackId: input.audience === 'track' ? input.trackId || '' : '',
          priority: input.priority === 'important' ? 'important' : 'normal',
          pinned,
          ...(pinned ? { pinnedAt: now, pinnedByUid: auth.currentUser.uid } : {}),
          published: nextPublished,
          ...(nextPublished ? { publishedAt: now } : {}),
          updatedAt: now,
        });
        emitAppRefreshEvent(ANNOUNCEMENTS_UPDATED_EVENT);
        emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
        return {
          announcementId: input.announcementId,
          published: nextPublished,
          updatedAt: now,
        };
      }
    }
  }

  throw new AuthDomainError(result.code, result.error);
}

export async function updateProgrammePreferences(
  input: ProgrammePreferencesInput
): Promise<ProgrammePreferencesInput & { updatedAt: string }> {
  const result = await postAuthorizedTeacherAction<
    ProgrammePreferencesInput & { updatedAt: string }
  >('/api/teacher/programme-preferences', input);

  if (result.ok) {
    emitAppRefreshEvent(SETTINGS_UPDATED_EVENT);
    emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
    return result.data;
  }

  if ((result.code === 'ADMIN_NOT_CONFIGURED' || result.code === 'API_UNAVAILABLE') && db && auth?.currentUser) {
    const now = new Date().toISOString();
    await setDoc(
      doc(db, 'applicationSettings', 'programme'),
      {
        id: 'programme',
        programmeName: 'WEBDEV — Web Development Skill Acquisition Programme',
        defaultAttendanceType: input.defaultAttendanceType,
        physicalLocationName: input.physicalLocationName.trim(),
        physicalLocationAddress: input.physicalLocationAddress.trim(),
        defaultAttendanceRadiusMeters:
          input.defaultAttendanceRadiusMeters ?? DEFAULT_ATTENDANCE_RADIUS_METERS,
        ...(typeof input.physicalLatitude === 'number' &&
        typeof input.physicalLongitude === 'number'
          ? {
              physicalLatitude: input.physicalLatitude,
              physicalLongitude: input.physicalLongitude,
              ...(typeof input.physicalLocationAccuracyMeters === 'number'
                ? {
                    physicalLocationAccuracyMeters:
                      input.physicalLocationAccuracyMeters,
                  }
                : {}),
              physicalLocationConfirmedAt:
                input.physicalLocationConfirmedAt || now,
              physicalLocationConfirmedByUid: auth.currentUser.uid,
            }
          : {}),
        defaultAttendanceWindowMinutes: input.defaultAttendanceWindowMinutes,
        supportContactEmail: input.supportContactEmail.trim().toLowerCase(),
        updatedAt: now,
        updatedByUid: auth.currentUser.uid,
      },
      { merge: true }
    );
    emitAppRefreshEvent(SETTINGS_UPDATED_EVENT);
    emitAppRefreshEvent(AUDIT_LOGS_UPDATED_EVENT);
    return {
      ...input,
      updatedAt: now,
    };
  }

  throw new AuthDomainError(result.code, result.error);
}
