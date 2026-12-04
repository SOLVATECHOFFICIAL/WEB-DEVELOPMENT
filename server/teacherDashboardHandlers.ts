import { getAdminServices } from './firebaseAdmin';
import { HttpRouteError } from './registrationHandlers';
import { verifyTeacherFromIdToken } from './teacherAuth';

function requireAdmin() {
  const admin = getAdminServices();
  if (!admin) {
    throw new HttpRouteError(
      503,
      'ADMIN_NOT_CONFIGURED',
      'This service is temporarily unavailable. Please try again later.'
    );
  }
  return admin;
}

function sanitizeText(value: unknown, maxLength = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

async function requireVerifiedTeacher(idToken: string) {
  const teacher = await verifyTeacherFromIdToken(idToken);
  if (!teacher.authorized || teacher.role !== 'TEACHER_ADMIN') {
    throw new HttpRouteError(
      403,
      'UNAUTHORIZED_TEACHER',
      'Only authorized Teacher Admins can perform this action.'
    );
  }
  return teacher;
}

// =============================================================================
// 1. Authorized Student Account Deletion (Backend Auth + Firestore + Audit Log)
// =============================================================================
export async function handleDeleteStudentAccount(
  idToken: string,
  payload: { studentUid?: unknown; reason?: unknown }
): Promise<{ studentUid: string; deletedAt: string }> {
  const teacher = await requireVerifiedTeacher(idToken);
  const { auth, db } = requireAdmin();

  const studentUid = sanitizeText(payload.studentUid, 128);
  const reason = sanitizeText(payload.reason, 400);

  if (!studentUid) {
    throw new HttpRouteError(400, 'VALIDATION_ERROR', 'Missing student UID.');
  }

  if (reason.length < 3) {
    throw new HttpRouteError(
      400,
      'REASON_REQUIRED',
      'Provide a clear administrative reason before deleting an account.'
    );
  }

  if (studentUid === teacher.uid) {
    throw new HttpRouteError(
      400,
      'INVALID_TARGET',
      'You cannot delete your own Teacher Admin account.'
    );
  }

  const now = new Date().toISOString();

  const targetMeta = await db.runTransaction(async (tx) => {
    const teacherProfileRef = db.collection('teacherProfiles').doc(studentUid);
    const userRef = db.collection('users').doc(studentUid);
    const studentRef = db.collection('studentProfiles').doc(studentUid);
    const appRef = db.collection('applications').doc(studentUid);

    const [teacherSnap, userSnap, studentSnap, appSnap] = await Promise.all([
      tx.get(teacherProfileRef),
      tx.get(userRef),
      tx.get(studentRef),
      tx.get(appRef),
    ]);

    if (teacherSnap.exists || userSnap.data()?.role === 'TEACHER_ADMIN') {
      throw new HttpRouteError(
        403,
        'INVALID_TARGET',
        'Teacher Admin accounts cannot be deleted through student management.'
      );
    }

    if (!studentSnap.exists && !userSnap.exists && !appSnap.exists) {
      throw new HttpRouteError(
        404,
        'STUDENT_NOT_FOUND',
        'Student account record was not found.'
      );
    }

    const studentData = studentSnap.data() ?? userSnap.data() ?? {};
    const deletedName =
      typeof studentData.fullName === 'string'
        ? studentData.fullName
        : typeof studentData.displayName === 'string'
          ? studentData.displayName
          : 'Student';
    const deletedEmail =
      typeof studentData.email === 'string' ? studentData.email : '';
    const allocatedStudentId =
      typeof studentData.studentId === 'string' && studentData.studentId.length > 0
        ? studentData.studentId
        : undefined;
    const previousStatus =
      typeof studentData.accountStatus === 'string'
        ? studentData.accountStatus
        : undefined;

    if (studentSnap.exists) tx.delete(studentRef);
    if (appSnap.exists) tx.delete(appRef);
    if (userSnap.exists) tx.delete(userRef);

    const auditRef = db.collection('auditLogs').doc();
    tx.set(auditRef, {
      id: auditRef.id,
      action: 'STUDENT_ACCOUNT_DELETED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetStudentUid: studentUid,
      targetLabel: deletedName,
      targetEmail: deletedEmail,
      previousStatus,
      newStatus: 'DELETED',
      ...(allocatedStudentId ? { studentId: allocatedStudentId } : {}),
      reason,
      timestamp: now,
    });

    return { deletedName, deletedEmail, allocatedStudentId };
  });

  // Clean up personal notification/token records outside main transaction
  try {
    const [notificationsSnap, tokensSnap] = await Promise.all([
      db.collection('notifications').where('userId', '==', studentUid).get(),
      db.collection('fcmTokens').where('userId', '==', studentUid).get(),
    ]);
    const batch = db.batch();
    notificationsSnap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
    tokensSnap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
    if (!notificationsSnap.empty || !tokensSnap.empty) {
      await batch.commit();
    }
  } catch {
    // Non-fatal cleanup
  }

  try {
    await auth.deleteUser(studentUid);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code !== 'auth/user-not-found') {
      throw new HttpRouteError(
        500,
        'AUTH_DELETE_FAILED',
        `Firestore records for ${targetMeta.deletedName} were removed, but sign-in removal failed.`
      );
    }
  }

  return { studentUid, deletedAt: now };
}

