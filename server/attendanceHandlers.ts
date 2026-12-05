import crypto from 'crypto';
import type { Database } from 'firebase-admin/database';
import type { Firestore } from 'firebase-admin/firestore';
import {
  MAX_GPS_READING_AGE_MS,
  MAX_STUDENT_GPS_ACCURACY_METERS,
  ONLINE_CODE_ALPHABET,
  ONLINE_CODE_LENGTH,
  buildAttendanceRecordId,
  calculateDistanceMeters,
  getAttendanceWindowState,
  isStudentEligibleForClass,
  isValidOnlineCodeFormat,
  maskAttendanceCode,
  normalizeOnlineCode,
} from '../shared/attendance.js';
import {
  DEFAULT_ATTENDANCE_RADIUS_METERS,
  getClassLifecyclePermissions,
  resolveEffectiveClassStatus,
  toLagosEpochMs,
  type ScheduleableClassLike,
} from '../shared/classSchedule.js';
import {
  getAdminConfigurationMessage,
  getAdminServices,
} from './firebaseAdmin.js';
import { deliverNotificationsToUsers } from './notificationService.js';
import { HttpRouteError } from './registrationHandlers.js';
import { verifyTeacherFromIdToken } from './teacherAuth.js';

function requireAdmin() {
  const admin = getAdminServices();
  if (!admin) {
    throw new HttpRouteError(
      503,
      'ADMIN_NOT_CONFIGURED',
      getAdminConfigurationMessage()
    );
  }
  return admin;
}

function sanitizeText(value: unknown, maxLength = 300): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function hashAttendanceCode(normalizedCode: string): string {
  return crypto.createHash('sha256').update(normalizedCode).digest('hex');
}

function generateSecure12CharCode(): string {
  let out = '';
  for (let i = 0; i < ONLINE_CODE_LENGTH; i += 1) {
    const idx = crypto.randomInt(0, ONLINE_CODE_ALPHABET.length);
    out += ONLINE_CODE_ALPHABET[idx];
  }
  return out;
}

async function requireVerifiedApprovedStudent(idToken: string) {
  const admin = requireAdmin();
  const decoded = await admin.auth.verifyIdToken(idToken);
  if (!decoded.uid || !decoded.email || decoded.email_verified !== true) {
    throw new HttpRouteError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Verify your email address before marking attendance.'
    );
  }

  const teacherCheck = await verifyTeacherFromIdToken(idToken);
  if (teacherCheck.authorized) {
    throw new HttpRouteError(
      403,
      'INVALID_ROLE',
      'Teacher Admin accounts cannot submit student attendance.'
    );
  }

  const studentSnap = await admin.db
    .collection('studentProfiles')
    .doc(decoded.uid)
    .get();
  if (!studentSnap.exists) {
    throw new HttpRouteError(
      403,
      'STUDENT_NOT_FOUND',
      'Student profile was not found.'
    );
  }

  const studentData = studentSnap.data()!;
  if (studentData.accountStatus !== 'APPROVED') {
    throw new HttpRouteError(
      403,
      'STUDENT_NOT_APPROVED',
      'Only approved and active students can mark attendance.'
    );
  }

  return {
    admin,
    uid: decoded.uid,
    email: decoded.email.trim().toLowerCase(),
    student: studentData,
  };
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

export async function syncLiveAttendanceRtdb(
  db: Firestore,
  rtdb: Database,
  nowMs: number = Date.now()
): Promise<void> {
  try {
    const classesSnap = await db.collection('classes').get();
    const activeSessions: Record<
      string,
      {
        sessionId: string;
        classId: string;
        classTitle: string;
        openedByUid: string;
        openedAt: number;
        expiresAt: number;
        isOpen: boolean;
        checkInCodeRequired: boolean;
      }
    > = {};

    let liveClassId: string | null = null;
    for (const docSnap of classesSnap.docs) {
      const cls = docSnap.data() as ScheduleableClassLike & {
        id?: string;
        title?: string;
        instructorUid?: string;
        attendanceType?: string;
        deliveryMode?: string;
      };
      const classId = docSnap.id;
      const windowInfo = getAttendanceWindowState(cls, nowMs);
      const effectiveStatus = resolveEffectiveClassStatus(cls, nowMs);

      if (effectiveStatus === 'in_progress' && !liveClassId) {
        liveClassId = classId;
      }

      if (windowInfo.state === 'open') {
        const isOnline =
          cls.attendanceType === 'online' || cls.deliveryMode === 'virtual';
        activeSessions[classId] = {
          sessionId: classId,
          classId,
          classTitle: cls.title || 'WEBDEV Session',
          openedByUid: cls.instructorUid || 'system',
          openedAt: windowInfo.opensAtMs ?? nowMs,
          expiresAt: windowInfo.closesAtMs ?? nowMs + 3600_000,
          isOpen: true,
          checkInCodeRequired: isOnline,
        };
      }
    }

    await Promise.all([
      rtdb.ref('activeAttendanceSessions').set(activeSessions),
      rtdb.ref('liveDashboard').set({
        activeSessionCount: Object.keys(activeSessions).length,
        liveClassId,
        lastUpdatedAt: nowMs,
      }),
      rtdb.ref('liveState/attendanceUpdatedAt').set(nowMs),
    ]);
  } catch {
    // Non-fatal RTDB sync
  }
}

