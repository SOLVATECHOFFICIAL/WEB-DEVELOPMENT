import type { Database } from 'firebase-admin/database';
import {
  getAdminConfigurationMessage,
  getGlobalStorageServices,
} from './firebaseAdmin.js';
import {
  getCachedAllAttendance,
  getCachedAllStudentProfiles,
  getCachedAnnouncements,
  getCachedAttendanceCodes,
  getCachedAuditLogs,
  getCachedClasses,
  getCachedProgrammeSettings,
  getCachedStudentAttendance,
  getCachedStudentProfileByUid,
  getStaleStudentProfileByUid,
  getStaleTeacherProfileByUid,
  getStudentProfileCacheAgeMs,
  signalLiveDashboardField,
  upsertCachedStudentProfile,
} from './firestoreCache.js';
import { HttpRouteError } from './registrationHandlers.js';
import {
  isEmailAllowlisted,
  verifyFirebaseUserFromIdToken,
  verifyTeacherFromIdToken,
} from './teacherAuth.js';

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

async function hasRtdbTeacherGrant(
  rtdb: Database | null | undefined,
  uid: string
): Promise<boolean> {
  if (!rtdb || !uid) return false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const snap = await Promise.race([
      rtdb.ref(`authorizedTeachers/${uid}`).get(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('RTDB timeout')), 2_000);
      }),
    ]);
    return snap.exists() && snap.val() === true;
  } catch {
    return false;
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

async function verifyTeacherAdmin(idToken: string) {
  const teacher = await verifyTeacherFromIdToken(idToken);
  if (!teacher.authorized || teacher.role !== 'TEACHER_ADMIN') {
    throw new HttpRouteError(
      403,
      'UNAUTHORIZED_TEACHER',
      'Only authorized Teacher Admins can access this resource.'
    );
  }
  return teacher;
}

async function verifyApprovedStudentOrTeacher(idToken: string): Promise<{
  uid: string;
  isTeacher: boolean;
}> {
  const { primary } = requireGlobalServices();
  const decoded = await verifyFirebaseUserFromIdToken(idToken);
  if (!decoded.uid || !decoded.emailVerified) {
    throw new HttpRouteError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Email verification is required.'
    );
  }

  let primaryDbError: unknown = null;

  try {
    if (decoded.email && (await isEmailAllowlisted(decoded.email, idToken))) {
      const teacherCheck = await verifyTeacherFromIdToken(idToken);
      if (teacherCheck.authorized) {
        return { uid: decoded.uid, isTeacher: true };
      }
    }
  } catch (err) {
    primaryDbError = err;
  }

  try {
    const student = await getCachedStudentProfileByUid(primary.db, decoded.uid);
    if (student.exists && student.data?.accountStatus === 'APPROVED') {
      return { uid: decoded.uid, isTeacher: false };
    }

    // Re-check once with forceRefresh ONLY if the result came from an older cache entry (> 2s)
    if (getStudentProfileCacheAgeMs(decoded.uid) > 2_000) {
      const freshStudent = await getCachedStudentProfileByUid(
        primary.db,
        decoded.uid,
        true
      );
      if (
        freshStudent.exists &&
        freshStudent.data?.accountStatus === 'APPROVED'
      ) {
        return { uid: decoded.uid, isTeacher: false };
      }
    }
  } catch (err) {
    primaryDbError = err;
  }

  // Fallback when Primary Firestore is throttled or temporarily timing out:
  // allow verified sessions already confirmed in stale memory cache or RTDB teacher grants
  const staleTeacher = getStaleTeacherProfileByUid(decoded.uid);
  if (
    staleTeacher &&
    staleTeacher.data?.active === true &&
    staleTeacher.data?.role === 'TEACHER_ADMIN'
  ) {
    return { uid: decoded.uid, isTeacher: true };
  }

  const staleStudent = getStaleStudentProfileByUid(decoded.uid);
  if (staleStudent?.exists && staleStudent.data?.accountStatus === 'APPROVED') {
    return { uid: decoded.uid, isTeacher: false };
  }

  if (primaryDbError) {
    if (await hasRtdbTeacherGrant(primary.rtdb, decoded.uid)) {
      return { uid: decoded.uid, isTeacher: true };
    }
    throw primaryDbError;
  }

  throw new HttpRouteError(
    403,
    'STUDENT_NOT_APPROVED',
    'Only approved students and Teacher Admins can access programme schedules.'
  );
}