// =============================================================================
// 2. Class Management (Integration point for Prompt 8 scheduling workflow)
// =============================================================================
export type TeacherClassAction = 'CREATE' | 'EDIT' | 'RESCHEDULE' | 'CANCEL';

export interface TeacherClassPayload {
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

export async function handleTeacherClassMutation(
  idToken: string,
  payload: TeacherClassPayload
): Promise<{ classId: string; status: string; updatedAt: string }> {
  const teacher = await requireVerifiedTeacher(idToken);
  const { db } = requireAdmin();

  const action = payload.action;
  const now = new Date().toISOString();

  if (action === 'CREATE') {
    const title = sanitizeText(payload.title, 160);
    const scheduledDate = sanitizeText(payload.scheduledDate, 20);
    const startTime = sanitizeText(payload.startTime, 12);
    const endTime = sanitizeText(payload.endTime, 12);
    const attendanceType =
      payload.attendanceType === 'online' ? 'online' : 'physical';
    const description = sanitizeText(payload.description, 1200);
    const trackId = sanitizeText(payload.trackId, 60);
    const location = sanitizeText(payload.location, 240);
    const meetingLink = sanitizeText(payload.meetingLink, 400);

    if (!title || !scheduledDate || !startTime || !endTime) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Title, date, start time, and end time are required.'
      );
    }