// =============================================================================
// 1. Physical Class GPS Attendance Verification & Recording
// =============================================================================
export interface PhysicalAttendancePayload {
  classId?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  accuracyMeters?: unknown;
  sampledAtMs?: unknown;
  sampleCount?: unknown;
}

export async function handleStudentPhysicalAttendance(
  idToken: string,
  payload: PhysicalAttendancePayload
): Promise<{
  recordId: string;
  classId: string;
  status: 'present';
  distanceMeters: number;
  permittedRadiusMeters: number;
  markedAt: string;
}> {
  const { admin, uid } = await requireVerifiedApprovedStudent(idToken);
  const { db, rtdb, messaging } = admin;

  const classId = sanitizeText(payload.classId, 128);
  const latitude = Number(payload.latitude);
  const longitude = Number(payload.longitude);
  const accuracyMeters = Number(payload.accuracyMeters);
  const sampledAtMs = Number(payload.sampledAtMs);

  if (!classId || !/^[a-zA-Z0-9_-]+$/.test(classId)) {
    throw new HttpRouteError(400, 'VALIDATION_ERROR', 'Invalid class reference.');
  }

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180 ||
    (latitude === 0 && longitude === 0)
  ) {
    throw new HttpRouteError(
      400,
      'INVALID_LOCATION',
      'Unable to verify your GPS location coordinates. Please retry.'
    );
  }

  const sampleCountRaw = Number(payload.sampleCount);
  const gpsSampleCount =
    Number.isInteger(sampleCountRaw) && sampleCountRaw >= 1 && sampleCountRaw <= 50
      ? sampleCountRaw
      : 1;

  if (!Number.isFinite(accuracyMeters) || accuracyMeters <= 0) {
    throw new HttpRouteError(
      400,
      'INVALID_GPS_ACCURACY',
      'Valid GPS accuracy reading is required. Enable device GPS and retry.'
    );
  }

  const nowMs = Date.now();
  if (
    !Number.isFinite(sampledAtMs) ||
    Math.abs(nowMs - sampledAtMs) > MAX_GPS_READING_AGE_MS
  ) {
    throw new HttpRouteError(
      400,
      'STALE_LOCATION',
      'Your GPS reading expired before submission. Tap "Mark Attendance" to capture a fresh GPS reading.'
    );
  }

  if (accuracyMeters > MAX_STUDENT_GPS_ACCURACY_METERS) {
    throw new HttpRouteError(
      400,
      'INSUFFICIENT_GPS_ACCURACY',
      `Location accuracy (±${Math.round(accuracyMeters)}m) is too coarse (likely Wi-Fi/IP rather than real GPS). Turn on phone GPS outdoors or near a window and retry.`
    );
  }

  const nowIso = new Date(nowMs).toISOString();
  const recordId = buildAttendanceRecordId(classId, uid);

  const result = await db.runTransaction(async (tx) => {
    const classRef = db.collection('classes').doc(classId);
    const studentRef = db.collection('studentProfiles').doc(uid);
    const attendanceRef = db.collection('attendance').doc(recordId);
    const legacyQuery = db
      .collection('attendance')
      .where('classId', '==', classId)
      .where('studentUid', '==', uid)
      .limit(1);

    const [classSnap, studentSnap, attendanceSnap, legacySnap] = await Promise.all([
      tx.get(classRef),
      tx.get(studentRef),
      tx.get(attendanceRef),
      tx.get(legacyQuery),
    ]);

    if (!classSnap.exists) {
      throw new HttpRouteError(404, 'CLASS_NOT_FOUND', 'Class was not found.');
    }
    if (!studentSnap.exists) {
      throw new HttpRouteError(403, 'STUDENT_NOT_FOUND', 'Student profile was not found.');
    }

    const cls = classSnap.data()!;
    const student = studentSnap.data()!;

    if (student.accountStatus !== 'APPROVED') {
      throw new HttpRouteError(
        403,
        'STUDENT_NOT_APPROVED',
        'Only approved and active students can mark attendance.'
      );
    }

    if (cls.status === 'cancelled') {
      throw new HttpRouteError(
        400,
        'CLASS_CANCELLED',
        'Attendance cannot be marked for a cancelled class.'
      );
    }

    const isOnline =
      cls.attendanceType === 'online' || cls.deliveryMode === 'virtual';
    if (isOnline) {
      throw new HttpRouteError(
        400,
        'INVALID_CLASS_TYPE',
        'This is an online class. Enter your 12-character attendance code instead.'
      );
    }

    if (typeof cls.latitude !== 'number' || typeof cls.longitude !== 'number') {
      throw new HttpRouteError(
        400,
        'CLASS_LOCATION_NOT_SET',
        'Classroom GPS coordinates have not been confirmed by an instructor yet.'
      );
    }

    const windowInfo = getAttendanceWindowState(
      cls as ScheduleableClassLike,
      nowMs
    );
    if (windowInfo.state === 'before_open') {
      throw new HttpRouteError(
        403,
        'ATTENDANCE_NOT_OPEN_YET',
        `Attendance opens at ${cls.attendanceOpensAt || cls.startTime} WAT.`
      );
    }
    if (windowInfo.state !== 'open') {
      throw new HttpRouteError(
        403,
        'ATTENDANCE_CLOSED',
        `The attendance window closed at ${cls.attendanceClosesAt || cls.endTime} WAT.`
      );
    }

    if (!isStudentEligibleForClass(student, cls as ScheduleableClassLike, nowMs)) {
      throw new HttpRouteError(
        403,
        'NOT_ELIGIBLE',
        'Your account is not eligible to mark attendance for this session.'
      );
    }

    if (attendanceSnap.exists || !legacySnap.empty) {
      const existingData = attendanceSnap.exists
        ? attendanceSnap.data()!
        : legacySnap.docs[0].data();
      if (existingData.status === 'present') {
        throw new HttpRouteError(
          409,
          'DUPLICATE_ATTENDANCE',
          'Your attendance for this class is already recorded as Present.'
        );
      }
      throw new HttpRouteError(
        409,
        'DUPLICATE_ATTENDANCE',
        'An attendance record already exists for this class.'
      );
    }

    const permittedRadius =
      typeof cls.attendanceRadiusMeters === 'number' &&
      cls.attendanceRadiusMeters > 0
        ? cls.attendanceRadiusMeters
        : DEFAULT_ATTENDANCE_RADIUS_METERS;

    const measuredDistance = calculateDistanceMeters(
      latitude,
      longitude,
      cls.latitude,
      cls.longitude
    );
    const roundedDistance = Math.round(measuredDistance);

    if (measuredDistance > permittedRadius) {
      const metersOutside = Math.max(1, roundedDistance - permittedRadius);
      throw new HttpRouteError(
        403,
        'OUTSIDE_CLASSROOM_RADIUS',
        `You are ${metersOutside}m outside the circle (${roundedDistance}m from center pin, max ${permittedRadius}m). Move inside the circle in Preview first.`
      );
    }

    tx.set(attendanceRef, {
      id: recordId,
      classId,
      classTitle: cls.title || 'WEBDEV Session',
      classDate: cls.scheduledDate || '',
      studentUid: uid,
      studentName: student.fullName || student.email || 'Student',
      ...(student.studentId ? { studentId: student.studentId } : {}),
      status: 'present',
      attendanceType: 'physical',
      verificationMethod: 'gps',
      distanceMeters: roundedDistance,
      accuracyMeters: Math.round(accuracyMeters),
      gpsSampleCount,
      permittedRadiusMeters: permittedRadius,
      markedAt: nowIso,
      markedBy: 'student_checkin',
    });

    return {
      recordId,
      classId,
      classTitle: (cls.title as string) || 'WEBDEV Session',
      status: 'present' as const,
      distanceMeters: roundedDistance,
      permittedRadiusMeters: permittedRadius,
      markedAt: nowIso,
    };
  });

  await deliverNotificationsToUsers({
    db,
    rtdb,
    messaging,
    recipientUids: [uid],
    title: `Attendance Recorded: ${result.classTitle}`,
    body: `Your physical attendance was recorded as Present (${result.distanceMeters}m from venue).`,
    category: 'attendance',
    eventType: 'attendance_recorded',
    actionRoute: '/student/attendance',
    classId,
    dedupeKey: `att_present_${recordId}`,
    now: nowIso,
  });

  await syncLiveAttendanceRtdb(db, rtdb, nowMs);
  return {
    recordId: result.recordId,
    classId: result.classId,
    status: result.status,
    distanceMeters: result.distanceMeters,
    permittedRadiusMeters: result.permittedRadiusMeters,
    markedAt: result.markedAt,
  };
}