export async function handleGetClasses(
  idToken: string,
  forceRefresh = false
): Promise<{
  classes: Array<Record<string, unknown>>;
  supporterActive: boolean;
}> {
  await verifyApprovedStudentOrTeacher(idToken);
  const { globalDb, supporterRtdb, isSupporterActive } = requireGlobalServices();
  const docs = await getCachedClasses(globalDb, forceRefresh, supporterRtdb);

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

export async function handleGetAnnouncements(
  idToken: string,
  forceRefresh = false
): Promise<{
  announcements: Array<Record<string, unknown>>;
  supporterActive: boolean;
}> {
  const { isTeacher } = await verifyApprovedStudentOrTeacher(idToken);
  const { globalDb, supporterRtdb, isSupporterActive } = requireGlobalServices();
  const docs = await getCachedAnnouncements(
    globalDb,
    forceRefresh,
    supporterRtdb
  );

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

export async function handleGetTeacherAuditLogs(
  idToken: string,
  forceRefresh = false
): Promise<{
  logs: Array<Record<string, unknown>>;
  supporterActive: boolean;
}> {
  await verifyTeacherAdmin(idToken);

  const { globalDb, isSupporterActive } = requireGlobalServices();
  const docs = await getCachedAuditLogs(globalDb, forceRefresh, 60);

  return {
    logs: docs.map((docItem) => ({
      ...docItem.data,
      id: docItem.id,
    })),
    supporterActive: isSupporterActive,
  };
}

async function promoteVerifiedStudentIfPending(
  primary: NonNullable<ReturnType<typeof getGlobalStorageServices>>['primary'],
  uid: string,
  studentData: Record<string, unknown>,
  options: { signalDashboard?: boolean } = {}
): Promise<Record<string, unknown>> {
  if (studentData.accountStatus !== 'EMAIL_VERIFICATION_PENDING') {
    return studentData;
  }

  const now = new Date().toISOString();
  try {
    await primary.db.runTransaction(async (tx) => {
      const studentRef = primary.db.collection('studentProfiles').doc(uid);
      const userRef = primary.db.collection('users').doc(uid);
      const appRef = primary.db.collection('applications').doc(uid);
      const [studentSnap, userSnap, appSnap] = await Promise.all([
        tx.get(studentRef),
        tx.get(userRef),
        tx.get(appRef),
      ]);
      if (
        studentSnap.exists &&
        studentSnap.data()?.accountStatus === 'EMAIL_VERIFICATION_PENDING'
      ) {
        tx.set(
          studentRef,
          { accountStatus: 'AWAITING_APPROVAL', updatedAt: now },
          { merge: true }
        );
      }
      if (userSnap.exists) {
        tx.set(
          userRef,
          {
            emailVerified: true,
            ...(userSnap.data()?.accountStatus === 'EMAIL_VERIFICATION_PENDING'
              ? { accountStatus: 'AWAITING_APPROVAL' }
              : {}),
            updatedAt: now,
          },
          { merge: true }
        );
      }
      if (
        appSnap.exists &&
        appSnap.data()?.status === 'EMAIL_VERIFICATION_PENDING'
      ) {
        tx.set(
          appRef,
          { status: 'AWAITING_APPROVAL', updatedAt: now },
          { merge: true }
        );
      }
    });

    const updatedProfile: Record<string, unknown> = {
      ...studentData,
      accountStatus: 'AWAITING_APPROVAL',
      updatedAt: now,
    };
    upsertCachedStudentProfile(uid, updatedProfile, false);
    if (options.signalDashboard !== false) {
      signalLiveDashboardField(primary.rtdb, {
        studentsUpdatedAt: Date.now(),
      });
    }
    return updatedProfile;
  } catch {
    return studentData;
  }
}

export async function handleGetAuthSession(idToken: string): Promise<{
  role: 'TEACHER_ADMIN' | 'STUDENT' | 'NONE';
  canManageTeachers: boolean;
  removedTeacher: boolean;
  studentStatus: string;
  studentId: string | null;
  statusReason: string | null;
  profile: Record<string, unknown> | null;
}> {
  const { primary } = requireGlobalServices();
  const decoded = await verifyFirebaseUserFromIdToken(idToken);
  if (!decoded.uid || !decoded.email) {
    throw new HttpRouteError(
      401,
      'INVALID_AUTH_TOKEN',
      'Authenticated account details were not found.'
    );
  }

  if (decoded.emailVerified && (await isEmailAllowlisted(decoded.email, idToken))) {
    const teacher = await verifyTeacherFromIdToken(idToken);
    if (teacher.authorized && teacher.role === 'TEACHER_ADMIN') {
      return {
        role: 'TEACHER_ADMIN',
        canManageTeachers: teacher.canManageTeachers,
        removedTeacher: false,
        studentStatus: 'NONE',
        studentId: null,
        statusReason: null,
        profile: null,
      };
    }
  }

  const student = await getCachedStudentProfileByUid(primary.db, decoded.uid);
  if (student.exists && student.data) {
    let profileData = student.data;
    if (
      profileData.accountStatus === 'EMAIL_VERIFICATION_PENDING' &&
      decoded.emailVerified
    ) {
      profileData = await promoteVerifiedStudentIfPending(
        primary,
        decoded.uid,
        profileData
      );
    }
    const rawStatus =
      typeof profileData.accountStatus === 'string'
        ? profileData.accountStatus
        : 'AWAITING_APPROVAL';

    return {
      role: 'STUDENT',
      canManageTeachers: false,
      removedTeacher: false,
      studentStatus: rawStatus,
      studentId:
        typeof profileData.studentId === 'string'
          ? profileData.studentId
          : null,
      statusReason:
        typeof profileData.statusReason === 'string'
          ? profileData.statusReason
          : null,
      profile: {
        ...profileData,
        uid: decoded.uid,
      },
    };
  }

  // Check if user doc marks REMOVED_TEACHER without keeping a student profile
  try {
    const userSnap = await Promise.race([
      primary.db.collection('users').doc(decoded.uid).get(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3_500)),
    ]);
    if (userSnap && userSnap.exists && userSnap.data()?.role === 'REMOVED_TEACHER') {
      return {
        role: 'NONE',
        canManageTeachers: false,
        removedTeacher: true,
        studentStatus: 'NONE',
        studentId: null,
        statusReason: null,
        profile: null,
      };
    }
  } catch {
    // Non-fatal fallback
  }

  return {
    role: 'NONE',
    canManageTeachers: false,
    removedTeacher: false,
    studentStatus: 'NONE',
    studentId: null,
    statusReason: null,
    profile: null,
  };
}

export async function handleGetStudentProfile(
  idToken: string,
  forceRefresh = false
): Promise<{ profile: Record<string, unknown> | null }> {
  const { primary } = requireGlobalServices();
  const decoded = await verifyFirebaseUserFromIdToken(idToken);
  if (!decoded.uid) {
    throw new HttpRouteError(401, 'INVALID_AUTH_TOKEN', 'Invalid auth token.');
  }

  const student = await getCachedStudentProfileByUid(
    primary.db,
    decoded.uid,
    forceRefresh
  );
  if (!student.exists || !student.data) {
    return { profile: null };
  }

  let profileData = student.data;
  if (
    profileData.accountStatus === 'EMAIL_VERIFICATION_PENDING' &&
    decoded.emailVerified
  ) {
    profileData = await promoteVerifiedStudentIfPending(
      primary,
      decoded.uid,
      profileData
    );
  }

  return {
    profile: {
      ...profileData,
      uid: decoded.uid,
    },
  };
}

export async function handleGetStudentAttendance(
  idToken: string,
  forceRefresh = false
): Promise<{ records: Array<Record<string, unknown>> }> {
  const { primary } = requireGlobalServices();
  const decoded = await verifyFirebaseUserFromIdToken(idToken);
  if (!decoded.uid || !decoded.emailVerified) {
    throw new HttpRouteError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Email verification is required.'
    );
  }

  const student = await getCachedStudentProfileByUid(primary.db, decoded.uid);
  if (!student.exists || student.data?.accountStatus !== 'APPROVED') {
    throw new HttpRouteError(
      403,
      'STUDENT_NOT_APPROVED',
      'Only approved students can view their attendance records.'
    );
  }

  const docs = await getCachedStudentAttendance(
    primary.db,
    decoded.uid,
    forceRefresh,
    300
  );
  return {
    records: docs.map((docItem) => ({
      ...docItem.data,
      id: docItem.id,
    })),
  };
}

