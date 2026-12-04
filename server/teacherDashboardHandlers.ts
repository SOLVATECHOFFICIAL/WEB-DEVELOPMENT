import {
  ALLOWED_ATTENDANCE_RADII,
  DEFAULT_ATTENDANCE_RADIUS_METERS,
  PROGRAMME_TIMEZONE,
  sanitizeSafeHttpUrl,
  suggestAttendanceWindow,
  validateClassSchedule,
} from '../shared/classSchedule.js';
import type { Database } from 'firebase-admin/database';
import type { Firestore } from 'firebase-admin/firestore';
import type { Messaging } from 'firebase-admin/messaging';
import { getAdminServices } from './firebaseAdmin.js';
import {
  deliverNotificationsToApprovedStudents,
  deliverNotificationsToUsers,
} from './notificationService.js';
import { HttpRouteError } from './registrationHandlers.js';
import { verifyTeacherFromIdToken } from './teacherAuth.js';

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
// 2. Class Management (Scheduling, Physical Location, Online Setup & Notifications)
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

function parseOptionalCoordinate(
  value: unknown,
  min: number,
  max: number
): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw new HttpRouteError(
      400,
      'VALIDATION_ERROR',
      'Classroom GPS coordinates are invalid.'
    );
  }
  return Number(num.toFixed(6));
}

function normalizeRadiusMeters(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_ATTENDANCE_RADIUS_METERS;
  const rounded = Math.round(num);
  if (
    (ALLOWED_ATTENDANCE_RADII as readonly number[]).includes(rounded) ||
    (rounded >= 10 && rounded <= 500)
  ) {
    return rounded;
  }
  throw new HttpRouteError(
    400,
    'VALIDATION_ERROR',
    'Select a valid attendance radius between 10 and 500 metres.'
  );
}

async function queueClassNotificationsForApprovedStudents(params: {
  db: Firestore;
  rtdb: Database;
  messaging: Messaging;
  classId: string;
  eventType:
    | 'class_scheduled'
    | 'class_rescheduled'
    | 'class_cancelled'
    | 'class_updated';
  title: string;
  body: string;
  now: string;
  dedupeVersion: string;
}): Promise<number> {
  const res = await deliverNotificationsToApprovedStudents({
    db: params.db,
    rtdb: params.rtdb,
    messaging: params.messaging,
    title: params.title,
    body: params.body,
    category: 'class',
    eventType: params.eventType,
    actionRoute: `/student/classes?classId=${encodeURIComponent(params.classId)}`,
    classId: params.classId,
    dedupeKey: `cls_${params.eventType}_${params.classId}_${params.dedupeVersion}`,
    now: params.now,
  });
  return res.notificationsCreated;
}

async function pulseRealtimeScheduleState(
  rtdb: import('firebase-admin/database').Database,
  nowMs: number
) {
  try {
    await rtdb.ref('liveState/classesUpdatedAt').set(nowMs);
  } catch {
    // Non-fatal if RTDB is temporarily unreachable
  }
}

