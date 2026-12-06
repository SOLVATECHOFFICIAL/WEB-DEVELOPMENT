import {
  buildAttendanceReport,
  buildStudentPersonalReport,
  type AnalyticsAttendanceInput,
  type AnalyticsClassInput,
  type AnalyticsStudentInput,
  type AnalyticsTeacherInput,
  type AttendanceReportPayload,
  type ReportAttendanceStatusFilter,
  type ReportFilters,
  type ReportPeriodPreset,
  type ReportScope,
} from '../shared/attendanceAnalytics.js';
import {
  getAdminConfigurationMessage,
  getGlobalStorageServices,
} from './firebaseAdmin.js';
import {
  getCachedAllAttendance,
  getCachedAllStudentProfiles,
  getCachedAllTeacherProfiles,
  getCachedClasses,
  getCachedStudentAttendance,
  getCachedStudentProfileByUid,
  prependCachedAuditLog,
  registerReportCacheInvalidator,
} from './firestoreCache.js';
import { HttpRouteError } from './registrationHandlers.js';
import { verifyTeacherFromIdToken } from './teacherAuth.js';

const REPORT_CACHE_TTL_MS = 30_000;
const teacherReportCache = new Map<
  string,
  { cachedAtMs: number; payload: AttendanceReportPayload }
>();

registerReportCacheInvalidator(() => {
  teacherReportCache.clear();
});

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

function sanitizeFilterString(value: unknown, maxLen = 128): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : undefined;
}

function sanitizeIsoDate(value: unknown): string | undefined {
  const raw = sanitizeFilterString(value, 16);
  if (!raw) return undefined;
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : undefined;
}

function normalizeReportFilters(raw: Record<string, unknown>): ReportFilters {
  const periodRaw = sanitizeFilterString(raw.period, 20);
  const period: ReportPeriodPreset | undefined =
    periodRaw === 'daily' ||
    periodRaw === 'weekly' ||
    periodRaw === 'monthly' ||
    periodRaw === 'semester' ||
    periodRaw === 'all'
      ? periodRaw
      : undefined;

  const statusRaw = sanitizeFilterString(raw.status, 20);
  const status: ReportAttendanceStatusFilter | undefined =
    statusRaw === 'present' ||
    statusRaw === 'absent' ||
    statusRaw === 'excused' ||
    statusRaw === 'all'
      ? statusRaw
      : undefined;

  const scopeRaw = sanitizeFilterString(raw.scope, 20);
  const scope: ReportScope = scopeRaw === 'assigned' ? 'assigned' : 'all';

  return {
    startDate: sanitizeIsoDate(raw.startDate),
    endDate: sanitizeIsoDate(raw.endDate),
    period,
    classId: sanitizeFilterString(raw.classId, 128),
    trackId: sanitizeFilterString(raw.trackId, 64),
    departmentId: sanitizeFilterString(raw.departmentId, 128),
    studentUid: sanitizeFilterString(raw.studentUid, 128),
    teacherUid: sanitizeFilterString(raw.teacherUid, 128),
    status,
    scope,
    searchQuery: sanitizeFilterString(raw.searchQuery, 120),
  };
}

function isUnfilteredInstitutionQuery(filters: ReportFilters): boolean {
  return (
    filters.scope !== 'assigned' &&
    !filters.startDate &&
    !filters.endDate &&
    (!filters.period || filters.period === 'all') &&
    (!filters.classId || filters.classId === 'ALL') &&
    (!filters.trackId || filters.trackId === 'ALL') &&
    (!filters.departmentId || filters.departmentId === 'ALL') &&
    (!filters.studentUid || filters.studentUid === 'ALL') &&
    (!filters.teacherUid || filters.teacherUid === 'ALL') &&
    (!filters.status || filters.status === 'all') &&
    !filters.searchQuery
  );
}