export async function handleGetTeacherStudents(
  idToken: string,
  forceRefresh = false
): Promise<{ students: Array<Record<string, unknown>> }> {
  const teacher = await verifyTeacherAdmin(idToken);
  const { primary } = requireGlobalServices();
  const docs = await getCachedAllStudentProfiles(primary.db, forceRefresh);

  const visibleDocs = docs
    .filter((docItem) => docItem.id !== teacher.uid)
    .slice(0, 400);

  const pendingDocs = visibleDocs.filter(
    (docItem) => docItem.data?.accountStatus === 'EMAIL_VERIFICATION_PENDING'
  );

  const promotedByUid = new Map<string, Record<string, unknown>>();
  if (pendingDocs.length > 0) {
    try {
      for (let i = 0; i < pendingDocs.length; i += 100) {
        const chunk = pendingDocs.slice(i, i + 100);
        const usersRes = await primary.auth.getUsers(
          chunk.map((docItem) => ({ uid: docItem.id }))
        );
        const verifiedUids = new Set(
          usersRes.users
            .filter((userRecord) => userRecord.emailVerified)
            .map((userRecord) => userRecord.uid)
        );
        if (verifiedUids.size > 0) {
          await Promise.all(
            chunk
              .filter((docItem) => verifiedUids.has(docItem.id))
              .map(async (docItem) => {
                const updated = await promoteVerifiedStudentIfPending(
                  primary,
                  docItem.id,
                  docItem.data,
                  { signalDashboard: false }
                );
                promotedByUid.set(docItem.id, updated);
              })
          );
        }
      }
      if (promotedByUid.size > 0) {
        signalLiveDashboardField(primary.rtdb, {
          studentsUpdatedAt: Date.now(),
        });
      }
    } catch {
      // Non-fatal if Firebase Auth batch lookup transiently fails
    }
  }

  const students = visibleDocs.map((docItem) => ({
    ...(promotedByUid.get(docItem.id) ?? docItem.data),
    uid: docItem.id,
  }));

  return { students };
}

