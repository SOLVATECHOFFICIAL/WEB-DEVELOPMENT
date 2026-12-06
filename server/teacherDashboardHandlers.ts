import type { Firestore } from 'firebase-admin/firestore';
import {
  ALLOWED_ATTENDANCE_RADII,
  DEFAULT_ATTENDANCE_RADIUS_METERS,
  PROGRAMME_TIMEZONE,
  getClassLifecyclePermissions,
  isValidWhatsAppLink,
  validateClassSchedule,
  type ScheduleableClassLike,
} from '../shared/classSchedule.js';
import { syncLiveAttendanceRtdb } from './attendanceHandlers.js';
import {
  getAdminConfigurationMessage,
  getGlobalStorageServices,
} from './firebaseAdmin.js';
import {
  getCachedAnnouncements,
  getCachedClasses,
  invalidateAnnouncementsCache,
  invalidateClassesCache,
  invalidateFcmTokensCache,
  invalidateUserNotificationsCache,
  invalidateUserPrefsCache,
  markCachedAttendanceCodesRevokedByClassId,
  prependCachedAuditLog,
  removeCachedAttendanceByClassId,
  removeCachedStudentProfile,
  signalLiveDashboardField,
  upsertCachedAttendanceRecord,
  upsertCachedProgrammeSettings,
} from './firestoreCache.js';
import { deliverNotificationsToApprovedStudents, deliverNotificationsToUsers } from './notificationService.js';
import { processScheduledClassReminders } from './reminderService.js';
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

function sanitizeText(value: unknown, maxLength = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function isValidDocId(value: string): boolean {
  return Boolean(value) && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
}

function normalizeRadius(value: unknown): number {
  const parsed = Number(value);
  if (
    Number.isFinite(parsed) &&
    (ALLOWED_ATTENDANCE_RADII as readonly number[]).includes(parsed)
  ) {
    return parsed;
  }
  if (Number.isFinite(parsed) && parsed >= 10 && parsed <= 500) {
    return Math.round(parsed);
  }
  return DEFAULT_ATTENDANCE_RADIUS_METERS;
}

async function invalidateCachedInstitutionReport(db: Firestore): Promise<void> {
  await db
    .collection('reports')
    .doc('institution_summary_v1')
    .delete()
    .catch(() => undefined);
}

async function commitOperationsInChunks(
  db: Firestore,
  operations: Array<(batch: ReturnType<Firestore['batch']>) => void>
): Promise<void> {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
    const batch = db.batch();
    for (const op of operations.slice(i, i + CHUNK_SIZE)) {
      op(batch);
    }
    await batch.commit();
  }
}

// =============================================================================
// 1. Delete Student Account
// =============================================================================
export async function handleDeleteStudentAccount(
  idToken: string,
  payload: { studentUid?: unknown; reason?: unknown }
): Promise<{ studentUid: string; deletedAt: string }> {
  const teacher = await requireVerifiedTeacher(idToken);
  const { primary, globalDb } = requireGlobalServices();
  const { auth, db } = primary;

  const studentUid = sanitizeText(payload.studentUid, 128);
  const reason = sanitizeText(payload.reason, 400);

  if (!isValidDocId(studentUid)) {
    throw new HttpRouteError(400, 'VALIDATION_ERROR', 'Invalid student UID.');
  }
  if (reason.length < 3) {
    throw new HttpRouteError(
      400,
      'REASON_REQUIRED',
      'Provide a clear administrative reason before removing a student account.'
    );
  }

  const studentRef = db.collection('studentProfiles').doc(studentUid);
  const studentSnap = await studentRef.get();
  if (!studentSnap.exists) {
    throw new HttpRouteError(
      404,
      'STUDENT_NOT_FOUND',
      'Student profile record was not found.'
    );
  }

  const userSnap = await db.collection('users').doc(studentUid).get();
  if (userSnap.exists && userSnap.data()?.role === 'TEACHER_ADMIN') {
    throw new HttpRouteError(
      400,
      'INVALID_TARGET',
      'Teacher accounts cannot be deleted through student management.'
    );
  }

  const studentData = studentSnap.data()!;
  const now = new Date().toISOString();

  const batch = db.batch();
  batch.delete(studentRef);
  batch.delete(db.collection('applications').doc(studentUid));
  batch.delete(db.collection('users').doc(studentUid));
  await batch.commit();

  const globalBatch = globalDb.batch();
  globalBatch.delete(globalDb.collection('notificationPreferences').doc(studentUid));
  const auditRef = globalDb.collection('auditLogs').doc();
  const auditEntry: Record<string, unknown> = {
    id: auditRef.id,
    action: 'STUDENT_ACCOUNT_DELETED',
    actorUid: teacher.uid,
    actorEmail: teacher.email,
    targetStudentUid: studentUid,
    targetEmail:
      typeof studentData.email === 'string' ? studentData.email : undefined,
    targetLabel:
      typeof studentData.fullName === 'string'
        ? studentData.fullName
        : undefined,
    previousStatus:
      typeof studentData.accountStatus === 'string'
        ? studentData.accountStatus
        : undefined,
    newStatus: 'DELETED',
    reason,
    timestamp: now,
  };
  globalBatch.set(auditRef, auditEntry);
  await globalBatch.commit();

  removeCachedStudentProfile(studentUid);
  invalidateUserPrefsCache(studentUid);
  invalidateFcmTokensCache(studentUid);
  invalidateUserNotificationsCache(studentUid);
  prependCachedAuditLog(auditRef.id, auditEntry);
  await invalidateCachedInstitutionReport(globalDb);
  signalLiveDashboardField(primary.rtdb, { studentsUpdatedAt: Date.now() });

  // Best-effort cleanup of auth user and related tokens/notifications
  await auth.deleteUser(studentUid).catch(() => undefined);

  return {
    studentUid,
    deletedAt: now,
  };
}

