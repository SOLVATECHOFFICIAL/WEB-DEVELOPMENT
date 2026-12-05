import {
  getAdminConfigurationMessage,
  getGlobalStorageServices,
} from './firebaseAdmin.js';
import {
  getCachedActiveTeachers,
  getCachedAnnouncements,
  getCachedApprovedStudents,
  getCachedAuditLogs,
  getCachedClasses,
} from './firestoreCache.js';
import { HttpRouteError } from './registrationHandlers.js';
import { verifyTeacherFromIdToken } from './teacherAuth.js';

function requireGlobalServices() {
  const services = getGlobalStorageServices();
  if (!services) {
    throw new HttpRouteError(
      503,
      'ADMIN_NOT_CONFIGURED',
      getAdminConfigurationMessage()
    );
  }
  return services;
}

async function verifyApprovedStudentOrTeacher(idToken: string): Promise<{
  uid: string;
  isTeacher: boolean;
}> {
  const { primary } = requireGlobalServices();
  const decoded = await primary.auth.verifyIdToken(idToken);
  if (!decoded.uid || decoded.email_verified !== true) {
    throw new HttpRouteError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Email verification is required.'
    );
  }

  const [teachers, students] = await Promise.all([
    getCachedActiveTeachers(primary.db),
    getCachedApprovedStudents(primary.db),
  ]);

  if (teachers.some((t) => t.id === decoded.uid)) {
    return { uid: decoded.uid, isTeacher: true };
  }

  const teacherCheck = await verifyTeacherFromIdToken(idToken);
  if (teacherCheck.authorized) {
    return { uid: decoded.uid, isTeacher: true };
  }

  if (students.some((s) => s.id === decoded.uid)) {
    return { uid: decoded.uid, isTeacher: false };
  }

  // Fallback direct lookup in case student was approved moments ago on another instance
  const studentSnap = await primary.db
    .collection('studentProfiles')
    .doc(decoded.uid)
    .get();
  if (studentSnap.exists && studentSnap.data()?.accountStatus === 'APPROVED') {
    return { uid: decoded.uid, isTeacher: false };
  }

  throw new HttpRouteError(
    403,
    'STUDENT_NOT_APPROVED',
    'Only approved students and Teacher Admins can access programme schedules.'
  );
}

export async function handleGetClasses(idToken: string): Promise<{
  classes: Array<Record<string, unknown>>;
  supporterActive: boolean;
}> {
  await verifyApprovedStudentOrTeacher(idToken);
  const { globalDb, supporterRtdb, isSupporterActive } = requireGlobalServices();
  const docs = await getCachedClasses(globalDb, false, supporterRtdb);

  const items = docs.map((docItem) => ({
    ...docItem.data,
    id: docItem.id,
  })) as Array<
    Record<string, unknown> & {
      scheduledDate?: string;
      startTime?: string;
      createdAt?: string;
    }
  >;

  items.sort((a, b) => {
    const keyA = `${a.scheduledDate || ''}T${a.startTime || ''}|${a.createdAt || ''}`;
    const keyB = `${b.scheduledDate || ''}T${b.startTime || ''}|${b.createdAt || ''}`;
    return keyB.localeCompare(keyA);
  });

  return {
    classes: items,
    supporterActive: isSupporterActive,
  };
}

export async function handleGetAnnouncements(idToken: string): Promise<{
  announcements: Array<Record<string, unknown>>;
  supporterActive: boolean;
}> {
  const { isTeacher } = await verifyApprovedStudentOrTeacher(idToken);
  const { globalDb, supporterRtdb, isSupporterActive } = requireGlobalServices();
  const docs = await getCachedAnnouncements(globalDb, false, supporterRtdb);

  const filtered = isTeacher
    ? docs
    : docs.filter((docItem) => docItem.data?.published === true);

  return {
    announcements: filtered.map((docItem) => ({
      ...docItem.data,
      id: docItem.id,
    })),
    supporterActive: isSupporterActive,
  };
}

export async function handleGetTeacherAuditLogs(idToken: string): Promise<{
  logs: Array<Record<string, unknown>>;
  supporterActive: boolean;
}> {
  const teacher = await verifyTeacherFromIdToken(idToken);
  if (!teacher.authorized || teacher.role !== 'TEACHER_ADMIN') {
    throw new HttpRouteError(
      403,
      'UNAUTHORIZED_TEACHER',
      'Only authorized Teacher Admins can access audit logs.'
    );
  }

  const { globalDb, isSupporterActive } = requireGlobalServices();
  const docs = await getCachedAuditLogs(globalDb, false, 60);

  return {
    logs: docs.map((docItem) => ({
      ...docItem.data,
      id: docItem.id,
    })),
    supporterActive: isSupporterActive,
  };
}