export async function handleTeacherClassMutation(
  idToken: string,
  payload: TeacherClassPayload
): Promise<{
  classId: string;
  status: string;
  updatedAt: string;
  notificationsQueued: number;
}> {
  const teacher = await requireVerifiedTeacher(idToken);
  const { db, rtdb, messaging } = requireAdmin();

  const action = payload.action;
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();

  if (action === 'CREATE') {
    const title = sanitizeText(payload.title, 160);
    const description = sanitizeText(payload.description, 1200);
    const trackId = sanitizeText(payload.trackId, 60);
    const scheduledDate = sanitizeText(payload.scheduledDate, 20);
    const startTime = sanitizeText(payload.startTime, 12);
    const endTime = sanitizeText(payload.endTime, 12);
    const suggested = suggestAttendanceWindow(startTime, endTime);
    const attendanceOpensAt =
      sanitizeText(payload.attendanceOpensAt, 12) || suggested.attendanceOpensAt;
    const attendanceClosesAt =
      sanitizeText(payload.attendanceClosesAt, 12) || suggested.attendanceClosesAt;
    const attendanceType =
      payload.attendanceType === 'online' ? 'online' : 'physical';

    if (!title) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Class title is required.'
      );
    }

    const scheduleError = validateClassSchedule({
      scheduledDate,
      startTime,
      endTime,
      attendanceOpensAt,
      attendanceClosesAt,
      allowPastDate: false,
      nowMs,
    });
    if (scheduleError) {
      throw new HttpRouteError(400, 'VALIDATION_ERROR', scheduleError);
    }

    const location = sanitizeText(payload.location, 240);
    const locationAddress = sanitizeText(payload.locationAddress, 300);
    const latitude = parseOptionalCoordinate(payload.latitude, -90, 90);
    const longitude = parseOptionalCoordinate(payload.longitude, -180, 180);
    const locationAccuracyMeters =
      typeof payload.locationAccuracyMeters === 'number' &&
      Number.isFinite(payload.locationAccuracyMeters)
        ? Math.max(0, Math.round(payload.locationAccuracyMeters))
        : undefined;
    const locationConfirmedAt = sanitizeText(payload.locationConfirmedAt, 40);
    const attendanceRadiusMeters = normalizeRadiusMeters(
      payload.attendanceRadiusMeters
    );

    const rawMeetingLink = sanitizeText(payload.meetingLink, 400);
    const meetingLink = rawMeetingLink ? sanitizeSafeHttpUrl(rawMeetingLink) : null;
    if (rawMeetingLink && !meetingLink) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Enter a valid http:// or https:// WhatsApp joining link.'
      );
    }
    const whatsappInstructions = sanitizeText(payload.whatsappInstructions, 600);

    if (attendanceType === 'physical' && !location) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Enter the physical classroom location name.'
      );
    }

    if (attendanceType === 'online' && !meetingLink) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Provide a valid WhatsApp meeting or joining link for online classes.'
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
      timezone: PROGRAMME_TIMEZONE,
      scheduledDate,
      startTime,
      endTime,
      attendanceOpensAt,
      attendanceClosesAt,
      attendanceType,
      deliveryMode: attendanceType === 'online' ? 'virtual' : 'in_person',
      ...(attendanceType === 'physical'
        ? {
            attendanceRadiusMeters,
            location,
            locationAddress,
            ...(typeof latitude === 'number' && typeof longitude === 'number'
              ? {
                  latitude,
                  longitude,
                  ...(typeof locationAccuracyMeters === 'number'
                    ? { locationAccuracyMeters }
                    : {}),
                  locationConfirmedAt: locationConfirmedAt || now,
                }
              : {}),
            locationOrLink: locationAddress
              ? `${location} — ${locationAddress}`
              : location,
          }
        : {
            meetingPlatform: 'whatsapp' as const,
            meetingLink: meetingLink ?? '',
            whatsappInstructions,
            locationOrLink: meetingLink ?? '',
          }),
      status: 'scheduled',
      held: false,
      createdAt: now,
      updatedAt: now,
    };

    const batch = db.batch();
    batch.set(classRef, record);

    if (
      attendanceType === 'physical' &&
      payload.saveAsDefaultLocation !== false &&
      location
    ) {
      const settingsRef = db.collection('applicationSettings').doc('programme');
      batch.set(
        settingsRef,
        {
          id: 'programme',
          programmeName: 'WEBDEV — Web Development Skill Acquisition Programme',
          physicalLocationName: location,
          ...(locationAddress ? { physicalLocationAddress: locationAddress } : {}),
          defaultAttendanceRadiusMeters: attendanceRadiusMeters,
          ...(typeof latitude === 'number' && typeof longitude === 'number'
            ? {
                physicalLatitude: latitude,
                physicalLongitude: longitude,
                ...(typeof locationAccuracyMeters === 'number'
                  ? { physicalLocationAccuracyMeters: locationAccuracyMeters }
                  : {}),
                physicalLocationConfirmedAt: locationConfirmedAt || now,
                physicalLocationConfirmedByUid: teacher.uid,
              }
            : {}),
          updatedAt: now,
          updatedByUid: teacher.uid,
        },
        { merge: true }
      );
    }

    const auditRef = db.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      action: 'CLASS_CREATED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: title,
      newStatus: 'scheduled',
      reason: `${scheduledDate} · ${startTime}–${endTime} (${attendanceType})`,
      timestamp: now,
    });
    await batch.commit();

    const shouldNotify = payload.notifyParticipants !== false;
    const notificationsQueued = shouldNotify
      ? await queueClassNotificationsForApprovedStudents({
          db,
          rtdb,
          messaging,
          classId: classRef.id,
          eventType: 'class_scheduled',
          title: `New Class Scheduled: ${title}`,
          body: `${scheduledDate} · ${startTime}–${endTime} WAT (${
            attendanceType === 'online' ? 'Online via WhatsApp' : location
          }).`,
          now,
          dedupeVersion: String(nowMs),
        })
      : 0;

    await pulseRealtimeScheduleState(rtdb, nowMs);

    return {
      classId: classRef.id,
      status: 'scheduled',
      updatedAt: now,
      notificationsQueued,
    };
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
    if (existing.status === 'cancelled') {
      throw new HttpRouteError(
        409,
        'ALREADY_CANCELLED',
        'This class is already marked as cancelled.'
      );
    }

    const reason = sanitizeText(payload.reason, 400);
    const batch = db.batch();
    batch.set(
      classRef,
      {
        status: 'cancelled',
        held: false,
        cancelledAt: now,
        cancelledByUid: teacher.uid,
        ...(reason ? { cancelledReason: reason } : {}),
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

    const notificationsQueued = await queueClassNotificationsForApprovedStudents({
      db,
      rtdb,
      messaging,
      classId,
      eventType: 'class_cancelled',
      title: `Class Cancelled: ${existing.title || 'WEBDEV Session'}`,
      body: reason
        ? `Scheduled for ${existing.scheduledDate} · ${existing.startTime}–${existing.endTime} WAT. Reason: ${reason}`
        : `The class scheduled for ${existing.scheduledDate} · ${existing.startTime}–${existing.endTime} WAT has been cancelled.`,
      now,
      dedupeVersion: String(nowMs),
    });

    await pulseRealtimeScheduleState(rtdb, nowMs);

    return {
      classId,
      status: 'cancelled',
      updatedAt: now,
      notificationsQueued,
    };
  }

  if (action === 'RESCHEDULE') {
    if (existing.status === 'cancelled') {
      throw new HttpRouteError(
        409,
        'CLASS_CANCELLED',
        'Cancelled classes cannot be rescheduled. Create a new class instead.'
      );
    }

    const scheduledDate = sanitizeText(payload.scheduledDate, 20);
    const startTime = sanitizeText(payload.startTime, 12);
    const endTime = sanitizeText(payload.endTime, 12);
    const suggested = suggestAttendanceWindow(startTime, endTime);
    const attendanceOpensAt =
      sanitizeText(payload.attendanceOpensAt, 12) ||
      (existing.attendanceOpensAt as string) ||
      suggested.attendanceOpensAt;
    const attendanceClosesAt =
      sanitizeText(payload.attendanceClosesAt, 12) ||
      (existing.attendanceClosesAt as string) ||
      suggested.attendanceClosesAt;
    const reason = sanitizeText(payload.reason, 400);

    const scheduleError = validateClassSchedule({
      scheduledDate,
      startTime,
      endTime,
      attendanceOpensAt,
      attendanceClosesAt,
      allowPastDate: false,
      nowMs,
    });
    if (scheduleError) {
      throw new HttpRouteError(400, 'VALIDATION_ERROR', scheduleError);
    }

    const batch = db.batch();
    batch.set(
      classRef,
      {
        scheduledDate,
        startTime,
        endTime,
        attendanceOpensAt,
        attendanceClosesAt,
        status: 'rescheduled',
        rescheduledAt: now,
        ...(reason ? { rescheduleReason: reason } : {}),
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

    const notificationsQueued = await queueClassNotificationsForApprovedStudents({
      db,
      rtdb,
      messaging,
      classId,
      eventType: 'class_rescheduled',
      title: `Class Rescheduled: ${existing.title || 'WEBDEV Session'}`,
      body: reason
        ? `New schedule: ${scheduledDate} · ${startTime}–${endTime} WAT. Note: ${reason}`
        : `New schedule: ${scheduledDate} · ${startTime}–${endTime} WAT.`,
      now,
      dedupeVersion: String(nowMs),
    });

    await pulseRealtimeScheduleState(rtdb, nowMs);

    return {
      classId,
      status: 'rescheduled',
      updatedAt: now,
      notificationsQueued,
    };
  }

  if (action === 'EDIT') {
    const title = sanitizeText(payload.title, 160) || (existing.title as string);
    const description =
      typeof payload.description === 'string'
        ? sanitizeText(payload.description, 1200)
        : (existing.description as string) || '';
    const trackId =
      typeof payload.trackId === 'string'
        ? sanitizeText(payload.trackId, 60)
        : (existing.trackId as string) || '';

    const scheduledDate =
      sanitizeText(payload.scheduledDate, 20) || (existing.scheduledDate as string);
    const startTime =
      sanitizeText(payload.startTime, 12) || (existing.startTime as string);
    const endTime =
      sanitizeText(payload.endTime, 12) || (existing.endTime as string);
    const suggested = suggestAttendanceWindow(startTime, endTime);
    const attendanceOpensAt =
      sanitizeText(payload.attendanceOpensAt, 12) ||
      (existing.attendanceOpensAt as string) ||
      suggested.attendanceOpensAt;
    const attendanceClosesAt =
      sanitizeText(payload.attendanceClosesAt, 12) ||
      (existing.attendanceClosesAt as string) ||
      suggested.attendanceClosesAt;

    const scheduleChanged =
      scheduledDate !== existing.scheduledDate ||
      startTime !== existing.startTime ||
      endTime !== existing.endTime;

    const scheduleError = validateClassSchedule({
      scheduledDate,
      startTime,
      endTime,
      attendanceOpensAt,
      attendanceClosesAt,
      allowPastDate: !scheduleChanged,
      nowMs,
    });
    if (scheduleError) {
      throw new HttpRouteError(400, 'VALIDATION_ERROR', scheduleError);
    }

    const attendanceType =
      payload.attendanceType === 'online'
        ? 'online'
        : payload.attendanceType === 'physical'
          ? 'physical'
          : existing.attendanceType === 'online'
            ? 'online'
            : 'physical';

    const location =
      typeof payload.location === 'string'
        ? sanitizeText(payload.location, 240)
        : (existing.location as string) || '';
    const locationAddress =
      typeof payload.locationAddress === 'string'
        ? sanitizeText(payload.locationAddress, 300)
        : (existing.locationAddress as string) || '';
    const latitude =
      payload.latitude !== undefined
        ? parseOptionalCoordinate(payload.latitude, -90, 90)
        : (existing.latitude as number | undefined);
    const longitude =
      payload.longitude !== undefined
        ? parseOptionalCoordinate(payload.longitude, -180, 180)
        : (existing.longitude as number | undefined);
    const locationAccuracyMeters =
      typeof payload.locationAccuracyMeters === 'number' &&
      Number.isFinite(payload.locationAccuracyMeters)
        ? Math.max(0, Math.round(payload.locationAccuracyMeters))
        : (existing.locationAccuracyMeters as number | undefined);
    const locationConfirmedAt =
      sanitizeText(payload.locationConfirmedAt, 40) ||
      (existing.locationConfirmedAt as string | undefined);
    const attendanceRadiusMeters =
      payload.attendanceRadiusMeters !== undefined
        ? normalizeRadiusMeters(payload.attendanceRadiusMeters)
        : typeof existing.attendanceRadiusMeters === 'number'
          ? existing.attendanceRadiusMeters
          : DEFAULT_ATTENDANCE_RADIUS_METERS;

    const rawMeetingLink =
      typeof payload.meetingLink === 'string'
        ? sanitizeText(payload.meetingLink, 400)
        : (existing.meetingLink as string) || '';
    const meetingLink = rawMeetingLink ? sanitizeSafeHttpUrl(rawMeetingLink) : null;
    if (rawMeetingLink && !meetingLink) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Enter a valid http:// or https:// WhatsApp joining link.'
      );
    }
    const whatsappInstructions =
      typeof payload.whatsappInstructions === 'string'
        ? sanitizeText(payload.whatsappInstructions, 600)
        : (existing.whatsappInstructions as string) || '';

    if (attendanceType === 'physical' && !location) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Enter the physical classroom location name.'
      );
    }

    if (attendanceType === 'online' && !meetingLink) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Provide a valid WhatsApp meeting or joining link for online classes.'
      );
    }

    const batch = db.batch();
    batch.set(
      classRef,
      {
        title,
        description,
        trackId,
        timezone: PROGRAMME_TIMEZONE,
        scheduledDate,
        startTime,
        endTime,
        attendanceOpensAt,
        attendanceClosesAt,
        attendanceType,
        deliveryMode: attendanceType === 'online' ? 'virtual' : 'in_person',
        ...(attendanceType === 'physical'
          ? {
              attendanceRadiusMeters,
              location,
              locationAddress,
              ...(typeof latitude === 'number' && typeof longitude === 'number'
                ? {
                    latitude,
                    longitude,
                    ...(typeof locationAccuracyMeters === 'number'
                      ? { locationAccuracyMeters }
                      : {}),
                    locationConfirmedAt: locationConfirmedAt || now,
                  }
                : {}),
              locationOrLink: locationAddress
                ? `${location} — ${locationAddress}`
                : location,
            }
          : {
              meetingPlatform: 'whatsapp' as const,
              meetingLink: meetingLink ?? '',
              whatsappInstructions,
              locationOrLink: meetingLink ?? '',
            }),
        updatedAt: now,
      },
      { merge: true }
    );

    if (
      attendanceType === 'physical' &&
      payload.saveAsDefaultLocation === true &&
      location
    ) {
      const settingsRef = db.collection('applicationSettings').doc('programme');
      batch.set(
        settingsRef,
        {
          id: 'programme',
          programmeName: 'WEBDEV — Web Development Skill Acquisition Programme',
          physicalLocationName: location,
          ...(locationAddress ? { physicalLocationAddress: locationAddress } : {}),
          defaultAttendanceRadiusMeters: attendanceRadiusMeters,
          ...(typeof latitude === 'number' && typeof longitude === 'number'
            ? {
                physicalLatitude: latitude,
                physicalLongitude: longitude,
                ...(typeof locationAccuracyMeters === 'number'
                  ? { physicalLocationAccuracyMeters: locationAccuracyMeters }
                  : {}),
                physicalLocationConfirmedAt: locationConfirmedAt || now,
                physicalLocationConfirmedByUid: teacher.uid,
              }
            : {}),
          updatedAt: now,
          updatedByUid: teacher.uid,
        },
        { merge: true }
      );
    }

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

    const importantDetailsChanged =
      scheduleChanged ||
      attendanceOpensAt !== existing.attendanceOpensAt ||
      attendanceClosesAt !== existing.attendanceClosesAt ||
      attendanceType !== existing.attendanceType ||
      location !== (existing.location || '') ||
      (meetingLink ?? '') !== (existing.meetingLink || '');

    const notificationsQueued =
      importantDetailsChanged && existing.status !== 'cancelled'
        ? await queueClassNotificationsForApprovedStudents({
            db,
            rtdb,
            messaging,
            classId,
            eventType: 'class_updated',
            title: `Class Details Updated: ${title}`,
            body: `${scheduledDate} · ${startTime}–${endTime} WAT (${
              attendanceType === 'online' ? 'Online via WhatsApp' : location
            }).`,
            now,
            dedupeVersion: String(nowMs),
          })
        : 0;

    await pulseRealtimeScheduleState(rtdb, nowMs);

    return {
      classId,
      status: (existing.status as string) || 'scheduled',
      updatedAt: now,
      notificationsQueued,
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
  const { db, rtdb, messaging } = requireAdmin();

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

  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();

  const correctedMeta = await db.runTransaction(async (tx) => {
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
        'This attendance record is already marked Present with an Excused tag.'
      );
    }
    if (recordData.status !== 'absent') {
      throw new HttpRouteError(
        409,
        'ALREADY_PRESENT',
        'Only Absent attendance records can be corrected to Present (Excused).'
      );
    }

    tx.set(
      recordRef,
      {
        status: 'present',
        excusedCorrection: true,
        correctionReason: reason,
        originalStatus: recordData.originalStatus || recordData.status || 'absent',
        verificationMethod: 'teacher_excused',
        markedBy: 'teacher',
        teacherUid: teacher.uid,
        correctedByUid: teacher.uid,
        correctedByEmail: teacher.email,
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

    return {
      studentUid: recordData.studentUid as string,
      classId: recordData.classId as string | undefined,
      classTitle: (recordData.classTitle as string) || 'WEBDEV Class',
    };
  });

  if (correctedMeta.studentUid) {
    await deliverNotificationsToUsers({
      db,
      rtdb,
      messaging,
      recipientUids: [correctedMeta.studentUid],
      title: `Attendance Updated: ${correctedMeta.classTitle}`,
      body: `An instructor updated your record to Present (Excused). Note: ${reason}`,
      category: 'attendance',
      eventType: 'attendance_excused',
      actionRoute: '/student/attendance',
      ...(correctedMeta.classId ? { classId: correctedMeta.classId } : {}),
      dedupeKey: `att_excused_${recordId}`,
      now,
    });
  }

  try {
    await rtdb.ref('liveState/attendanceUpdatedAt').set(nowMs);
  } catch {
    // Non-fatal RTDB update
  }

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
  | 'PIN'
  | 'UNPIN'
  | 'DELETE';

export type AnnouncementCategory =
  | 'general'
  | 'schedule'
  | 'attendance'
  | 'programme';

export interface TeacherAnnouncementPayload {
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

function normalizeAnnouncementCategory(value: unknown): AnnouncementCategory {
  if (value === 'schedule' || value === 'attendance' || value === 'programme') {
    return value;
  }
  return 'general';
}

async function notifyApprovedStudentsForPublishedAnnouncement(params: {
  db: Firestore;
  rtdb: Database;
  messaging: Messaging;
  announcementId: string;
  title: string;
  body: string;
  audience: 'all' | 'approved_students' | 'track';
  trackId?: string;
  now: string;
}): Promise<number> {
  const preview =
    params.body.length > 140
      ? `${params.body.slice(0, 137).trim()}...`
      : params.body;
  const res = await deliverNotificationsToApprovedStudents({
    db: params.db,
    rtdb: params.rtdb,
    messaging: params.messaging,
    title: `New Announcement: ${params.title}`,
    body: preview,
    category: 'announcement',
    eventType: 'announcement_published',
    actionRoute: `/student/announcements?announcementId=${encodeURIComponent(
      params.announcementId
    )}`,
    announcementId: params.announcementId,
    dedupeKey: `ann_pub_${params.announcementId}`,
    trackIdFilter: params.audience === 'track' ? params.trackId : undefined,
    now: params.now,
  });
  return res.notificationsCreated;
}

async function pulseAnnouncementsRtdb(rtdb: Database, nowMs: number) {
  try {
    await rtdb.ref('liveState/announcementsUpdatedAt').set(nowMs);
  } catch {
    // Non-fatal RTDB update
  }
}

export async function handleTeacherAnnouncementMutation(
  idToken: string,
  payload: TeacherAnnouncementPayload
): Promise<{
  announcementId: string;
  published: boolean;
  pinned?: boolean;
  notificationsQueued?: number;
  updatedAt: string;
}> {
  const teacher = await requireVerifiedTeacher(idToken);
  const { db, rtdb, messaging } = requireAdmin();

  const action = payload.action;
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();

  if (action === 'CREATE') {
    const title = sanitizeText(payload.title, 200);
    const body = sanitizeText(payload.body, 8000);
    const category = normalizeAnnouncementCategory(payload.category);
    const audience =
      payload.audience === 'approved_students' || payload.audience === 'track'
        ? payload.audience
        : 'all';
    const trackId = audience === 'track' ? sanitizeText(payload.trackId, 60) : '';
    const priority = payload.priority === 'important' ? 'important' : 'normal';
    const pinned = Boolean(payload.pinned);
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
      category,
      audience,
      ...(trackId ? { trackId } : {}),
      priority,
      pinned,
      ...(pinned ? { pinnedAt: now, pinnedByUid: teacher.uid } : {}),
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

    let notificationsQueued = 0;
    if (published) {
      notificationsQueued = await notifyApprovedStudentsForPublishedAnnouncement({
        db,
        rtdb,
        messaging,
        announcementId: docRef.id,
        title,
        body,
        audience,
        trackId,
        now,
      });
    }
    await pulseAnnouncementsRtdb(rtdb, nowMs);

    return {
      announcementId: docRef.id,
      published,
      pinned,
      notificationsQueued,
      updatedAt: now,
    };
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
    await pulseAnnouncementsRtdb(rtdb, nowMs);
    return { announcementId, published: false, updatedAt: now };
  }

  if (action === 'PIN' || action === 'UNPIN') {
    const nextPinned = action === 'PIN';
    const batch = db.batch();
    batch.set(
      docRef,
      {
        pinned: nextPinned,
        ...(nextPinned ? { pinnedAt: now, pinnedByUid: teacher.uid } : {}),
        updatedAt: now,
      },
      { merge: true }
    );
    const auditRef = db.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      action: nextPinned ? 'ANNOUNCEMENT_PINNED' : 'ANNOUNCEMENT_UNPINNED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: existing.title || announcementId,
      newStatus: nextPinned ? 'pinned' : 'unpinned',
      timestamp: now,
    });
    await batch.commit();
    await pulseAnnouncementsRtdb(rtdb, nowMs);
    return {
      announcementId,
      published: Boolean(existing.published),
      pinned: nextPinned,
      updatedAt: now,
    };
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

    let notificationsQueued = 0;
    if (nextPublished && !existing.published) {
      notificationsQueued = await notifyApprovedStudentsForPublishedAnnouncement({
        db,
        rtdb,
        messaging,
        announcementId,
        title: (existing.title as string) || 'Programme Announcement',
        body: (existing.body as string) || '',
        audience:
          existing.audience === 'approved_students' || existing.audience === 'track'
            ? existing.audience
            : 'all',
        trackId: (existing.trackId as string) || undefined,
        now,
      });
    }
    await pulseAnnouncementsRtdb(rtdb, nowMs);

    return {
      announcementId,
      published: nextPublished,
      pinned: Boolean(existing.pinned),
      notificationsQueued,
      updatedAt: now,
    };
  }

  if (action === 'UPDATE') {
    const title = sanitizeText(payload.title, 200);
    const body = sanitizeText(payload.body, 8000);
    const category = normalizeAnnouncementCategory(
      payload.category ?? existing.category
    );
    const audience =
      payload.audience === 'approved_students' || payload.audience === 'track'
        ? payload.audience
        : 'all';
    const trackId = audience === 'track' ? sanitizeText(payload.trackId, 60) : '';
    const priority = payload.priority === 'important' ? 'important' : 'normal';
    const nextPinned =
      typeof payload.pinned === 'boolean'
        ? payload.pinned
        : Boolean(existing.pinned);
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
        category,
        audience,
        trackId,
        priority,
        pinned: nextPinned,
        ...(nextPinned && !existing.pinned
          ? { pinnedAt: now, pinnedByUid: teacher.uid }
          : {}),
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

    let notificationsQueued = 0;
    if (nextPublished && !existing.published) {
      notificationsQueued = await notifyApprovedStudentsForPublishedAnnouncement({
        db,
        rtdb,
        messaging,
        announcementId,
        title,
        body,
        audience,
        trackId,
        now,
      });
    }
    await pulseAnnouncementsRtdb(rtdb, nowMs);

    return {
      announcementId,
      published: nextPublished,
      pinned: nextPinned,
      notificationsQueued,
      updatedAt: now,
    };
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
  physicalLatitude?: number;
  physicalLongitude?: number;
  physicalLocationAccuracyMeters?: number;
  physicalLocationConfirmedAt?: string;
  defaultAttendanceRadiusMeters?: number;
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
  const { db } = requireAdmin();

  const defaultAttendanceType =
    payload.defaultAttendanceType === 'online' ? 'online' : 'physical';
  const physicalLocationName = sanitizeText(payload.physicalLocationName, 160);
  const physicalLocationAddress = sanitizeText(
    payload.physicalLocationAddress,
    300
  );
  const physicalLatitude = parseOptionalCoordinate(
    payload.physicalLatitude,
    -90,
    90
  );
  const physicalLongitude = parseOptionalCoordinate(
    payload.physicalLongitude,
    -180,
    180
  );
  const physicalLocationAccuracyMeters =
    typeof payload.physicalLocationAccuracyMeters === 'number' &&
    Number.isFinite(payload.physicalLocationAccuracyMeters)
      ? Math.max(0, Math.round(payload.physicalLocationAccuracyMeters))
      : undefined;
  const physicalLocationConfirmedAt = sanitizeText(
    payload.physicalLocationConfirmedAt,
    40
  );
  const defaultAttendanceRadiusMeters = normalizeRadiusMeters(
    payload.defaultAttendanceRadiusMeters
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
        defaultAttendanceRadiusMeters,
        ...(typeof physicalLatitude === 'number' &&
        typeof physicalLongitude === 'number'
          ? {
              physicalLatitude,
              physicalLongitude,
              ...(typeof physicalLocationAccuracyMeters === 'number'
                ? { physicalLocationAccuracyMeters }
                : {}),
              physicalLocationConfirmedAt: physicalLocationConfirmedAt || now,
              physicalLocationConfirmedByUid: teacher.uid,
            }
          : {}),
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
      targetLabel: `Default ${defaultAttendanceType} · ${defaultAttendanceRadiusMeters}m radius · ${defaultAttendanceWindowMinutes} min window`,
      timestamp: now,
    });
  });

  return {
    defaultAttendanceType,
    physicalLocationName,
    physicalLocationAddress,
    ...(typeof physicalLatitude === 'number' &&
    typeof physicalLongitude === 'number'
      ? {
          physicalLatitude,
          physicalLongitude,
          physicalLocationAccuracyMeters,
          physicalLocationConfirmedAt: physicalLocationConfirmedAt || now,
        }
      : {}),
    defaultAttendanceRadiusMeters,
    defaultAttendanceWindowMinutes,
    supportContactEmail,
    updatedAt: now,
  };
}
