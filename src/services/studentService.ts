import {
  collection,
  doc,
  onSnapshot,
  query,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import type {
  AnnouncementRecord,
  AttendanceRecord,
  ClassRecord,
  NotificationRecord,
  StudentProfile,
} from '../types/programme';
import { AuthDomainError } from '../utils/firebaseErrors';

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
  if (!db) {
    onData(null);
    return () => {};
  }

  return onSnapshot(
    doc(db, 'studentProfiles', uid),
    (snapshot) => {
      onData(snapshot.exists() ? (snapshot.data() as StudentProfile) : null);
    },
    (error) => {
      onError?.(error);
    }
  );
}

export function subscribeToProgrammeClasses(
  onData: (classes: ClassRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!db) {
    onData([]);
    return () => {};
  }

  return onSnapshot(
    collection(db, 'classes'),
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) => ({
        ...(docSnap.data() as ClassRecord),
        id: docSnap.id,
      }));
      items.sort((a, b) => {
        const keyA = `${a.scheduledDate || ''}T${a.startTime || ''}`;
        const keyB = `${b.scheduledDate || ''}T${b.startTime || ''}`;
        return keyA.localeCompare(keyB);
      });
      onData(items);
    },
    (error) => {
      onError?.(error);
    }
  );
}

export function subscribeToStudentAttendance(
  uid: string,
  onData: (records: AttendanceRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!db) {
    onData([]);
    return () => {};
  }

  const q = query(collection(db, 'attendance'), where('studentUid', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) => ({
        ...(docSnap.data() as AttendanceRecord),
        id: docSnap.id,
      }));
      items.sort((a, b) => {
        const dateA = a.classDate || a.markedAt || '';
        const dateB = b.classDate || b.markedAt || '';
        return dateB.localeCompare(dateA);
      });
      onData(items);
    },
    (error) => {
      onError?.(error);
    }
  );
}

export function subscribeToPublishedAnnouncements(
  onData: (announcements: AnnouncementRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!db) {
    onData([]);
    return () => {};
  }

  const q = query(
    collection(db, 'announcements'),
    where('published', '==', true)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) => ({
        ...(docSnap.data() as AnnouncementRecord),
        id: docSnap.id,
      }));
      items.sort((a, b) => {
        const dateA = a.publishedAt || a.createdAt || '';
        const dateB = b.publishedAt || b.createdAt || '';
        return dateB.localeCompare(dateA);
      });
      onData(items);
    },
    (error) => {
      onError?.(error);
    }
  );
}

export function subscribeToStudentNotifications(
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

export async function markStudentNotificationRead(
  notificationId: string
): Promise<void> {
  if (!db) return;
  await updateDoc(doc(db, 'notifications', notificationId), { read: true });
}

export async function markAllStudentNotificationsRead(
  notificationIds: string[]
): Promise<void> {
  if (!db || notificationIds.length === 0) return;
  const batch = writeBatch(db);
  for (const id of notificationIds) {
    batch.update(doc(db, 'notifications', id), { read: true });
  }
  await batch.commit();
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

  if (response.ok) {
    return (await response.json()) as {
      firstName: string;
      middleName: string;
      surname: string;
      fullName: string;
      whatsappNumber: string;
      updatedAt: string;
    };
  }

  const errorBody = (await response.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
  };

  if (errorBody.code === 'ADMIN_NOT_CONFIGURED' && db) {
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
    errorBody.code || 'profile-update-failed',
    errorBody.error || 'Failed to update personal profile information.'
  );
}

export function calculateAttendanceSummary(
  records: AttendanceRecord[],
  classes: ClassRecord[]
): AttendanceSummaryStats {
  const presentCount = records.filter((r) => r.status === 'present').length;
  const absentCount = records.filter((r) => r.status === 'absent').length;
  const excusedCorrectedCount = records.filter(
    (r) => r.status === 'present' && r.excusedCorrection === true
  ).length;

  const heldClassesCount = classes.filter(
    (c) => c.status === 'completed' || c.held === true
  ).length;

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

export function getLocalTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function classifyClasses(classes: ClassRecord[]): {
  upcoming: ClassRecord[];
  previous: ClassRecord[];
  todayClasses: ClassRecord[];
  nextClass: ClassRecord | null;
} {
  const today = getLocalTodayIsoDate();

  const upcoming = classes
    .filter(
      (item) =>
        item.status === 'scheduled' ||
        item.status === 'live' ||
        item.status === 'rescheduled'
    )
    .sort((a, b) =>
      `${a.scheduledDate}T${a.startTime}`.localeCompare(
        `${b.scheduledDate}T${b.startTime}`
      )
    );

  const previous = classes
    .filter(
      (item) => item.status === 'completed' || item.status === 'cancelled'
    )
    .sort((a, b) =>
      `${b.scheduledDate}T${b.startTime}`.localeCompare(
        `${a.scheduledDate}T${a.startTime}`
      )
    );

  const todayClasses = upcoming.filter((item) => item.scheduledDate === today);

  return {
    upcoming,
    previous,
    todayClasses,
    nextClass: upcoming[0] ?? null,
  };
}