// =============================================================================
// 2. Teacher Class Create / Edit / Reschedule / Cancel
// =============================================================================
export interface TeacherClassPayload {
  action?: unknown;
  classId?: unknown;
  title?: unknown;
  subName?: unknown;
  description?: unknown;
  trackId?: unknown;
  scheduledDate?: unknown;
  startTime?: unknown;
  endTime?: unknown;
  attendanceOpensAt?: unknown;
  attendanceClosesAt?: unknown;
  attendanceType?: unknown;
  attendanceRadiusMeters?: unknown;
  location?: unknown;
  locationAddress?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  locationAccuracyMeters?: unknown;
  locationConfirmedAt?: unknown;
  saveAsDefaultLocation?: unknown;
  meetingPlatform?: unknown;
  meetingLink?: unknown;
  whatsappInstructions?: unknown;
  reason?: unknown;
  notifyParticipants?: unknown;
}

export async function handleTeacherClassMutation(
  idToken: string,
  payload: TeacherClassPayload
): Promise<{
  classId: string;
  status: string;
  updatedAt: string;
  notificationsQueued?: number;
}> {
  const teacher = await requireVerifiedTeacher(idToken);
  const { primary, globalDb, supporterRtdb } = requireGlobalServices();
  const { db, rtdb, messaging } = primary;

  const action = sanitizeText(payload.action, 24).toUpperCase();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const notifyParticipants = payload.notifyParticipants !== false;

  if (action === 'CREATE') {
    const title = sanitizeText(payload.title, 160);
    const subName = sanitizeText(payload.subName, 80);
    const description = sanitizeText(payload.description, 1200);
    const trackId = sanitizeText(payload.trackId, 64);
    const scheduledDate = sanitizeText(payload.scheduledDate, 16);
    const startTime = sanitizeText(payload.startTime, 10);
    const endTime = sanitizeText(payload.endTime, 10);
    const attendanceOpensAt =
      sanitizeText(payload.attendanceOpensAt, 10) || startTime;
    const attendanceClosesAt =
      sanitizeText(payload.attendanceClosesAt, 10) || endTime;
    const isOnline = payload.attendanceType === 'online';

    if (!title) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Class title is required.'
      );
    }

    const scheduleErr = validateClassSchedule({
      scheduledDate,
      startTime,
      endTime,
      attendanceOpensAt,
      attendanceClosesAt,
      nowMs,
    });
    if (scheduleErr) {
      throw new HttpRouteError(400, 'VALIDATION_ERROR', scheduleErr);
    }

    const radius = normalizeRadius(payload.attendanceRadiusMeters);
    const location = sanitizeText(payload.location, 200);
    const locationAddress = sanitizeText(payload.locationAddress, 300);
    const meetingLink = sanitizeText(payload.meetingLink, 500);
    const whatsappInstructions = sanitizeText(
      payload.whatsappInstructions,
      800
    );

    if (isOnline) {
      if (meetingLink && !isValidWhatsAppLink(meetingLink)) {
        throw new HttpRouteError(
          400,
          'VALIDATION_ERROR',
          'Enter a valid WhatsApp group or call link.'
        );
      }
    } else if (!location) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Classroom location name is required for physical classes.'
      );
    }

    const hasCoords =
      typeof payload.latitude === 'number' &&
      Number.isFinite(payload.latitude) &&
      typeof payload.longitude === 'number' &&
      Number.isFinite(payload.longitude);

    const classRef = globalDb.collection('classes').doc();
    const classRecord = {
      id: classRef.id,
      title,
      ...(subName ? { subName } : {}),
      description,
      ...(trackId ? { trackId } : {}),
      instructorUid: teacher.uid,
      instructorName: teacher.displayName,
      timezone: PROGRAMME_TIMEZONE,
      scheduledDate,
      startTime,
      endTime,
      attendanceOpensAt,
      attendanceClosesAt,
      attendanceType: isOnline ? ('online' as const) : ('physical' as const),
      deliveryMode: isOnline ? ('virtual' as const) : ('in_person' as const),
      ...(isOnline
        ? {
            meetingPlatform: 'whatsapp' as const,
            meetingLink,
            whatsappInstructions,
            locationOrLink: meetingLink,
          }
        : {
            attendanceRadiusMeters: radius,
            location,
            locationAddress,
            ...(hasCoords
              ? {
                  latitude: payload.latitude as number,
                  longitude: payload.longitude as number,
                  ...(typeof payload.locationAccuracyMeters === 'number'
                    ? {
                        locationAccuracyMeters: payload.locationAccuracyMeters,
                      }
                    : {}),
                  locationConfirmedAt:
                    sanitizeText(payload.locationConfirmedAt, 40) || nowIso,
                }
              : {}),
            locationOrLink: location,
          }),
      status: 'scheduled' as const,
      held: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const globalBatch = globalDb.batch();
    globalBatch.set(classRef, classRecord);

    const auditRef = globalDb.collection('auditLogs').doc();
    const auditEntry: Record<string, unknown> = {
      id: auditRef.id,
      action: 'CLASS_CREATED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: title,
      newStatus: `${scheduledDate} ${startTime}-${endTime}`,
      timestamp: nowIso,
    };
    globalBatch.set(auditRef, auditEntry);

    await globalBatch.commit();

    if (!isOnline && payload.saveAsDefaultLocation !== false && location) {
      const settingsPatch: Record<string, unknown> = {
        id: 'programme',
        programmeName: 'WEBDEV — Web Development Skill Acquisition Programme',
        physicalLocationName: location,
        ...(locationAddress ? { physicalLocationAddress: locationAddress } : {}),
        defaultAttendanceRadiusMeters: radius,
        ...(hasCoords
          ? {
              physicalLatitude: payload.latitude as number,
              physicalLongitude: payload.longitude as number,
              ...(typeof payload.locationAccuracyMeters === 'number'
                ? {
                    physicalLocationAccuracyMeters:
                      payload.locationAccuracyMeters,
                  }
                : {}),
              physicalLocationConfirmedAt:
                sanitizeText(payload.locationConfirmedAt, 40) || nowIso,
              physicalLocationConfirmedByUid: teacher.uid,
            }
          : {}),
        updatedAt: nowIso,
        updatedByUid: teacher.uid,
      };
      await db
        .collection('applicationSettings')
        .doc('programme')
        .set(settingsPatch, { merge: true });
      upsertCachedProgrammeSettings(settingsPatch, true);
      signalLiveDashboardField(rtdb, { settingsUpdatedAt: nowMs });
    }

    invalidateClassesCache(supporterRtdb);
    prependCachedAuditLog(auditRef.id, auditEntry);
    await invalidateCachedInstitutionReport(globalDb);
    const refreshedClasses = await getCachedClasses(globalDb, true, supporterRtdb);
    await Promise.all([
      rtdb.ref('liveState/classesUpdatedAt').set(nowMs).catch(() => undefined),
      syncLiveAttendanceRtdb(
        globalDb,
        rtdb,
        nowMs,
        refreshedClasses,
        true,
        supporterRtdb
      ),
    ]);

    let notificationsQueued = 0;
    if (notifyParticipants) {
      const notifRes = await deliverNotificationsToApprovedStudents({
        db: globalDb,
        identityDb: db,
        rtdb,
        messaging,
        trackIdFilter: trackId || undefined,
        title: `New Class Scheduled: ${title}`,
        body: `${scheduledDate} · ${startTime} – ${endTime} WAT (${isOnline ? 'Online' : location})`,
        category: 'class',
        eventType: 'class_created',
        actionRoute: '/student/classes',
        classId: classRef.id,
        dedupeKey: `class_created_${classRef.id}`,
        now: nowIso,
      });
      notificationsQueued = notifRes.notificationsCreated;
    }

    void processScheduledClassReminders(Date.now(), refreshedClasses).catch(
      () => undefined
    );

    return {
      classId: classRef.id,
      status: 'scheduled',
      updatedAt: nowIso,
      notificationsQueued,
    };
  }

  const classId = sanitizeText(payload.classId, 128);
  if (!isValidDocId(classId)) {
    throw new HttpRouteError(400, 'VALIDATION_ERROR', 'Invalid class ID.');
  }

  const classRef = globalDb.collection('classes').doc(classId);
  const classSnap = await classRef.get();
  if (!classSnap.exists) {
    throw new HttpRouteError(404, 'CLASS_NOT_FOUND', 'Class was not found.');
  }
  const existing = classSnap.data()!;
  const lifecycle = getClassLifecyclePermissions(
    existing as ScheduleableClassLike,
    nowMs
  );

  if (action === 'CANCEL') {
    if (lifecycle.isCancelled) {
      throw new HttpRouteError(
        409,
        'ALREADY_CANCELLED',
        'This class has already been cancelled.'
      );
    }
    if (!lifecycle.canCancel || lifecycle.isFinished) {
      throw new HttpRouteError(
        409,
        'CLASS_FINISHED',
        'This class has already finished and cannot be cancelled. You can only view attendance records or excuse absent students.'
      );
    }

    const reason = sanitizeText(payload.reason, 400);

    // Permanently remove all attendance records (present, absent, excused) and revoke codes for this class
    const [attendanceSnap, codesSnap, hashesSnap] = await Promise.all([
      db.collection('attendance').where('classId', '==', classId).get(),
      db.collection('attendanceCodes').where('classId', '==', classId).get(),
      db.collection('attendanceCodeHashes').where('classId', '==', classId).get(),
    ]);

    const removedAttendanceCount = attendanceSnap.size;
    const primaryOps: Array<(batch: ReturnType<Firestore['batch']>) => void> = [];

    for (const docSnap of attendanceSnap.docs) {
      primaryOps.push((batch) => batch.delete(docSnap.ref));
    }

    for (const codeSnap of codesSnap.docs) {
      const codeData = codeSnap.data();
      if (codeData?.revoked !== true || codeData?.status !== 'revoked') {
        primaryOps.push((batch) =>
          batch.set(
            codeSnap.ref,
            {
              revoked: true,
              status: 'revoked',
              revokedAt: nowIso,
              revokedByUid: teacher.uid,
              revokedByName: teacher.displayName,
              revokedReason: 'Class cancelled',
            },
            { merge: true }
          )
        );
      }
    }

    for (const hashSnap of hashesSnap.docs) {
      primaryOps.push((batch) => batch.delete(hashSnap.ref));
    }

    if (primaryOps.length > 0) {
      await commitOperationsInChunks(db, primaryOps);
    }

    const globalBatch = globalDb.batch();
    globalBatch.set(
      classRef,
      {
        status: 'cancelled',
        held: false,
        absencesFinalizedAt: null,
        attendanceRemovedCount: removedAttendanceCount,
        cancelledAt: nowIso,
        cancelledByUid: teacher.uid,
        ...(reason ? { cancelledReason: reason } : {}),
        updatedAt: nowIso,
      },
      { merge: true }
    );
    const auditRef = globalDb.collection('auditLogs').doc();
    const auditEntry: Record<string, unknown> = {
      id: auditRef.id,
      action: 'CLASS_CANCELLED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: (existing.title as string) || classId,
      previousStatus: existing.status,
      newStatus:
        removedAttendanceCount > 0
          ? `cancelled (${removedAttendanceCount} attendance removed)`
          : 'cancelled',
      ...(reason ? { reason } : {}),
      timestamp: nowIso,
    };
    globalBatch.set(auditRef, auditEntry);
    await globalBatch.commit();

    invalidateClassesCache(supporterRtdb);
    removeCachedAttendanceByClassId(classId);
    markCachedAttendanceCodesRevokedByClassId(classId, {
      revoked: true,
      status: 'revoked',
      revokedAt: nowIso,
      revokedByUid: teacher.uid,
      revokedByName: teacher.displayName,
      revokedReason: 'Class cancelled',
    });
    prependCachedAuditLog(auditRef.id, auditEntry);
    signalLiveDashboardField(rtdb, { codesUpdatedAt: nowMs });
    await invalidateCachedInstitutionReport(globalDb);
    const refreshedClasses = await getCachedClasses(globalDb, true, supporterRtdb);
    await Promise.all([
      rtdb.ref('liveState/classesUpdatedAt').set(nowMs).catch(() => undefined),
      syncLiveAttendanceRtdb(
        globalDb,
        rtdb,
        nowMs,
        refreshedClasses,
        true,
        supporterRtdb
      ),
    ]);

    let notificationsQueued = 0;
    if (notifyParticipants) {
      const notifRes = await deliverNotificationsToApprovedStudents({
        db: globalDb,
        identityDb: db,
        rtdb,
        messaging,
        trackIdFilter:
          typeof existing.trackId === 'string' && existing.trackId
            ? existing.trackId
            : undefined,
        title: `Class Cancelled: ${existing.title || 'WEBDEV Session'}`,
        body: reason
          ? `The session scheduled for ${existing.scheduledDate} has been cancelled and any recorded attendance has been removed. Reason: ${reason}`
          : `The session scheduled for ${existing.scheduledDate} has been cancelled and any recorded attendance has been removed.`,
        category: 'class',
        eventType: 'class_cancelled',
        actionRoute: '/student/classes',
        classId,
        dedupeKey: `class_cancelled_${classId}_${nowIso}`,
        now: nowIso,
      });
      notificationsQueued = notifRes.notificationsCreated;
    }

    return {
      classId,
      status: 'cancelled',
      updatedAt: nowIso,
      notificationsQueued,
    };
  }

  if (action === 'RESCHEDULE') {
    if (!lifecycle.canReschedule) {
      if (lifecycle.isFinished) {
        throw new HttpRouteError(
          409,
          'CLASS_FINISHED',
          'This class has already finished and cannot be rescheduled.'
        );
      }
      if (lifecycle.isCancelled) {
        throw new HttpRouteError(
          409,
          'CLASS_CANCELLED',
          'Cancelled classes cannot be rescheduled.'
        );
      }
      throw new HttpRouteError(
        409,
        'CLASS_ALREADY_STARTED',
        'This class has already started and is now permanent. It can no longer be rescheduled.'
      );
    }

    const scheduledDate = sanitizeText(payload.scheduledDate, 16);
    const startTime = sanitizeText(payload.startTime, 10);
    const endTime = sanitizeText(payload.endTime, 10);
    const attendanceOpensAt =
      sanitizeText(payload.attendanceOpensAt, 10) || startTime;
    const attendanceClosesAt =
      sanitizeText(payload.attendanceClosesAt, 10) || endTime;
    const reason = sanitizeText(payload.reason, 400);

    const scheduleErr = validateClassSchedule({
      scheduledDate,
      startTime,
      endTime,
      attendanceOpensAt,
      attendanceClosesAt,
      nowMs,
    });
    if (scheduleErr) {
      throw new HttpRouteError(400, 'VALIDATION_ERROR', scheduleErr);
    }

    await classRef.set(
      {
        scheduledDate,
        startTime,
        endTime,
        attendanceOpensAt,
        attendanceClosesAt,
        status: 'rescheduled',
        rescheduledAt: nowIso,
        ...(reason ? { rescheduleReason: reason } : {}),
        updatedAt: nowIso,
      },
      { merge: true }
    );

    const auditRef = globalDb.collection('auditLogs').doc();
    const auditEntry: Record<string, unknown> = {
      id: auditRef.id,
      action: 'CLASS_RESCHEDULED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: (existing.title as string) || classId,
      newStatus: `${scheduledDate} ${startTime}-${endTime}`,
      ...(reason ? { reason } : {}),
      timestamp: nowIso,
    };
    await auditRef.set(auditEntry).catch(() => undefined);

    invalidateClassesCache(supporterRtdb);
    prependCachedAuditLog(auditRef.id, auditEntry);
    await invalidateCachedInstitutionReport(globalDb);
    const refreshedClasses = await getCachedClasses(globalDb, true, supporterRtdb);
    await Promise.all([
      rtdb.ref('liveState/classesUpdatedAt').set(nowMs).catch(() => undefined),
      syncLiveAttendanceRtdb(
        globalDb,
        rtdb,
        nowMs,
        refreshedClasses,
        true,
        supporterRtdb
      ),
    ]);

    let notificationsQueued = 0;
    if (notifyParticipants) {
      const notifRes = await deliverNotificationsToApprovedStudents({
        db: globalDb,
        identityDb: db,
        rtdb,
        messaging,
        trackIdFilter:
          typeof existing.trackId === 'string' && existing.trackId
            ? existing.trackId
            : undefined,
        title: `Class Rescheduled: ${existing.title || 'WEBDEV Session'}`,
        body: `New time: ${scheduledDate} · ${startTime} – ${endTime} WAT.${reason ? ` Note: ${reason}` : ''}`,
        category: 'class',
        eventType: 'class_rescheduled',
        actionRoute: '/student/classes',
        classId,
        dedupeKey: `class_rescheduled_${classId}_${nowIso}`,
        now: nowIso,
      });
      notificationsQueued = notifRes.notificationsCreated;
    }

    void processScheduledClassReminders(Date.now(), refreshedClasses).catch(
      () => undefined
    );

    return {
      classId,
      status: 'rescheduled',
      updatedAt: nowIso,
      notificationsQueued,
    };
  }

  if (action === 'EDIT') {
    if (!lifecycle.canEdit) {
      if (lifecycle.isFinished) {
        throw new HttpRouteError(
          409,
          'CLASS_FINISHED',
          'This class has already finished and cannot be edited. Only excusing absent students is allowed.'
        );
      }
      if (lifecycle.isCancelled) {
        throw new HttpRouteError(
          409,
          'CLASS_CANCELLED',
          'Cancelled classes cannot be edited.'
        );
      }
      throw new HttpRouteError(
        409,
        'CLASS_ALREADY_STARTED',
        'This class has already started and is now permanent. Editing is no longer allowed.'
      );
    }

    const title = sanitizeText(payload.title, 160);
    const subName = sanitizeText(payload.subName, 80);
    const description = sanitizeText(payload.description, 1200);
    const trackId = sanitizeText(payload.trackId, 64);
    const scheduledDate =
      sanitizeText(payload.scheduledDate, 16) ||
      (existing.scheduledDate as string) ||
      '';
    const startTime =
      sanitizeText(payload.startTime, 10) ||
      (existing.startTime as string) ||
      '';
    const endTime =
      sanitizeText(payload.endTime, 10) || (existing.endTime as string) || '';
    const attendanceOpensAt =
      sanitizeText(payload.attendanceOpensAt, 10) ||
      (existing.attendanceOpensAt as string) ||
      startTime;
    const attendanceClosesAt =
      sanitizeText(payload.attendanceClosesAt, 10) ||
      (existing.attendanceClosesAt as string) ||
      endTime;
    const isOnline = payload.attendanceType === 'online';

    if (!title) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Class title is required.'
      );
    }

    const scheduleChanged =
      scheduledDate !== (existing.scheduledDate as string) ||
      startTime !== (existing.startTime as string) ||
      endTime !== (existing.endTime as string);

    const scheduleErr = validateClassSchedule({
      scheduledDate,
      startTime,
      endTime,
      attendanceOpensAt,
      attendanceClosesAt,
      allowPastDate: !scheduleChanged,
      nowMs,
    });
    if (scheduleErr) {
      throw new HttpRouteError(400, 'VALIDATION_ERROR', scheduleErr);
    }

    const radius = normalizeRadius(payload.attendanceRadiusMeters);
    const location = sanitizeText(payload.location, 200);
    const locationAddress = sanitizeText(payload.locationAddress, 300);
    const meetingLink = sanitizeText(payload.meetingLink, 500);
    const whatsappInstructions = sanitizeText(
      payload.whatsappInstructions,
      800
    );

    if (isOnline && meetingLink && !isValidWhatsAppLink(meetingLink)) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Enter a valid WhatsApp group or call link.'
      );
    }

    const hasCoords =
      typeof payload.latitude === 'number' &&
      Number.isFinite(payload.latitude) &&
      typeof payload.longitude === 'number' &&
      Number.isFinite(payload.longitude);

    await classRef.set(
      {
        title,
        subName,
        description,
        trackId: trackId || '',
        scheduledDate,
        startTime,
        endTime,
        attendanceOpensAt,
        attendanceClosesAt,
        attendanceType: isOnline ? 'online' : 'physical',
        deliveryMode: isOnline ? 'virtual' : 'in_person',
        ...(isOnline
          ? {
              meetingPlatform: 'whatsapp',
              meetingLink,
              whatsappInstructions,
              locationOrLink: meetingLink,
            }
          : {
              attendanceRadiusMeters: radius,
              location,
              locationAddress,
              ...(hasCoords
                ? {
                    latitude: payload.latitude as number,
                    longitude: payload.longitude as number,
                    ...(typeof payload.locationAccuracyMeters === 'number'
                      ? {
                          locationAccuracyMeters:
                            payload.locationAccuracyMeters,
                        }
                      : {}),
                    locationConfirmedAt:
                      sanitizeText(payload.locationConfirmedAt, 40) || nowIso,
                  }
                : {}),
              locationOrLink: location,
            }),
        updatedAt: nowIso,
      },
      { merge: true }
    );

    const auditRef = globalDb.collection('auditLogs').doc();
    const auditEntry: Record<string, unknown> = {
      id: auditRef.id,
      action: 'CLASS_UPDATED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: title,
      timestamp: nowIso,
    };
    await auditRef.set(auditEntry).catch(() => undefined);

    invalidateClassesCache(supporterRtdb);
    prependCachedAuditLog(auditRef.id, auditEntry);
    await invalidateCachedInstitutionReport(globalDb);
    const refreshedClasses = await getCachedClasses(globalDb, true, supporterRtdb);
    await Promise.all([
      rtdb.ref('liveState/classesUpdatedAt').set(nowMs).catch(() => undefined),
      syncLiveAttendanceRtdb(
        globalDb,
        rtdb,
        nowMs,
        refreshedClasses,
        true,
        supporterRtdb
      ),
    ]);

    void processScheduledClassReminders(Date.now(), refreshedClasses).catch(
      () => undefined
    );

    return {
      classId,
      status: (existing.status as string) || 'scheduled',
      updatedAt: nowIso,
    };
  }

  throw new HttpRouteError(400, 'INVALID_ACTION', 'Unsupported class action.');
}