function mapStudentDoc(
  uid: string,
  data: Record<string, unknown>
): AnalyticsStudentInput {
  const academicRaw =
    data.academic && typeof data.academic === 'object'
      ? (data.academic as Record<string, unknown>)
      : undefined;

  return {
    uid,
    fullName:
      typeof data.fullName === 'string' && data.fullName.trim()
        ? data.fullName.trim()
        : 'Student',
    studentId:
      typeof data.studentId === 'string' ? data.studentId : undefined,
    accountStatus:
      typeof data.accountStatus === 'string' ? data.accountStatus : 'PENDING',
    reviewedAt:
      typeof data.reviewedAt === 'string' ? data.reviewedAt : undefined,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
    ...(academicRaw
      ? {
          academic: {
            collegeId:
              typeof academicRaw.collegeId === 'string'
                ? academicRaw.collegeId
                : undefined,
            collegeCode:
              typeof academicRaw.collegeCode === 'string'
                ? academicRaw.collegeCode
                : undefined,
            collegeName:
              typeof academicRaw.collegeName === 'string'
                ? academicRaw.collegeName
                : undefined,
            departmentId:
              typeof academicRaw.departmentId === 'string'
                ? academicRaw.departmentId
                : undefined,
            departmentName:
              typeof academicRaw.departmentName === 'string'
                ? academicRaw.departmentName
                : undefined,
            programmeId:
              typeof academicRaw.programmeId === 'string'
                ? academicRaw.programmeId
                : undefined,
            programmeName:
              typeof academicRaw.programmeName === 'string'
                ? academicRaw.programmeName
                : undefined,
          },
        }
      : {}),
  };
}

function mapClassDoc(
  id: string,
  data: Record<string, unknown>
): AnalyticsClassInput {
  return {
    id,
    title:
      typeof data.title === 'string' && data.title.trim()
        ? data.title.trim()
        : 'WEBDEV Class',
    trackId: typeof data.trackId === 'string' ? data.trackId : undefined,
    instructorUid:
      typeof data.instructorUid === 'string' ? data.instructorUid : '',
    instructorName:
      typeof data.instructorName === 'string' && data.instructorName.trim()
        ? data.instructorName.trim()
        : 'Instructor',
    scheduledDate:
      typeof data.scheduledDate === 'string' ? data.scheduledDate : '',
    startTime: typeof data.startTime === 'string' ? data.startTime : '10:00',
    endTime: typeof data.endTime === 'string' ? data.endTime : '12:00',
    attendanceOpensAt:
      typeof data.attendanceOpensAt === 'string'
        ? data.attendanceOpensAt
        : undefined,
    attendanceClosesAt:
      typeof data.attendanceClosesAt === 'string'
        ? data.attendanceClosesAt
        : undefined,
    attendanceType:
      data.attendanceType === 'online' ? 'online' : 'physical',
    deliveryMode:
      data.deliveryMode === 'virtual'
        ? 'virtual'
        : data.deliveryMode === 'hybrid'
          ? 'hybrid'
          : 'in_person',
    status: typeof data.status === 'string' ? data.status : 'scheduled',
    held: data.held === true,
  };
}

function mapAttendanceDoc(
  id: string,
  data: Record<string, unknown>
): AnalyticsAttendanceInput {
  return {
    id,
    classId: typeof data.classId === 'string' ? data.classId : '',
    classTitle:
      typeof data.classTitle === 'string' ? data.classTitle : undefined,
    classDate: typeof data.classDate === 'string' ? data.classDate : undefined,
    studentUid: typeof data.studentUid === 'string' ? data.studentUid : '',
    studentName:
      typeof data.studentName === 'string' ? data.studentName : 'Student',
    studentId: typeof data.studentId === 'string' ? data.studentId : undefined,
    status: data.status === 'present' ? 'present' : 'absent',
    attendanceType:
      data.attendanceType === 'online' ? 'online' : 'physical',
    verificationMethod:
      data.verificationMethod === 'gps' ||
      data.verificationMethod === 'online_code' ||
      data.verificationMethod === 'auto_absent' ||
      data.verificationMethod === 'teacher_excused'
        ? data.verificationMethod
        : undefined,
    excusedCorrection: data.excusedCorrection === true,
    correctionReason:
      typeof data.correctionReason === 'string'
        ? data.correctionReason
        : undefined,
    markedAt: typeof data.markedAt === 'string' ? data.markedAt : undefined,
    correctedAt:
      typeof data.correctedAt === 'string' ? data.correctedAt : undefined,
  };
}