    if (endTime <= startTime) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'End time must be later than start time.'
      );
    }

    const classRef = db.collection('classes').doc();
    const record = {
      id: classRef.id,
      title,
      description,
      ...(trackId ? { trackId } : {}),
      instructorUid: teacher.uid,
      instructorName: teacher.displayName,
      scheduledDate,
      startTime,
      endTime,
      attendanceType,
      deliveryMode: attendanceType === 'online' ? 'virtual' : 'in_person',
      location,
      meetingLink,
      locationOrLink: attendanceType === 'online' ? meetingLink : location,
      status: 'scheduled',
      held: false,
      createdAt: now,
      updatedAt: now,
    };

    const batch = db.batch();
    batch.set(classRef, record);

    const auditRef = db.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      action: 'CLASS_CREATED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: title,
      newStatus: 'scheduled',
      reason: `${scheduledDate} · ${startTime}–${endTime}`,
      timestamp: now,
    });
    await batch.commit();

    return { classId: classRef.id, status: 'scheduled', updatedAt: now };
  }

  const classId = sanitizeText(payload.classId, 128);
  if (!classId) {
    throw new HttpRouteError(400, 'VALIDATION_ERROR', 'Missing class ID.');
  }

  const classRef = db.collection('classes').doc(classId);
  const classSnap = await classRef.get();
  if (!classSnap.exists) {
    throw new HttpRouteError(404, 'CLASS_NOT_FOUND', 'Class record not found.');
  }
  const existing = classSnap.data()!;

  if (action === 'CANCEL') {
    const reason = sanitizeText(payload.reason, 400);
    const batch = db.batch();
    batch.set(
      classRef,
      {
        status: 'cancelled',
        updatedAt: now,
      },
      { merge: true }
    );
    const auditRef = db.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      action: 'CLASS_CANCELLED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: existing.title || classId,
      previousStatus: existing.status,
      newStatus: 'cancelled',
      ...(reason ? { reason } : {}),
      timestamp: now,
    });
    await batch.commit();
    return { classId, status: 'cancelled', updatedAt: now };
  }

  if (action === 'RESCHEDULE') {
    const scheduledDate = sanitizeText(payload.scheduledDate, 20);
    const startTime = sanitizeText(payload.startTime, 12);
    const endTime = sanitizeText(payload.endTime, 12);
    const reason = sanitizeText(payload.reason, 400);

    if (!scheduledDate || !startTime || !endTime || endTime <= startTime) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Provide a valid new date and time window.'
      );
    }

    const batch = db.batch();
    batch.set(
      classRef,
      {
        scheduledDate,
        startTime,
        endTime,
        status: 'rescheduled',
        updatedAt: now,
      },
      { merge: true }
    );
    const auditRef = db.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      action: 'CLASS_RESCHEDULED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: existing.title || classId,
      previousStatus: existing.status,
      newStatus: 'rescheduled',
      reason: reason || `Moved to ${scheduledDate} · ${startTime}–${endTime}`,
      timestamp: now,
    });
    await batch.commit();
    return { classId, status: 'rescheduled', updatedAt: now };
  }

  if (action === 'EDIT') {
    const title = sanitizeText(payload.title, 160) || existing.title;
    const description = sanitizeText(payload.description, 1200);
    const trackId = sanitizeText(payload.trackId, 60);
    const attendanceType =
      payload.attendanceType === 'online'
        ? 'online'
        : payload.attendanceType === 'physical'
          ? 'physical'
          : existing.attendanceType === 'online'
            ? 'online'
            : 'physical';
    const location = sanitizeText(payload.location, 240);
    const meetingLink = sanitizeText(payload.meetingLink, 400);

    const batch = db.batch();
    batch.set(
      classRef,
      {
        title,
        description,
        trackId,
        attendanceType,
        deliveryMode: attendanceType === 'online' ? 'virtual' : 'in_person',
        location,
        meetingLink,
        locationOrLink: attendanceType === 'online' ? meetingLink : location,
        updatedAt: now,
      },
      { merge: true }
    );
    const auditRef = db.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      action: 'CLASS_UPDATED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: title,
      timestamp: now,
    });
    await batch.commit();
    return {
      classId,
      status: (existing.status as string) || 'scheduled',
      updatedAt: now,
    };
  }

  throw new HttpRouteError(400, 'INVALID_ACTION', 'Unsupported class action.');
}

// =============================================================================
// 3. Attendance Correction (Absent -> Present with Excused tag)
// =============================================================================
export async function handleCorrectAttendanceRecord(
  idToken: string,
  payload: { recordId?: unknown; reason?: unknown }
): Promise<{ recordId: string; status: 'present'; correctedAt: string }> {
  const teacher = await requireVerifiedTeacher(idToken);
  const { db } = requireAdmin();

  const recordId = sanitizeText(payload.recordId, 128);
  const reason = sanitizeText(payload.reason, 400);

  if (!recordId) {
    throw new HttpRouteError(
      400,
      'VALIDATION_ERROR',
      'Missing attendance record ID.'
    );
  }
  if (reason.length < 3) {
    throw new HttpRouteError(
      400,
      'REASON_REQUIRED',
      'Provide a brief excuse reason (minimum 3 characters).'
    );
  }

  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const recordRef = db.collection('attendance').doc(recordId);
    const recordSnap = await tx.get(recordRef);

    if (!recordSnap.exists) {
      throw new HttpRouteError(
        404,
        'ATTENDANCE_NOT_FOUND',
        'Attendance record was not found.'
      );
    }

    const recordData = recordSnap.data()!;
    if (recordData.status === 'present' && recordData.excusedCorrection === true) {
      throw new HttpRouteError(
        409,
        'ALREADY_EXCUSED',
        'This attendance record is already marked Present (Excused).'
      );
    }

    tx.set(
      recordRef,
      {
        status: 'present',
        excusedCorrection: true,
        correctionReason: reason,
        markedBy: 'teacher',
        teacherUid: teacher.uid,
        correctedAt: now,
      },
      { merge: true }
    );

    const auditRef = db.collection('auditLogs').doc();
    tx.set(auditRef, {
      id: auditRef.id,
      action: 'ATTENDANCE_EXCUSED_CORRECTION',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetStudentUid: recordData.studentUid,
      targetLabel:
        recordData.studentName ||
        recordData.classTitle ||
        recordData.studentUid,
      previousStatus: recordData.status || 'absent',
      newStatus: 'present (Excused)',
      reason,
      timestamp: now,
    });
  });

  return { recordId, status: 'present', correctedAt: now };
}