// =============================================================================
// 3. Teacher Attendance Correction (Excused Absence -> Present)
// =============================================================================
export async function handleCorrectAttendanceRecord(
  idToken: string,
  payload: { recordId?: unknown; reason?: unknown }
): Promise<{ recordId: string; status: 'present'; correctedAt: string }> {
  const teacher = await requireVerifiedTeacher(idToken);
  const { primary, globalDb } = requireGlobalServices();
  const { db, rtdb, messaging } = primary;

  const recordId = sanitizeText(payload.recordId, 160);
  const reason = sanitizeText(payload.reason, 400);

  if (!isValidDocId(recordId)) {
    throw new HttpRouteError(
      400,
      'VALIDATION_ERROR',
      'Invalid attendance record ID.'
    );
  }
  if (reason.length < 3) {
    throw new HttpRouteError(
      400,
      'REASON_REQUIRED',
      'Provide a clear reason for excusing this absence.'
    );
  }

  const recordRef = db.collection('attendance').doc(recordId);
  const snap = await recordRef.get();
  if (!snap.exists) {
    throw new HttpRouteError(
      404,
      'RECORD_NOT_FOUND',
      'Attendance record was not found.'
    );
  }

  const data = snap.data()!;
  if (typeof data.classId === 'string' && data.classId) {
    const classSnap = await globalDb.collection('classes').doc(data.classId).get();
    if (classSnap.exists && classSnap.data()?.status === 'cancelled') {
      throw new HttpRouteError(
        400,
        'CLASS_CANCELLED',
        'Attendance records for a cancelled class cannot be modified.'
      );
    }
  }

  const nowIso = new Date().toISOString();

  const attendancePatch: Record<string, unknown> = {
    status: 'present',
    originalStatus:
      typeof data.originalStatus === 'string'
        ? data.originalStatus
        : data.status || 'absent',
    excusedCorrection: true,
    correctionReason: reason,
    verificationMethod: 'teacher_excused',
    markedBy: 'teacher',
    teacherUid: teacher.uid,
    correctedByUid: teacher.uid,
    correctedByEmail: teacher.email,
    correctedAt: nowIso,
  };

  await recordRef.set(attendancePatch, { merge: true });

  upsertCachedAttendanceRecord(recordId, attendancePatch, true);
  await invalidateCachedInstitutionReport(globalDb);

  const auditRef = globalDb.collection('auditLogs').doc();
  const auditEntry: Record<string, unknown> = {
    id: auditRef.id,
    action: 'ATTENDANCE_EXCUSED_CORRECTION',
    actorUid: teacher.uid,
    actorEmail: teacher.email,
    targetStudentUid:
      typeof data.studentUid === 'string' ? data.studentUid : undefined,
    targetLabel:
      typeof data.classTitle === 'string'
        ? `${data.studentName || 'Student'} — ${data.classTitle}`
        : recordId,
    previousStatus: typeof data.status === 'string' ? data.status : 'absent',
    newStatus: 'present (excused)',
    reason,
    timestamp: nowIso,
  };
  await auditRef.set(auditEntry).catch(() => undefined);
  prependCachedAuditLog(auditRef.id, auditEntry);
  await rtdb.ref('liveState/attendanceUpdatedAt').set(Date.now()).catch(() => undefined);

  if (typeof data.studentUid === 'string' && data.studentUid) {
    await deliverNotificationsToUsers({
      db: globalDb,
      identityDb: db,
      rtdb,
      messaging,
      recipientUids: [data.studentUid],
      title: `Attendance Updated: ${data.classTitle || 'WEBDEV Session'}`,
      body: `An instructor updated your attendance to Present (Excused). Reason: ${reason}`,
      category: 'attendance',
      eventType: 'attendance_corrected',
      actionRoute: '/student/attendance',
      classId: typeof data.classId === 'string' ? data.classId : undefined,
      dedupeKey: `att_excused_${recordId}_${nowIso}`,
      now: nowIso,
    });
  }

  return {
    recordId,
    status: 'present',
    correctedAt: nowIso,
  };
}