export async function handleGetTeacherAttendance(
  idToken: string,
  options: {
    forceRefresh?: boolean;
    classId?: string;
    limit?: number;
  } = {}
): Promise<{ records: Array<Record<string, unknown>> }> {
  await verifyTeacherAdmin(idToken);
  const { primary } = requireGlobalServices();
  const docs = await getCachedAllAttendance(
    primary.db,
    Boolean(options.forceRefresh)
  );

  const classIdFilter =
    typeof options.classId === 'string' ? options.classId.trim() : '';
  const filtered = classIdFilter
    ? docs.filter((docItem) => docItem.data?.classId === classIdFilter)
    : docs;

  const limitCount =
    typeof options.limit === 'number' &&
    Number.isFinite(options.limit) &&
    options.limit > 0
      ? Math.min(Math.round(options.limit), 2000)
      : 1500;

  return {
    records: filtered.slice(0, limitCount).map((docItem) => ({
      ...docItem.data,
      id: docItem.id,
    })),
  };
}

export async function handleGetTeacherAttendanceCodes(
  idToken: string,
  options: {
    forceRefresh?: boolean;
    classId?: string;
    limit?: number;
  } = {}
): Promise<{ codes: Array<Record<string, unknown>> }> {
  await verifyTeacherAdmin(idToken);
  const { primary } = requireGlobalServices();
  const docs = await getCachedAttendanceCodes(
    primary.db,
    Boolean(options.forceRefresh),
    120
  );

  const classIdFilter =
    typeof options.classId === 'string' ? options.classId.trim() : '';
  const filtered = classIdFilter
    ? docs.filter((docItem) => docItem.data?.classId === classIdFilter)
    : docs;

  const limitCount =
    typeof options.limit === 'number' &&
    Number.isFinite(options.limit) &&
    options.limit > 0
      ? Math.min(Math.round(options.limit), 120)
      : 80;

  return {
    codes: filtered.slice(0, limitCount).map((docItem) => ({
      ...docItem.data,
      id: docItem.id,
    })),
  };
}

export async function handleGetTeacherProgrammeSettings(
  idToken: string,
  forceRefresh = false
): Promise<{ settings: Record<string, unknown> | null }> {
  await verifyTeacherAdmin(idToken);
  const { primary } = requireGlobalServices();
  const res = await getCachedProgrammeSettings(primary.db, forceRefresh);

  if (!res.exists || !res.data) {
    return { settings: null };
  }

  return {
    settings: {
      id: 'programme',
      ...res.data,
    },
  };
}