// =============================================================================
// 2. Teacher Online Attendance Code Generation & Revocation
// =============================================================================
export interface TeacherAttendanceCodePayload {
  action?: unknown;
  classId?: unknown;
  isUnlimited?: unknown;
  maxUses?: unknown;
  codeId?: unknown;
  reason?: unknown;
}

export async function handleTeacherAttendanceCodeMutation(
  idToken: string,
  payload: TeacherAttendanceCodePayload
): Promise<{
  code?: string;
  codeRecord: {
    id: string;
    classId: string;
    classTitle: string;
    codeMask: string;
    isUnlimited: boolean;
    maxUses: number | null;
    usedCount: number;
    status: 'active' | 'revoked' | 'exhausted';
    revoked: boolean;
    createdAt: string;
    expiresAt: string;
  };
}> {
  const teacher = await requireVerifiedTeacher(idToken);
  const { db, rtdb } = requireAdmin();

  const action = sanitizeText(payload.action, 32).toUpperCase();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (action === 'GENERATE') {
    const classId = sanitizeText(payload.classId, 128);
    if (!classId || !/^[a-zA-Z0-9_-]+$/.test(classId)) {
      throw new HttpRouteError(400, 'VALIDATION_ERROR', 'Invalid class reference.');
    }

    const isUnlimited = payload.isUnlimited === true;
    let maxUses: number | null = null;
    if (!isUnlimited) {
      const parsedMax = Number(payload.maxUses);
      if (
        !Number.isInteger(parsedMax) ||
        parsedMax < 1 ||
        parsedMax > 10000
      ) {
        throw new HttpRouteError(
          400,
          'VALIDATION_ERROR',
          'Enter a valid submission limit between 1 and 10,000, or choose Unlimited.'
        );
      }
      maxUses = parsedMax;
    }

    const classSnap = await db.collection('classes').doc(classId).get();
    if (!classSnap.exists) {
      throw new HttpRouteError(404, 'CLASS_NOT_FOUND', 'Class was not found.');
    }
    const cls = classSnap.data()!;
    const lifecycle = getClassLifecyclePermissions(
      cls as ScheduleableClassLike,
      nowMs
    );
    if (lifecycle.isCancelled) {
      throw new HttpRouteError(
        400,
        'CLASS_CANCELLED',
        'Attendance codes cannot be generated for a cancelled class.'
      );
    }
    if (lifecycle.isFinished || !lifecycle.canManageAttendanceCodes) {
      throw new HttpRouteError(
        409,
        'CLASS_FINISHED',
        'This class has already finished. New attendance codes cannot be generated.'
      );
    }

    const isOnline =
      cls.attendanceType === 'online' || cls.deliveryMode === 'virtual';
    if (!isOnline) {
      throw new HttpRouteError(
        400,
        'INVALID_CLASS_TYPE',
        'Attendance codes can only be generated for online classes.'
      );
    }

    const windowInfo = getAttendanceWindowState(
      cls as ScheduleableClassLike,
      nowMs
    );
    if (windowInfo.state === 'closed') {
      throw new HttpRouteError(
        400,
        'ATTENDANCE_CLOSED',
        'The attendance window for this class has already closed.'
      );
    }

    const closesAtMs =
      windowInfo.closesAtMs ??
      toLagosEpochMs(cls.scheduledDate, cls.endTime) ??
      nowMs + 3600_000;
    const expiresAt = new Date(closesAtMs).toISOString();

    let rawCode = '';
    let codeHash = '';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = generateSecure12CharCode();
      const candidateHash = hashAttendanceCode(candidate);
      const existingHashSnap = await db
        .collection('attendanceCodeHashes')
        .doc(candidateHash)
        .get();
      if (!existingHashSnap.exists) {
        rawCode = candidate;
        codeHash = candidateHash;
        break;
      }
    }

    if (!rawCode || !codeHash) {
      throw new HttpRouteError(
        500,
        'CODE_GENERATION_FAILED',
        'Unable to generate a unique attendance code. Please try again.'
      );
    }

    const codeMask = maskAttendanceCode(rawCode);
    const codeRef = db.collection('attendanceCodes').doc();
    const hashRef = db.collection('attendanceCodeHashes').doc(codeHash);

    const record = {
      id: codeRef.id,
      classId,
      classTitle: cls.title || 'Online Class',
      codeMask,
      isUnlimited,
      maxUses,
      usedCount: 0,
      status: 'active' as const,
      revoked: false,
      createdByUid: teacher.uid,
      createdByName: teacher.displayName,
      createdAt: nowIso,
      expiresAt,
      expiresAtMs: closesAtMs,
    };

    const batch = db.batch();
    batch.set(codeRef, record);
    batch.set(hashRef, {
      codeId: codeRef.id,
      classId,
      createdAt: nowIso,
    });

    const auditRef = db.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      action: 'ONLINE_ATTENDANCE_CODE_GENERATED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      targetLabel: `${cls.title || classId} (${codeMask})`,
      newStatus: isUnlimited ? 'Unlimited' : `${maxUses} submissions`,
      timestamp: nowIso,
    });

    await batch.commit();
    await syncLiveAttendanceRtdb(db, rtdb, nowMs);

    return {
      code: rawCode,
      codeRecord: record,
    };
  }

  if (action === 'REVOKE') {
    const codeId = sanitizeText(payload.codeId, 128);
    const reason = sanitizeText(payload.reason, 300);
    if (!codeId || !/^[a-zA-Z0-9_-]+$/.test(codeId)) {
      throw new HttpRouteError(400, 'VALIDATION_ERROR', 'Invalid code reference.');
    }

    const updatedRecord = await db.runTransaction(async (tx) => {
      const codeRef = db.collection('attendanceCodes').doc(codeId);
      const snap = await tx.get(codeRef);
      if (!snap.exists) {
        throw new HttpRouteError(
          404,
          'CODE_NOT_FOUND',
          'Attendance code record was not found.'
        );
      }

      const data = snap.data()!;
      if (data.revoked === true || data.status === 'revoked') {
        throw new HttpRouteError(
          409,
          'ALREADY_REVOKED',
          'This attendance code has already been revoked.'
        );
      }

      if (typeof data.classId === 'string' && data.classId) {
        const classSnap = await tx.get(db.collection('classes').doc(data.classId));
        if (classSnap.exists) {
          const lifecycle = getClassLifecyclePermissions(
            classSnap.data() as ScheduleableClassLike,
            nowMs
          );
          if (lifecycle.isFinished) {
            throw new HttpRouteError(
              409,
              'CLASS_FINISHED',
              'This class has already finished. Attendance codes can no longer be modified.'
            );
          }
        }
      }

      tx.set(
        codeRef,
        {
          revoked: true,
          status: 'revoked',
          revokedAt: nowIso,
          revokedByUid: teacher.uid,
          revokedByName: teacher.displayName,
          ...(reason ? { revokedReason: reason } : {}),
        },
        { merge: true }
      );

      const auditRef = db.collection('auditLogs').doc();
      tx.set(auditRef, {
        id: auditRef.id,
        action: 'ONLINE_ATTENDANCE_CODE_REVOKED',
        actorUid: teacher.uid,
        actorEmail: teacher.email,
        targetLabel: `${data.classTitle || data.classId} (${data.codeMask})`,
        ...(reason ? { reason } : {}),
        timestamp: nowIso,
      });

      return {
        id: codeId,
        classId: data.classId as string,
        classTitle: (data.classTitle as string) || 'Online Class',
        codeMask: (data.codeMask as string) || '••••-••••-••••',
        isUnlimited: Boolean(data.isUnlimited),
        maxUses: typeof data.maxUses === 'number' ? data.maxUses : null,
        usedCount: typeof data.usedCount === 'number' ? data.usedCount : 0,
        status: 'revoked' as const,
        revoked: true,
        createdAt: (data.createdAt as string) || nowIso,
        expiresAt: (data.expiresAt as string) || nowIso,
      };
    });

    await syncLiveAttendanceRtdb(db, rtdb, nowMs);
    return { codeRecord: updatedRecord };
  }

  throw new HttpRouteError(400, 'INVALID_ACTION', 'Unsupported code action.');
}