// =============================================================================
// 4. Teacher Announcement Mutations
// =============================================================================
export interface TeacherAnnouncementPayload {
  action?: unknown;
  announcementId?: unknown;
  title?: unknown;
  body?: unknown;
  category?: unknown;
  audience?: unknown;
  trackId?: unknown;
  priority?: unknown;
  pinned?: unknown;
  publishNow?: unknown;
}

export async function handleTeacherAnnouncementMutation(
  idToken: string,
  payload: TeacherAnnouncementPayload
): Promise<{ announcementId: string; published: boolean; updatedAt: string }> {
  const teacher = await requireVerifiedTeacher(idToken);
  const { primary, globalDb, supporterRtdb } = requireGlobalServices();
  const { db, rtdb, messaging } = primary;

  const action = sanitizeText(payload.action, 24).toUpperCase();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const categoryRaw = sanitizeText(payload.category, 24);
  const category = ['general', 'schedule', 'attendance', 'programme'].includes(
    categoryRaw
  )
    ? (categoryRaw as 'general' | 'schedule' | 'attendance' | 'programme')
    : 'general';

  const audienceRaw = sanitizeText(payload.audience, 24);
  const audience =
    audienceRaw === 'approved_students' || audienceRaw === 'track'
      ? audienceRaw
      : 'all';
  const trackId = audience === 'track' ? sanitizeText(payload.trackId, 64) : '';
  const priority = payload.priority === 'important' ? 'important' : 'normal';
  const pinned = Boolean(payload.pinned);
  const publishNow = Boolean(payload.publishNow);

  const syncAnnouncementsLive = async () => {
    invalidateAnnouncementsCache(supporterRtdb);
    await getCachedAnnouncements(globalDb, true, supporterRtdb).catch(
      () => undefined
    );
    await rtdb
      .ref('liveState/announcementsUpdatedAt')
      .set(Date.now())
      .catch(() => undefined);
  };

  if (action === 'CREATE') {
    const title = sanitizeText(payload.title, 180);
    const body = sanitizeText(payload.body, 4000);
    if (!title || !body) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Announcement title and message body are required.'
      );
    }

    const ref = globalDb.collection('announcements').doc();
    await ref.set({
      id: ref.id,
      title,
      body,
      category,
      audience,
      ...(trackId ? { trackId } : {}),
      priority,
      pinned,
      ...(pinned ? { pinnedAt: nowIso, pinnedByUid: teacher.uid } : {}),
      authorUid: teacher.uid,
      authorName: teacher.displayName,
      published: publishNow,
      ...(publishNow ? { publishedAt: nowIso } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const auditRef = globalDb.collection('auditLogs').doc();
    const auditEntry: Record<string, unknown> = {
      id: auditRef.id,
      action: publishNow ? 'ANNOUNCEMENT_PUBLISHED' : 'ANNOUNCEMENT_DRAFTED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: title,
      timestamp: nowIso,
    };
    await auditRef.set(auditEntry).catch(() => undefined);
    prependCachedAuditLog(auditRef.id, auditEntry);
    await syncAnnouncementsLive();

    if (publishNow) {
      await deliverNotificationsToApprovedStudents({
        db: globalDb,
        identityDb: db,
        rtdb,
        messaging,
        trackIdFilter: trackId || undefined,
        title:
          priority === 'important' ? `Important: ${title}` : title,
        body: body.slice(0, 180),
        category: 'announcement',
        eventType: 'announcement_published',
        actionRoute: '/student/announcements',
        announcementId: ref.id,
        dedupeKey: `announcement_${ref.id}_pub`,
        now: nowIso,
      });
    }

    return {
      announcementId: ref.id,
      published: publishNow,
      updatedAt: nowIso,
    };
  }

  const announcementId = sanitizeText(payload.announcementId, 128);
  if (!isValidDocId(announcementId)) {
    throw new HttpRouteError(
      400,
      'VALIDATION_ERROR',
      'Invalid announcement ID.'
    );
  }

  const ref = globalDb.collection('announcements').doc(announcementId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new HttpRouteError(
      404,
      'ANNOUNCEMENT_NOT_FOUND',
      'Announcement was not found.'
    );
  }
  const existing = snap.data()!;

  if (action === 'DELETE') {
    await ref.delete();
    const auditRef = globalDb.collection('auditLogs').doc();
    const auditEntry: Record<string, unknown> = {
      id: auditRef.id,
      action: 'ANNOUNCEMENT_DELETED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: (existing.title as string) || announcementId,
      timestamp: nowIso,
    };
    await auditRef.set(auditEntry).catch(() => undefined);
    prependCachedAuditLog(auditRef.id, auditEntry);
    await syncAnnouncementsLive();
    return {
      announcementId,
      published: false,
      updatedAt: nowIso,
    };
  }

  if (action === 'PIN' || action === 'UNPIN') {
    const nextPinned = action === 'PIN';
    await ref.set(
      {
        pinned: nextPinned,
        ...(nextPinned ? { pinnedAt: nowIso, pinnedByUid: teacher.uid } : {}),
        updatedAt: nowIso,
      },
      { merge: true }
    );
    await syncAnnouncementsLive();
    return {
      announcementId,
      published: Boolean(existing.published),
      updatedAt: nowIso,
    };
  }

  if (action === 'PUBLISH' || action === 'UNPUBLISH') {
    const nextPublished = action === 'PUBLISH';
    await ref.set(
      {
        published: nextPublished,
        ...(nextPublished ? { publishedAt: nowIso } : {}),
        updatedAt: nowIso,
      },
      { merge: true }
    );
    await syncAnnouncementsLive();

    if (nextPublished && existing.published !== true) {
      await deliverNotificationsToApprovedStudents({
        db: globalDb,
        identityDb: db,
        rtdb,
        messaging,
        trackIdFilter:
          typeof existing.trackId === 'string' && existing.trackId
            ? existing.trackId
            : undefined,
        title:
          existing.priority === 'important'
            ? `Important: ${existing.title || 'Announcement'}`
            : (existing.title as string) || 'New Announcement',
        body:
          typeof existing.body === 'string' ? existing.body.slice(0, 180) : '',
        category: 'announcement',
        eventType: 'announcement_published',
        actionRoute: '/student/announcements',
        announcementId,
        dedupeKey: `announcement_${announcementId}_pub_${nowIso}`,
        now: nowIso,
      });
    }

    return {
      announcementId,
      published: nextPublished,
      updatedAt: nowIso,
    };
  }

  if (action === 'UPDATE') {
    const title = sanitizeText(payload.title, 180);
    const body = sanitizeText(payload.body, 4000);
    if (!title || !body) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Announcement title and message body are required.'
      );
    }

    await ref.set(
      {
        title,
        body,
        category,
        audience,
        trackId,
        priority,
        pinned,
        ...(pinned ? { pinnedAt: nowIso, pinnedByUid: teacher.uid } : {}),
        published: publishNow,
        ...(publishNow && !existing.publishedAt ? { publishedAt: nowIso } : {}),
        updatedAt: nowIso,
      },
      { merge: true }
    );
    await syncAnnouncementsLive();

    return {
      announcementId,
      published: publishNow,
      updatedAt: nowIso,
    };
  }

  throw new HttpRouteError(
    400,
    'INVALID_ACTION',
    'Unsupported announcement action.'
  );
}

