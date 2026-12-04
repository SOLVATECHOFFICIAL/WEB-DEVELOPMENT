import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import type {
  AnnouncementRecord,
  ApplicationSettings,
  AttendanceRecord,
  AuditLogRecord,
  NotificationRecord,
  StudentProfile,
} from '../types/programme';
import { AuthDomainError } from '../utils/firebaseErrors';

export type TeacherClassAction = 'CREATE' | 'EDIT' | 'RESCHEDULE' | 'CANCEL';

export interface TeacherClassMutationInput {
  action: TeacherClassAction;
  classId?: string;
  title?: string;
  description?: string;
  trackId?: string;
  scheduledDate?: string;
  startTime?: string;
  endTime?: string;
  attendanceType?: 'physical' | 'online';
  location?: string;
  meetingLink?: string;
  reason?: string;
}

export type TeacherAnnouncementAction =
  | 'CREATE'
  | 'UPDATE'
  | 'PUBLISH'
  | 'UNPUBLISH'
  | 'DELETE';

export interface TeacherAnnouncementMutationInput {
  action: TeacherAnnouncementAction;
  announcementId?: string;
  title?: string;
  body?: string;
  audience?: 'all' | 'approved_students' | 'track';
  trackId?: string;
  priority?: 'normal' | 'important';
  publishNow?: boolean;
}

export interface ProgrammePreferencesInput {
  defaultAttendanceType: 'physical' | 'online';
  physicalLocationName: string;
  physicalLocationAddress: string;
  defaultAttendanceWindowMinutes: number;
  supportContactEmail: string;
}

// =============================================================================
// Shared Real-Time Firestore Subscriptions (Synced across all 3 Teacher Admins)
// =============================================================================

export function subscribeToStudentProfiles(
  onData: (profiles: StudentProfile[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!db) {
    onData([]);
    return () => {};
  }

  const q = query(
    collection(db, 'studentProfiles'),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) => ({
        ...(docSnap.data() as StudentProfile),
        uid: docSnap.id,
      }));
      onData(items);
    },
    (error) => {
      onError?.(error);
    }
  );
}

export function subscribeToProgrammeSettings(
  onData: (settings: ApplicationSettings | null) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!db) {
    onData(null);
    return () => {};
  }

  return onSnapshot(
    doc(db, 'applicationSettings', 'programme'),
    (snapshot) => {
      onData(
        snapshot.exists() ? (snapshot.data() as ApplicationSettings) : null
      );
    },
    (error) => {
      onError?.(error);
    }
  );
}

export function subscribeToAllAttendance(
  onData: (records: AttendanceRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!db) {
    onData([]);
    return () => {};
  }

  return onSnapshot(
    collection(db, 'attendance'),
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) => ({
        ...(docSnap.data() as AttendanceRecord),
        id: docSnap.id,
      }));
      items.sort((a, b) => {
        const keyA = a.correctedAt || a.markedAt || a.classDate || '';
        const keyB = b.correctedAt || b.markedAt || b.classDate || '';
        return keyB.localeCompare(keyA);
      });
      onData(items);
    },
    (error) => {
      onError?.(error);
    }
  );
}

export function subscribeToAllAnnouncements(
  onData: (announcements: AnnouncementRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!db) {
    onData([]);
    return () => {};
  }

  return onSnapshot(
    collection(db, 'announcements'),
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) => ({
        ...(docSnap.data() as AnnouncementRecord),
        id: docSnap.id,
      }));
      items.sort((a, b) => {
        const keyA = a.publishedAt || a.updatedAt || a.createdAt || '';
        const keyB = b.publishedAt || b.updatedAt || b.createdAt || '';
        return keyB.localeCompare(keyA);
      });
      onData(items);
    },
    (error) => {
      onError?.(error);
    }
  );
}