// =============================================================================
// 3. Student Online Class Code Verification & Attendance Recording
// =============================================================================
export interface OnlineAttendancePayload {
  classId?: unknown;
  code?: unknown;
}

export async function handleStudentOnlineAttendance(
  idToken: string,
  payload: OnlineAttendancePayload
): Promise<{
  recordId: string;
  classId: string;
  status: 'present';
  markedAt: string;
}> {
  const { admin, uid } = await requireVerifiedApprovedStudent(idToken);
  const { db, rtdb, messaging } = admin;

  const classId = sanitizeText(payload.classId, 128);
  const rawCode = typeof payload.code === 'string' ? payload.code : '';
  const normalizedCode = normalizeOnlineCode(rawCode);

  if (!classId || !/^[a-zA-Z0-9_-]+$/.test(classId)) {
    throw new HttpRouteError(400, 'VALIDATION_ERROR', 'Invalid class reference.');
  }

  if (!isValidOnlineCodeFormat(normalizedCode)) {
    throw new HttpRouteError(
      400,
      'INVALID_CODE_FORMAT',
      'Enter the 12-character alphanumeric attendance code shared by your instructor.'
    );
  }

  const codeHash = hashAttendanceCode(normalizedCode);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const recordId = buildAttendanceRecordId(classId, uid);

  const result = await db.runTransaction(async (tx) => {
    const classRef = db.collection('classes').doc(classId);
    const studentRef = db.collection('studentProfiles').doc(uid);
    const attendanceRef = db.collection('attendance').doc(recordId);
    const hashRef = db.collection('attendanceCodeHashes').doc(codeHash);
    const legacyQuery = db
      .collection('attendance')
      .where('classId', '==', classId)
      .where('studentUid', '==', uid)
      .limit(1);

    const [classSnap, studentSnap, attendanceSnap, hashSnap, legacySnap] =
      await Promise.all([
        tx.get(classRef),
        tx.get(studentRef),
        tx.get(attendanceRef),
        tx.get(hashRef),
        tx.get(legacyQuery),
      ]);

    if (!classSnap.exists) {
      throw new HttpRouteError(404, 'CLASS_NOT_FOUND', 'Class was not found.');
    }
    if (!studentSnap.exists) {
      throw new HttpRouteError(403, 'STUDENT_NOT_FOUND', 'Student profile was not found.');
    }

    const cls = classSnap.data()!;
    const student = studentSnap.data()!;

    if (student.accountStatus !== 'APPROVED') {
      throw new HttpRouteError(
        403,
        'STUDENT_NOT_APPROVED',
        'Only approved and active students can mark attendance.'
      );
    }

    if (cls.status === 'cancelled') {
      throw new HttpRouteError(
        400,
        'CLASS_CANCELLED',
        'Attendance cannot be marked for a cancelled class.'
      );
    }

    const isOnline =
      cls.attendanceType === 'online' || cls.deliveryMode === 'virtual';
    if (!isOnline) {
      throw new HttpRouteError(
        400,
        'INVALID_CLASS_TYPE',
        'This is a physical class. Use location verification to mark attendance.'
      );
    }

    const windowInfo = getAttendanceWindowState(
      cls as ScheduleableClassLike,
      nowMs
    );
    if (windowInfo.state === 'before_open') {
      throw new HttpRouteError(
        403,
        'ATTENDANCE_NOT_OPEN_YET',
        `Attendance opens at ${cls.attendanceOpensAt || cls.startTime} WAT.`
      );
    }
    if (windowInfo.state !== 'open') {
      throw new HttpRouteError(
        403,
        'ATTENDANCE_CLOSED',
        `The attendance window closed at ${cls.attendanceClosesAt || cls.endTime} WAT.`
      );
    }

    if (!isStudentEligibleForClass(student, cls as ScheduleableClassLike, nowMs)) {
      throw new HttpRouteError(
        403,
        'NOT_ELIGIBLE',
        'Your account is not eligible to mark attendance for this session.'
      );
    }

    if (attendanceSnap.exists || !legacySnap.empty) {
      throw new HttpRouteError(
        409,
        'DUPLICATE_ATTENDANCE',
        'Your attendance for this class has already been recorded.'
      );
    }

    if (!hashSnap.exists) {
      throw new HttpRouteError(
        400,
        'INVALID_CODE',
        'That attendance code is invalid. Check the 12-character code shared on WhatsApp and try again.'
      );
    }

    const hashData = hashSnap.data()!;
    if (hashData.classId !== classId) {
      throw new HttpRouteError(
        400,
        'CODE_WRONG_CLASS',
        'This attendance code belongs to a different class session.'
      );
    }

    const codeId = hashData.codeId as string;
    const codeRef = db.collection('attendanceCodes').doc(codeId);
    const codeSnap = await tx.get(codeRef);
    if (!codeSnap.exists) {
      throw new HttpRouteError(
        400,
        'INVALID_CODE',
        'That attendance code is no longer valid.'
      );
    }

    const codeData = codeSnap.data()!;
    if (codeData.revoked === true || codeData.status === 'revoked') {
      throw new HttpRouteError(
        403,
        'CODE_REVOKED',
        'This attendance code has been revoked by an instructor. Request a new code if attendance is still open.'
      );
    }

    if (
      typeof codeData.expiresAtMs === 'number' &&
      nowMs > codeData.expiresAtMs
    ) {
      throw new HttpRouteError(
        403,
        'CODE_EXPIRED',
        'This attendance code has expired because the attendance window closed.'
      );
    }

    const isUnlimited = codeData.isUnlimited === true;
    const usedCount =
      typeof codeData.usedCount === 'number' ? codeData.usedCount : 0;
    const maxUses =
      typeof codeData.maxUses === 'number' ? codeData.maxUses : null;

    if (!isUnlimited && maxUses !== null && usedCount >= maxUses) {
      throw new HttpRouteError(
        409,
        'CODE_EXHAUSTED',
        'All permitted submissions for this code have been used. Ask your instructor for a new code.'
      );
    }

    const nextUsedCount = usedCount + 1;
    const nextStatus =
      !isUnlimited && maxUses !== null && nextUsedCount >= maxUses
        ? 'exhausted'
        : 'active';

    tx.set(
      codeRef,
      {
        usedCount: nextUsedCount,
        status: nextStatus,
        lastUsedAt: nowIso,
      },
      { merge: true }
    );

    tx.set(attendanceRef, {
      id: recordId,
      classId,
      classTitle: cls.title || 'Online Class',
      classDate: cls.scheduledDate || '',
      studentUid: uid,
      studentName: student.fullName || student.email || 'Student',
      ...(student.studentId ? { studentId: student.studentId } : {}),
      status: 'present',
      attendanceType: 'online',
      verificationMethod: 'online_code',
      codeId,
      markedAt: nowIso,
      markedBy: 'student_checkin',
    });

    return {
      recordId,
      classId,
      classTitle: (cls.title as string) || 'Online Class',
      status: 'present' as const,
      markedAt: nowIso,
    };
  });

  await deliverNotificationsToUsers({
    db,
    rtdb,
    messaging,
    recipientUids: [uid],
    title: `Attendance Recorded: ${result.classTitle}`,
    body: 'Your online attendance was recorded as Present.',
    category: 'attendance',
    eventType: 'attendance_recorded',
    actionRoute: '/student/attendance',
    classId,
    dedupeKey: `att_present_${recordId}`,
    now: nowIso,
  });

  await syncLiveAttendanceRtdb(db, rtdb, nowMs);
  return {
    recordId: result.recordId,
    classId: result.classId,
    status: result.status,
    markedAt: result.markedAt,
  };
}