export async function handleGetTeacherReport(
  idToken: string,
  rawBody: Record<string, unknown>
): Promise<AttendanceReportPayload & { cached?: boolean }> {
  const teacher = await verifyTeacherFromIdToken(idToken);
  if (!teacher.authorized || teacher.role !== 'TEACHER_ADMIN') {
    throw new HttpRouteError(
      403,
      'UNAUTHORIZED_TEACHER',
      'Only authorized Teacher Admins can access cohort attendance reports.'
    );
  }

  const { primary, globalDb, supporterRtdb } = requireGlobalServices();
  const { db } = primary;
  const filters = normalizeReportFilters(rawBody);
  const forceRefresh = rawBody.forceRefresh === true;
  const nowMs = Date.now();
  const cacheKey = `${filters.scope === 'assigned' ? teacher.uid : 'all'}|${JSON.stringify(filters)}`;

  if (!forceRefresh) {
    const inMemory = teacherReportCache.get(cacheKey);
    if (inMemory && nowMs - inMemory.cachedAtMs <= REPORT_CACHE_TTL_MS) {
      return {
        ...inMemory.payload,
        cached: true,
      };
    }

    if (isUnfilteredInstitutionQuery(filters)) {
      try {
        const cacheSnap = await globalDb
          .collection('reports')
          .doc('institution_summary_v1')
          .get();
        if (cacheSnap.exists) {
          const cachedData = cacheSnap.data() as {
            cachedAtMs?: number;
            payload?: AttendanceReportPayload;
          };
          if (
            typeof cachedData.cachedAtMs === 'number' &&
            nowMs - cachedData.cachedAtMs <= REPORT_CACHE_TTL_MS &&
            cachedData.payload
          ) {
            teacherReportCache.set(cacheKey, {
              cachedAtMs: cachedData.cachedAtMs,
              payload: cachedData.payload,
            });
            return {
              ...cachedData.payload,
              cached: true,
            };
          }
        }
      } catch {
        // Fall through cleanly if cache read fails
      }
    }
  }

  const [studentDocs, teacherDocs, classDocs, attendanceDocs] =
    await Promise.all([
      getCachedAllStudentProfiles(db, forceRefresh),
      getCachedAllTeacherProfiles(db, forceRefresh),
      getCachedClasses(globalDb, forceRefresh, supporterRtdb),
      getCachedAllAttendance(db, forceRefresh),
    ]);

  const students: AnalyticsStudentInput[] = studentDocs
    .filter((d) => d.id !== teacher.uid)
    .map((d) => mapStudentDoc(d.id, d.data));

  const teachers: AnalyticsTeacherInput[] = teacherDocs.map((d) => {
    const data = d.data;
    return {
      uid: d.id,
      displayName:
        typeof data.displayName === 'string' && data.displayName.trim()
          ? data.displayName.trim()
          : 'Teacher Admin',
      active: data.active !== false,
    };
  });

  const classes: AnalyticsClassInput[] = classDocs.map((d) =>
    mapClassDoc(d.id, d.data)
  );

  const attendance: AnalyticsAttendanceInput[] = attendanceDocs.map((d) =>
    mapAttendanceDoc(d.id, d.data)
  );

  const report = buildAttendanceReport({
    students,
    teachers,
    classes,
    attendance,
    filters,
    viewerTeacherUid: teacher.uid,
    nowMs,
  });

  if (teacherReportCache.size > 80) {
    const oldestKey = teacherReportCache.keys().next().value;
    if (typeof oldestKey === 'string') {
      teacherReportCache.delete(oldestKey);
    }
  }
  teacherReportCache.set(cacheKey, { cachedAtMs: nowMs, payload: report });

  if (isUnfilteredInstitutionQuery(filters)) {
    void globalDb
      .collection('reports')
      .doc('institution_summary_v1')
      .set({
        id: 'institution_summary_v1',
        cachedAtMs: nowMs,
        updatedAt: new Date(nowMs).toISOString(),
        payload: report,
      })
      .catch(() => undefined);
  }

  return {
    ...report,
    cached: false,
  };
}