export function subscribeToTeacherAuditLogs(
  onData: (logs: AuditLogRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!db) {
    onData([]);
    return () => {};
  }

  const q = query(
    collection(db, 'auditLogs'),
    orderBy('timestamp', 'desc'),
    limit(40)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      onData(
        snapshot.docs.map((docSnap) => ({
          ...(docSnap.data() as AuditLogRecord),
          id: docSnap.id,
        }))
      );
    },
    (error) => {
      onError?.(error);
    }
  );
}

export function subscribeToTeacherNotifications(
  uid: string,
  onData: (notifications: NotificationRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!db) {
    onData([]);
    return () => {};
  }

  const q = query(
    collection(db, 'notifications'),
    where('userId', '==', uid)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) => ({
        ...(docSnap.data() as NotificationRecord),
        id: docSnap.id,
      }));
      items.sort((a, b) =>
        (b.createdAt || '').localeCompare(a.createdAt || '')
      );
      onData(items);
    },
    (error) => {
      onError?.(error);
    }
  );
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

  if (response.ok) {
    return {
      ok: true,
      data: (await response.json()) as TResponse,
    };
  }

  const errorBody = (await response.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
  };
  return {
    ok: false,
    code: errorBody.code || 'request-failed',
    error: errorBody.error || 'Unable to complete the requested action.',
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

  if (!result.ok) {
    throw new AuthDomainError(result.code, result.error);
  }
  return result.data;
}