// =============================================================================
// 5. Programme Preferences Update
// =============================================================================
export interface ProgrammePreferencesPayload {
  defaultAttendanceType?: unknown;
  physicalLocationName?: unknown;
  physicalLocationAddress?: unknown;
  physicalLatitude?: unknown;
  physicalLongitude?: unknown;
  physicalLocationAccuracyMeters?: unknown;
  physicalLocationConfirmedAt?: unknown;
  defaultAttendanceRadiusMeters?: unknown;
  defaultAttendanceWindowMinutes?: unknown;
  supportContactEmail?: unknown;
}

export async function handleUpdateProgrammePreferences(
  idToken: string,
  payload: ProgrammePreferencesPayload
): Promise<{
  defaultAttendanceType: 'physical' | 'online';
  physicalLocationName: string;
  physicalLocationAddress: string;
  physicalLatitude?: number;
  physicalLongitude?: number;
  physicalLocationAccuracyMeters?: number;
  physicalLocationConfirmedAt?: string;
  defaultAttendanceRadiusMeters: number;
  defaultAttendanceWindowMinutes: number;
  supportContactEmail: string;
  updatedAt: string;
}> {
  const teacher = await requireVerifiedTeacher(idToken);
  const { primary, globalDb } = requireGlobalServices();
  const { db } = primary;

  const defaultAttendanceType =
    payload.defaultAttendanceType === 'online' ? 'online' : 'physical';
  const physicalLocationName = sanitizeText(payload.physicalLocationName, 200);
  const physicalLocationAddress = sanitizeText(
    payload.physicalLocationAddress,
    300
  );
  const defaultAttendanceRadiusMeters = normalizeRadius(
    payload.defaultAttendanceRadiusMeters
  );
  const rawWindow = Number(payload.defaultAttendanceWindowMinutes);
  const defaultAttendanceWindowMinutes =
    Number.isFinite(rawWindow) && rawWindow >= 5 && rawWindow <= 240
      ? Math.round(rawWindow)
      : 30;
  const supportContactEmail = sanitizeText(
    payload.supportContactEmail,
    180
  ).toLowerCase();

  const hasCoords =
    typeof payload.physicalLatitude === 'number' &&
    Number.isFinite(payload.physicalLatitude) &&
    typeof payload.physicalLongitude === 'number' &&
    Number.isFinite(payload.physicalLongitude);

  const nowIso = new Date().toISOString();
  const physicalLocationConfirmedAt =
    sanitizeText(payload.physicalLocationConfirmedAt, 40) || nowIso;

  const settingsPatch: Record<string, unknown> = {
    id: 'programme',
    programmeName: 'WEBDEV — Web Development Skill Acquisition Programme',
    defaultAttendanceType,
    physicalLocationName,
    physicalLocationAddress,
    defaultAttendanceRadiusMeters,
    defaultAttendanceWindowMinutes,
    supportContactEmail,
    ...(hasCoords
      ? {
          physicalLatitude: payload.physicalLatitude as number,
          physicalLongitude: payload.physicalLongitude as number,
          ...(typeof payload.physicalLocationAccuracyMeters === 'number'
            ? {
                physicalLocationAccuracyMeters:
                  payload.physicalLocationAccuracyMeters,
              }
            : {}),
          physicalLocationConfirmedAt,
          physicalLocationConfirmedByUid: teacher.uid,
        }
      : {}),
    updatedAt: nowIso,
    updatedByUid: teacher.uid,
  };

  await db
    .collection('applicationSettings')
    .doc('programme')
    .set(settingsPatch, { merge: true });

  upsertCachedProgrammeSettings(settingsPatch, true);
  signalLiveDashboardField(primary.rtdb, { settingsUpdatedAt: Date.now() });

  const auditRef = globalDb.collection('auditLogs').doc();
  const auditEntry: Record<string, unknown> = {
    id: auditRef.id,
    action: 'PROGRAMME_PREFERENCES_UPDATED',
    actorUid: teacher.uid,
    actorEmail: teacher.email,
    targetLabel: defaultAttendanceType,
    timestamp: nowIso,
  };
  await auditRef.set(auditEntry).catch(() => undefined);
  prependCachedAuditLog(auditRef.id, auditEntry);

  return {
    defaultAttendanceType,
    physicalLocationName,
    physicalLocationAddress,
    ...(hasCoords
      ? {
          physicalLatitude: payload.physicalLatitude as number,
          physicalLongitude: payload.physicalLongitude as number,
          ...(typeof payload.physicalLocationAccuracyMeters === 'number'
            ? {
                physicalLocationAccuracyMeters:
                  payload.physicalLocationAccuracyMeters,
              }
            : {}),
          physicalLocationConfirmedAt,
        }
      : {}),
    defaultAttendanceRadiusMeters,
    defaultAttendanceWindowMinutes,
    supportContactEmail,
    updatedAt: nowIso,
  };
}