// =============================================================================
// 4. Trusted Backend Automatic Absent Generation (Idempotent & Atomic)
// =============================================================================
let activeSyncPromise: Promise<{
  finalizedClasses: number;
  absentRecordsCreated: number;
}> | null = null;

export async function finalizeClosedClassAbsences(): Promise<{
  finalizedClasses: number;
  absentRecordsCreated: number;
}> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  activeSyncPromise = (async () => {
    const admin = getAdminServices();
    if (!admin) {
      return { finalizedClasses: 0, absentRecordsCreated: 0 };
    }

    const { db, rtdb, messaging } = admin;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const classesSnap = await db.collection('classes').get();
    if (classesSnap.empty) {
      return { finalizedClasses: 0, absentRecordsCreated: 0 };
    }

    const closedPendingClasses = classesSnap.docs.filter((docSnap) => {
      const cls = docSnap.data() as ScheduleableClassLike & {
        absencesFinalizedAt?: string;
      };
      if (cls.status === 'cancelled') return false;
      const windowInfo = getAttendanceWindowState(cls, nowMs);
      if (windowInfo.state !== 'closed') return false;

      const effectiveStatus = resolveEffectiveClassStatus(cls, nowMs);
      const needsStatusCompletion =
        effectiveStatus === 'completed' && cls.status !== 'completed';
      return !cls.absencesFinalizedAt || needsStatusCompletion;
    });

    if (closedPendingClasses.length === 0) {
      await syncLiveAttendanceRtdb(db, rtdb, nowMs);
      return { finalizedClasses: 0, absentRecordsCreated: 0 };
    }

    const approvedStudentsSnap = await db
      .collection('studentProfiles')
      .where('accountStatus', '==', 'APPROVED')
      .get();

    const approvedStudents = approvedStudentsSnap.docs.map((d) => ({
      uid: d.id,
      ...(d.data() as {
        fullName?: string;
        email?: string;
        studentId?: string;
        accountStatus?: string;
        reviewedAt?: string;
        createdAt?: string;
      }),
    }));

    let finalizedClasses = 0;
    let absentRecordsCreated = 0;

    for (const classDoc of closedPendingClasses) {
      const cls = classDoc.data() as ScheduleableClassLike & {
        title?: string;
        scheduledDate?: string;
        attendanceType?: 'physical' | 'online';
        deliveryMode?: string;
        absencesFinalizedAt?: string;
      };
      const classId = classDoc.id;
      const effectiveStatus = resolveEffectiveClassStatus(cls, nowMs);

      if (!cls.absencesFinalizedAt) {
        const existingAttendanceSnap = await db
          .collection('attendance')
          .where('classId', '==', classId)
          .get();

        const alreadyRecordedUids = new Set<string>();
        for (const rec of existingAttendanceSnap.docs) {
          const uidVal = rec.data()?.studentUid;
          if (typeof uidVal === 'string' && uidVal.length > 0) {
            alreadyRecordedUids.add(uidVal);
          }
        }

        const missingEligible = approvedStudents.filter(
          (student) =>
            !alreadyRecordedUids.has(student.uid) &&
            isStudentEligibleForClass(student, cls, nowMs)
        );

        const isOnline =
          cls.attendanceType === 'online' || cls.deliveryMode === 'virtual';
        const newlyAbsentUids: string[] = [];

        for (const student of missingEligible) {
          const recordId = buildAttendanceRecordId(classId, student.uid);
          const recordRef = db.collection('attendance').doc(recordId);
          const created = await db.runTransaction(async (tx) => {
            const snap = await tx.get(recordRef);
            if (snap.exists) return false;
            tx.set(recordRef, {
              id: recordId,
              classId,
              classTitle: cls.title || 'WEBDEV Session',
              classDate: cls.scheduledDate || '',
              studentUid: student.uid,
              studentName: student.fullName || student.email || 'Student',
              ...(student.studentId ? { studentId: student.studentId } : {}),
              status: 'absent',
              attendanceType: isOnline ? 'online' : 'physical',
              verificationMethod: 'auto_absent',
              markedAt: nowIso,
              markedBy: 'teacher',
            });
            return true;
          });
          if (created) {
            absentRecordsCreated += 1;
            newlyAbsentUids.push(student.uid);
          }
        }

        await classDoc.ref.set(
          {
            absencesFinalizedAt: nowIso,
            held: true,
            ...(effectiveStatus === 'completed' ? { status: 'completed' } : {}),
            updatedAt: nowIso,
          },
          { merge: true }
        );

        if (newlyAbsentUids.length > 0) {
          await deliverNotificationsToUsers({
            db,
            rtdb,
            messaging,
            recipientUids: newlyAbsentUids,
            title: `Marked Absent: ${cls.title || 'WEBDEV Session'}`,
            body: `The attendance window for ${cls.scheduledDate || 'this class'} closed without a recorded check-in.`,
            category: 'attendance',
            eventType: 'attendance_auto_absent',
            actionRoute: '/student/attendance',
            classId,
            dedupeKey: `att_absent_${classId}_${cls.scheduledDate || 'session'}`,
            essential: true,
            now: nowIso,
          });
        }

        if (missingEligible.length > 0) {
          await db.collection('auditLogs').doc().set({
            action: 'AUTO_ABSENT_FINALIZED',
            actorUid: 'system',
            actorEmail: 'system@webdev.local',
            targetLabel: cls.title || classId,
            newStatus: `${missingEligible.length} absent`,
            timestamp: nowIso,
          });
        }
        finalizedClasses += 1;
      } else if (effectiveStatus === 'completed' && cls.status !== 'completed') {
        await classDoc.ref.set(
          {
            status: 'completed',
            held: true,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      }
    }

    await syncLiveAttendanceRtdb(db, rtdb, nowMs);
    return { finalizedClasses, absentRecordsCreated };
  })().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}

export async function handleSyncAttendanceEndpoint(
  idToken: string
): Promise<{
  finalizedClasses: number;
  absentRecordsCreated: number;
  syncedAt: string;
}> {
  const admin = requireAdmin();
  const decoded = await admin.auth.verifyIdToken(idToken);
  if (!decoded.uid || decoded.email_verified !== true) {
    throw new HttpRouteError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Email verification is required.'
    );
  }

  const result = await finalizeClosedClassAbsences();
  return {
    ...result,
    syncedAt: new Date().toISOString(),
  };
}