export async function mutateTeacherClass(
  input: TeacherClassMutationInput
): Promise<{ classId: string; status: string; updatedAt: string }> {
  const result = await postAuthorizedTeacherAction<{
    classId: string;
    status: string;
    updatedAt: string;
  }>('/api/teacher/classes', input);

  if (result.ok) {
    return result.data;
  }

  if (result.code === 'ADMIN_NOT_CONFIGURED' && db && auth?.currentUser) {
    const now = new Date().toISOString();
    if (input.action === 'CREATE') {
      const ref = doc(collection(db, 'classes'));
      await setDoc(ref, {
        id: ref.id,
        title: (input.title || '').trim(),
        description: (input.description || '').trim(),
        ...(input.trackId ? { trackId: input.trackId } : {}),
        instructorUid: auth.currentUser.uid,
        instructorName:
          auth.currentUser.displayName || auth.currentUser.email || 'Teacher Admin',
        scheduledDate: input.scheduledDate || '',
        startTime: input.startTime || '',
        endTime: input.endTime || '',
        attendanceType: input.attendanceType === 'online' ? 'online' : 'physical',
        deliveryMode:
          input.attendanceType === 'online' ? 'virtual' : 'in_person',
        location: (input.location || '').trim(),
        meetingLink: (input.meetingLink || '').trim(),
        locationOrLink:
          input.attendanceType === 'online'
            ? (input.meetingLink || '').trim()
            : (input.location || '').trim(),
        status: 'scheduled',
        held: false,
        createdAt: now,
        updatedAt: now,
      });
      return { classId: ref.id, status: 'scheduled', updatedAt: now };
    }

    if (input.classId) {
      const ref = doc(db, 'classes', input.classId);
      if (input.action === 'CANCEL') {
        await updateDoc(ref, { status: 'cancelled', updatedAt: now });
        return { classId: input.classId, status: 'cancelled', updatedAt: now };
      }
      if (input.action === 'RESCHEDULE') {
        await updateDoc(ref, {
          scheduledDate: input.scheduledDate || '',
          startTime: input.startTime || '',
          endTime: input.endTime || '',
          status: 'rescheduled',
          updatedAt: now,
        });
        return { classId: input.classId, status: 'rescheduled', updatedAt: now };
      }
      if (input.action === 'EDIT') {
        await updateDoc(ref, {
          title: (input.title || '').trim(),
          description: (input.description || '').trim(),
          trackId: input.trackId || '',
          attendanceType:
            input.attendanceType === 'online' ? 'online' : 'physical',
          deliveryMode:
            input.attendanceType === 'online' ? 'virtual' : 'in_person',
          location: (input.location || '').trim(),
          meetingLink: (input.meetingLink || '').trim(),
          locationOrLink:
            input.attendanceType === 'online'
              ? (input.meetingLink || '').trim()
              : (input.location || '').trim(),
          updatedAt: now,
        });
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
    return result.data;
  }

  if (result.code === 'ADMIN_NOT_CONFIGURED' && db && auth?.currentUser) {
    const now = new Date().toISOString();
    await updateDoc(doc(db, 'attendance', params.recordId), {
      status: 'present',
      excusedCorrection: true,
      correctionReason: params.reason.trim(),
      markedBy: 'teacher',
      teacherUid: auth.currentUser.uid,
      correctedAt: now,
    });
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
    return result.data;
  }

  if (result.code === 'ADMIN_NOT_CONFIGURED' && db && auth?.currentUser) {
    const now = new Date().toISOString();
    if (input.action === 'CREATE') {
      const ref = doc(collection(db, 'announcements'));
      const published = Boolean(input.publishNow);
      await setDoc(ref, {
        id: ref.id,
        title: (input.title || '').trim(),
        body: (input.body || '').trim(),
        audience: input.audience || 'all',
        ...(input.audience === 'track' && input.trackId
          ? { trackId: input.trackId }
          : {}),
        priority: input.priority === 'important' ? 'important' : 'normal',
        authorUid: auth.currentUser.uid,
        authorName:
          auth.currentUser.displayName || auth.currentUser.email || 'Teacher Admin',
        published,
        ...(published ? { publishedAt: now } : {}),
        createdAt: now,
        updatedAt: now,
      });
      return { announcementId: ref.id, published, updatedAt: now };
    }
    if (input.announcementId) {
      const ref = doc(db, 'announcements', input.announcementId);
      if (input.action === 'DELETE') {
        await deleteDoc(ref);
        return { announcementId: input.announcementId, published: false, updatedAt: now };
      }
      if (input.action === 'PUBLISH' || input.action === 'UNPUBLISH') {
        const nextPublished = input.action === 'PUBLISH';
        await updateDoc(ref, {
          published: nextPublished,
          ...(nextPublished ? { publishedAt: now } : {}),
          updatedAt: now,
        });
        return {
          announcementId: input.announcementId,
          published: nextPublished,
          updatedAt: now,
        };
      }
      if (input.action === 'UPDATE') {
        const nextPublished = Boolean(input.publishNow);
        await updateDoc(ref, {
          title: (input.title || '').trim(),
          body: (input.body || '').trim(),
          audience: input.audience || 'all',
          trackId: input.audience === 'track' ? input.trackId || '' : '',
          priority: input.priority === 'important' ? 'important' : 'normal',
          published: nextPublished,
          ...(nextPublished ? { publishedAt: now } : {}),
          updatedAt: now,
        });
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
    return result.data;
  }

  if (result.code === 'ADMIN_NOT_CONFIGURED' && db && auth?.currentUser) {
    const now = new Date().toISOString();
    await setDoc(
      doc(db, 'applicationSettings', 'programme'),
      {
        id: 'programme',
        programmeName: 'WEBDEV — Web Development Skill Acquisition Programme',
        defaultAttendanceType: input.defaultAttendanceType,
        physicalLocationName: input.physicalLocationName.trim(),
        physicalLocationAddress: input.physicalLocationAddress.trim(),
        defaultAttendanceWindowMinutes: input.defaultAttendanceWindowMinutes,
        supportContactEmail: input.supportContactEmail.trim().toLowerCase(),
        updatedAt: now,
        updatedByUid: auth.currentUser.uid,
      },
      { merge: true }
    );
    return {
      ...input,
      updatedAt: now,
    };
  }

  throw new AuthDomainError(result.code, result.error);
}