// =============================================================================
// 4. Shared Announcements Management (Create, Edit, Publish/Unpublish, Delete)
// =============================================================================
export type TeacherAnnouncementAction =
  | 'CREATE'
  | 'UPDATE'
  | 'PUBLISH'
  | 'UNPUBLISH'
  | 'DELETE';

export interface TeacherAnnouncementPayload {
  action: TeacherAnnouncementAction;
  announcementId?: string;
  title?: string;
  body?: string;
  audience?: 'all' | 'approved_students' | 'track';
  trackId?: string;
  priority?: 'normal' | 'important';
  publishNow?: boolean;
}

export async function handleTeacherAnnouncementMutation(
  idToken: string,
  payload: TeacherAnnouncementPayload
): Promise<{ announcementId: string; published: boolean; updatedAt: string }> {
  const teacher = await requireVerifiedTeacher(idToken);
  const { db } = requireAdmin();

  const action = payload.action;
  const now = new Date().toISOString();

  if (action === 'CREATE') {
    const title = sanitizeText(payload.title, 200);
    const body = sanitizeText(payload.body, 8000);
    const audience =
      payload.audience === 'approved_students' || payload.audience === 'track'
        ? payload.audience
        : 'all';
    const trackId = audience === 'track' ? sanitizeText(payload.trackId, 60) : '';
    const priority = payload.priority === 'important' ? 'important' : 'normal';
    const published = Boolean(payload.publishNow);

    if (!title || !body) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Announcement title and message body are required.'
      );
    }

    const docRef = db.collection('announcements').doc();
    const batch = db.batch();
    batch.set(docRef, {
      id: docRef.id,
      title,
      body,
      audience,
      ...(trackId ? { trackId } : {}),
      priority,
      authorUid: teacher.uid,
      authorName: teacher.displayName,
      published,
      ...(published ? { publishedAt: now } : {}),
      createdAt: now,
      updatedAt: now,
    });

    const auditRef = db.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      action: published ? 'ANNOUNCEMENT_PUBLISHED' : 'ANNOUNCEMENT_CREATED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: title,
      newStatus: published ? 'published' : 'draft',
      timestamp: now,
    });

    await batch.commit();
    return { announcementId: docRef.id, published, updatedAt: now };
  }

  const announcementId = sanitizeText(payload.announcementId, 128);
  if (!announcementId) {
    throw new HttpRouteError(
      400,
      'VALIDATION_ERROR',
      'Missing announcement ID.'
    );
  }

  const docRef = db.collection('announcements').doc(announcementId);
  const snap = await docRef.get();
  if (!snap.exists) {
    throw new HttpRouteError(
      404,
      'ANNOUNCEMENT_NOT_FOUND',
      'Announcement was not found.'
    );
  }
  const existing = snap.data()!;

  if (action === 'DELETE') {
    const batch = db.batch();
    batch.delete(docRef);
    const auditRef = db.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      action: 'ANNOUNCEMENT_DELETED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: existing.title || announcementId,
      timestamp: now,
    });
    await batch.commit();
    return { announcementId, published: false, updatedAt: now };
  }

  if (action === 'PUBLISH' || action === 'UNPUBLISH') {
    const nextPublished = action === 'PUBLISH';
    const batch = db.batch();
    batch.set(
      docRef,
      {
        published: nextPublished,
        ...(nextPublished ? { publishedAt: existing.publishedAt || now } : {}),
        updatedAt: now,
      },
      { merge: true }
    );
    const auditRef = db.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      action: nextPublished
        ? 'ANNOUNCEMENT_PUBLISHED'
        : 'ANNOUNCEMENT_UNPUBLISHED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: existing.title || announcementId,
      newStatus: nextPublished ? 'published' : 'draft',
      timestamp: now,
    });
    await batch.commit();
    return { announcementId, published: nextPublished, updatedAt: now };
  }

  if (action === 'UPDATE') {
    const title = sanitizeText(payload.title, 200);
    const body = sanitizeText(payload.body, 8000);
    const audience =
      payload.audience === 'approved_students' || payload.audience === 'track'
        ? payload.audience
        : 'all';
    const trackId = audience === 'track' ? sanitizeText(payload.trackId, 60) : '';
    const priority = payload.priority === 'important' ? 'important' : 'normal';
    const nextPublished =
      typeof payload.publishNow === 'boolean'
        ? payload.publishNow
        : Boolean(existing.published);

    if (!title || !body) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Announcement title and message body are required.'
      );
    }

    const batch = db.batch();
    batch.set(
      docRef,
      {
        title,
        body,
        audience,
        trackId,
        priority,
        published: nextPublished,
        ...(nextPublished
          ? { publishedAt: existing.publishedAt || now }
          : {}),
        updatedAt: now,
      },
      { merge: true }
    );
    const auditRef = db.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      action:
        nextPublished && !existing.published
          ? 'ANNOUNCEMENT_PUBLISHED'
          : 'ANNOUNCEMENT_UPDATED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: title,
      newStatus: nextPublished ? 'published' : 'draft',
      timestamp: now,
    });
    await batch.commit();
    return { announcementId, published: nextPublished, updatedAt: now };
  }

  throw new HttpRouteError(
    400,
    'INVALID_ACTION',
    'Unsupported announcement action.'
  );
}