export async function handleGetStudentReport(
  idToken: string,
  rawBody: Record<string, unknown>
): Promise<AttendanceReportPayload> {
  const { primary, globalDb, supporterRtdb } = requireGlobalServices();
  const { auth, db } = primary;
  const decoded = await auth.verifyIdToken(idToken);
  if (!decoded.uid || decoded.email_verified !== true) {
    throw new HttpRouteError(
      403,
      'EMAIL_NOT_VERIFIED',
      'A verified email address is required to view attendance reports.'
    );
  }

  const requestedUid = sanitizeFilterString(rawBody.studentUid, 128);
  if (requestedUid && requestedUid !== decoded.uid) {
    throw new HttpRouteError(
      403,
      'FORBIDDEN_REPORT_ACCESS',
      'Students may only view or export their own attendance report.'
    );
  }

  const studentRes = await getCachedStudentProfileByUid(db, decoded.uid);
  if (!studentRes.exists || !studentRes.data) {
    throw new HttpRouteError(
      403,
      'STUDENT_NOT_FOUND',
      'Student profile was not found.'
    );
  }

  const studentData = studentRes.data;
  if (studentData.accountStatus !== 'APPROVED') {
    throw new HttpRouteError(
      403,
      'STUDENT_NOT_APPROVED',
      'Attendance reports are available once your account is approved.'
    );
  }

  const [classDocs, attendanceDocs] = await Promise.all([
    getCachedClasses(globalDb, false, supporterRtdb),
    getCachedStudentAttendance(db, decoded.uid, false, 300),
  ]);

  const student = mapStudentDoc(decoded.uid, studentData);
  const classes = classDocs.map((d) => mapClassDoc(d.id, d.data));
  const attendance = attendanceDocs.map((d) =>
    mapAttendanceDoc(d.id, d.data)
  );

  const filters = normalizeReportFilters(rawBody);
  return buildStudentPersonalReport({
    student,
    classes,
    attendance,
    filters: {
      startDate: filters.startDate,
      endDate: filters.endDate,
      trackId: filters.trackId,
      status: filters.status,
      period: filters.period,
      searchQuery: filters.searchQuery,
    },
    nowMs: Date.now(),
  });
}

export async function handleLogReportExportAudit(
  idToken: string,
  rawBody: Record<string, unknown>
): Promise<{ logged: boolean; timestamp: string }> {
  const { primary, globalDb } = requireGlobalServices();
  const { auth } = primary;
  const decoded = await auth.verifyIdToken(idToken);
  if (!decoded.uid || decoded.email_verified !== true) {
    throw new HttpRouteError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Authentication verification required.'
    );
  }

  const format = sanitizeFilterString(rawBody.format, 16) || 'csv';
  const scope = sanitizeFilterString(rawBody.scope, 24) || 'all';
  const reportTitle =
    sanitizeFilterString(rawBody.reportTitle, 140) || 'Attendance Report';
  const now = new Date().toISOString();

  const teacher = await verifyTeacherFromIdToken(idToken);
  if (!teacher.authorized) {
    const requestedStudentUid = sanitizeFilterString(rawBody.studentUid, 128);
    if (requestedStudentUid && requestedStudentUid !== decoded.uid) {
      throw new HttpRouteError(
        403,
        'FORBIDDEN_EXPORT',
        'Students may only export their own attendance report.'
      );
    }
    return { logged: true, timestamp: now };
  }

  const auditRef = globalDb.collection('auditLogs').doc();
  const auditEntry: Record<string, unknown> = {
    id: auditRef.id,
    action: 'ATTENDANCE_REPORT_EXPORTED',
    actorUid: teacher.uid,
    actorEmail: teacher.email,
    targetLabel: reportTitle,
    newStatus: `${format.toUpperCase()} (${scope})`,
    timestamp: now,
  };
  await auditRef.set(auditEntry).catch(() => undefined);
  prependCachedAuditLog(auditRef.id, auditEntry);

  return { logged: true, timestamp: now };
}