// =============================================================================
// 5. Permitted Programme Preferences (Attendance Defaults & Physical Venue)
// =============================================================================
export interface ProgrammePreferencesPayload {
  defaultAttendanceType?: 'physical' | 'online';
  physicalLocationName?: string;
  physicalLocationAddress?: string;
  defaultAttendanceWindowMinutes?: number;
  supportContactEmail?: string;
}

export async function handleUpdateProgrammePreferences(
  idToken: string,
  payload: ProgrammePreferencesPayload
): Promise<{
  defaultAttendanceType: 'physical' | 'online';
  physicalLocationName: string;
  physicalLocationAddress: string;
  defaultAttendanceWindowMinutes: number;
  supportContactEmail: string;
  updatedAt: string;
}> {
  const teacher = await requireVerifiedTeacher(idToken);
  const { db } = requireAdmin();

  const defaultAttendanceType =
    payload.defaultAttendanceType === 'online' ? 'online' : 'physical';
  const physicalLocationName = sanitizeText(payload.physicalLocationName, 160);
  const physicalLocationAddress = sanitizeText(
    payload.physicalLocationAddress,
    300
  );
  const rawMinutes = Number(payload.defaultAttendanceWindowMinutes);
  const defaultAttendanceWindowMinutes = Number.isFinite(rawMinutes)
    ? Math.max(5, Math.min(180, Math.round(rawMinutes)))
    : 30;
  const supportContactEmail = sanitizeText(payload.supportContactEmail, 160).toLowerCase();

  if (
    supportContactEmail &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportContactEmail)
  ) {
    throw new HttpRouteError(
      400,
      'VALIDATION_ERROR',
      'Enter a valid support contact email address.'
    );
  }

  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const settingsRef = db.collection('applicationSettings').doc('programme');
    tx.set(
      settingsRef,
      {
        id: 'programme',
        programmeName: 'WEBDEV — Web Development Skill Acquisition Programme',
        defaultAttendanceType,
        physicalLocationName,
        physicalLocationAddress,
        defaultAttendanceWindowMinutes,
        supportContactEmail,
        updatedAt: now,
        updatedByUid: teacher.uid,
      },
      { merge: true }
    );

    const auditRef = db.collection('auditLogs').doc();
    tx.set(auditRef, {
      id: auditRef.id,
      action: 'PROGRAMME_PREFERENCES_UPDATED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: `Default ${defaultAttendanceType} · ${defaultAttendanceWindowMinutes} min window`,
      timestamp: now,
    });
  });

  return {
    defaultAttendanceType,
    physicalLocationName,
    physicalLocationAddress,
    defaultAttendanceWindowMinutes,
    supportContactEmail,
    updatedAt: now,
  };
}
