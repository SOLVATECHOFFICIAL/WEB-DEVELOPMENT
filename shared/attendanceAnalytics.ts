import {
  deduplicateAttendanceRecords,
  getAttendanceWindowState,
  isStudentEligibleForClass,
} from './attendance.js';
import {
  PROGRAMME_TIMEZONE,
  formatLagosDateDisplay,
  getLagosNow,
  toLagosEpochMs,
} from './classSchedule.js';

export interface ProgrammeTrackMeta {
  id: string;
  title: string;
}

export const ANALYTICS_PROGRAMME_TRACKS: ProgrammeTrackMeta[] = [
  { id: 'frontend_engineering', title: 'Frontend Engineering' },
  { id: 'backend_apis', title: 'Backend & Data Engineering' },
  { id: 'fullstack_web', title: 'Full-Stack Web Development' },
  { id: 'ui_responsive_systems', title: 'UI Engineering & Design Systems' },
];

export const GENERAL_TRACK_ID = 'general_webdev';
export const GENERAL_TRACK_TITLE = 'General Web Development';

export function resolveTrackTitle(trackId?: string): string {
  const trimmed = trackId?.trim();
  if (!trimmed || trimmed === GENERAL_TRACK_ID) {
    return GENERAL_TRACK_TITLE;
  }
  const matched = ANALYTICS_PROGRAMME_TRACKS.find((t) => t.id === trimmed);
  if (matched) {
    return matched.title;
  }
  return trimmed
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export interface AnalyticsStudentInput {
  uid: string;
  fullName: string;
  studentId?: string;
  accountStatus: string;
  reviewedAt?: string;
  createdAt?: string;
  academic?: {
    collegeId?: string;
    collegeCode?: string;
    collegeName?: string;
    departmentId?: string;
    departmentName?: string;
    programmeId?: string;
    programmeName?: string;
  };
}

export interface AnalyticsTeacherInput {
  uid: string;
  displayName: string;
  active?: boolean;
}

export interface AnalyticsClassInput {
  id: string;
  title: string;
  trackId?: string;
  instructorUid: string;
  instructorName: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  attendanceOpensAt?: string;
  attendanceClosesAt?: string;
  attendanceType?: 'physical' | 'online';
  deliveryMode?: 'in_person' | 'virtual' | 'hybrid';
  status: string;
  held?: boolean;
}

export interface AnalyticsAttendanceInput {
  id: string;
  classId: string;
  classTitle?: string;
  classDate?: string;
  studentUid: string;
  studentName: string;
  studentId?: string;
  status: 'present' | 'absent';
  attendanceType?: 'physical' | 'online';
  verificationMethod?: 'gps' | 'online_code' | 'auto_absent' | 'teacher_excused';
  excusedCorrection?: boolean;
  correctionReason?: string;
  markedAt?: string;
  correctedAt?: string;
}

export type ReportPeriodPreset =
  | 'all'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'semester';

export type ReportAttendanceStatusFilter =
  | 'all'
  | 'present'
  | 'absent'
  | 'excused';

export type ReportScope = 'all' | 'assigned';

export interface ReportFilters {
  startDate?: string;
  endDate?: string;
  period?: ReportPeriodPreset;
  classId?: string;
  trackId?: string;
  departmentId?: string;
  studentUid?: string;
  teacherUid?: string;
  status?: ReportAttendanceStatusFilter;
  scope?: ReportScope;
  searchQuery?: string;
}

export interface ReportOverviewStats {
  totalRegisteredStudents: number;
  approvedStudents: number;
  totalTeachers: number;
  totalClasses: number;
  heldClasses: number;
  totalAttendanceSessions: number;
  totalAttendanceRecords: number;
  eligibleSessions: number;
  presentCount: number;
  absentCount: number;
  excusedCount: number;
  attendancePercentage: number;
}

export interface AttendanceDistributionStats {
  totalTrackedStudents: number;
  excellent90Plus: number;
  good75To89: number;
  fair50To74: number;
  lowBelow50: number;
  frequentAbsenceStudents: number;
}

export interface SubjectAttendanceSummary {
  trackId: string;
  trackTitle: string;
  classCount: number;
  sessionCount: number;
  present: number;
  absent: number;
  excused: number;
  eligible: number;
  rate: number;
}

export interface ClassAttendanceSummary {
  classId: string;
  title: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  attendanceType: 'physical' | 'online';
  trackId: string;
  trackTitle: string;
  instructorUid: string;
  instructorName: string;
  windowState: 'before_open' | 'open' | 'closed' | 'cancelled';
  present: number;
  absent: number;
  excused: number;
  eligible: number;
  rate: number;
}

export interface StudentAttendanceSummary {
  uid: string;
  fullName: string;
  studentId: string;
  collegeCode: string;
  departmentId: string;
  departmentName: string;
  programmeName: string;
  present: number;
  absent: number;
  excused: number;
  eligible: number;
  rate: number;
  lowAttendance: boolean;
  frequentAbsences: boolean;
}

export interface TeacherAttendanceSummary {
  instructorUid: string;
  instructorName: string;
  classCount: number;
  heldCount: number;
  present: number;
  absent: number;
  excused: number;
  eligible: number;
  rate: number;
}

export interface DepartmentAttendanceSummary {
  departmentId: string;
  departmentName: string;
  collegeCode: string;
  studentCount: number;
  present: number;
  absent: number;
  excused: number;
  eligible: number;
  rate: number;
}

export interface PeriodAttendanceTrend {
  key: string;
  label: string;
  classCount: number;
  present: number;
  absent: number;
  excused: number;
  eligible: number;
  rate: number;
}

export interface ReportDetailRow {
  id: string;
  classId: string;
  classTitle: string;
  classDate: string;
  trackId: string;
  trackTitle: string;
  instructorUid: string;
  instructorName: string;
  attendanceType: 'physical' | 'online';
  studentUid: string;
  studentName: string;
  studentId: string;
  departmentId: string;
  departmentName: string;
  status: 'present' | 'absent';
  excusedCorrection: boolean;
  correctionReason?: string;
  verificationMethod:
    | 'gps'
    | 'online_code'
    | 'auto_absent'
    | 'teacher_excused'
    | 'pending_absent';
  markedAt: string;
}

export interface ReportFilterOptions {
  classes: Array<{ id: string; label: string; scheduledDate: string }>;
  tracks: Array<{ id: string; label: string }>;
  departments: Array<{ id: string; label: string }>;
  students: Array<{ uid: string; label: string; studentId: string }>;
  teachers: Array<{ uid: string; label: string }>;
}

export interface AttendanceReportPayload {
  generatedAt: string;
  scope: ReportScope;
  appliedFilters: ReportFilters;
  overview: ReportOverviewStats;
  distribution: AttendanceDistributionStats;
  bySubject: SubjectAttendanceSummary[];
  byClass: ClassAttendanceSummary[];
  byStudent: StudentAttendanceSummary[];
  byTeacher: TeacherAttendanceSummary[];
  byDepartment: DepartmentAttendanceSummary[];
  monthlyTrends: PeriodAttendanceTrend[];
  weeklyTrends: PeriodAttendanceTrend[];
  dailyTrends: PeriodAttendanceTrend[];
  records: ReportDetailRow[];
  filterOptions: ReportFilterOptions;
}

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function formatMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split('-');
  const monthIdx = Number(month) - 1;
  if (!year || monthIdx < 0 || monthIdx > 11) return monthKey;
  return `${MONTH_NAMES[monthIdx]} ${year}`;
}

function getWeekStartIso(dateStr: string): string {
  const epoch = toLagosEpochMs(dateStr, '12:00');
  if (epoch === null) return dateStr;
  const dt = new Date(epoch);
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: PROGRAMME_TIMEZONE,
    weekday: 'short',
  }).format(dt);
  const offsetMap: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  };
  const backDays = offsetMap[weekday] ?? 0;
  const mondayMs = epoch - backDays * 86_400_000;
  return getLagosNow(mondayMs).date;
}

function addDaysIso(dateStr: string, deltaDays: number): string {
  const epoch = toLagosEpochMs(dateStr, '12:00');
  if (epoch === null) return dateStr;
  return getLagosNow(epoch + deltaDays * 86_400_000).date;
}

export function resolvePeriodDateRange(
  period: ReportPeriodPreset | undefined,
  startDate?: string,
  endDate?: string,
  nowMs: number = Date.now()
): { startDate?: string; endDate?: string } {
  const cleanStart = startDate?.trim() || undefined;
  const cleanEnd = endDate?.trim() || undefined;
  if (cleanStart || cleanEnd) {
    return { startDate: cleanStart, endDate: cleanEnd };
  }

  if (!period || period === 'all') {
    return {};
  }

  const today = getLagosNow(nowMs).date;
  if (period === 'daily') {
    return { startDate: today, endDate: today };
  }
  if (period === 'weekly') {
    return { startDate: addDaysIso(today, -6), endDate: today };
  }
  if (period === 'monthly') {
    return { startDate: `${today.slice(0, 7)}-01`, endDate: today };
  }
  if (period === 'semester') {
    return { startDate: addDaysIso(today, -120), endDate: today };
  }
  return {};
}

function calculateRate(present: number, eligible: number): number {
  if (eligible <= 0) return 0;
  return Math.min(100, Math.round((present / eligible) * 100));
}

function matchesAttendanceStatusFilter(
  statusFilter: ReportAttendanceStatusFilter | undefined,
  status: 'present' | 'absent',
  excusedCorrection: boolean
): boolean {
  if (!statusFilter || statusFilter === 'all') return true;
  if (statusFilter === 'present') return status === 'present';
  if (statusFilter === 'absent') return status === 'absent';
  if (statusFilter === 'excused') return status === 'present' && excusedCorrection;
  return true;
}

interface NormalizedEntry {
  id: string;
  classItem: AnalyticsClassInput;
  trackId: string;
  trackTitle: string;
  attendanceType: 'physical' | 'online';
  student: AnalyticsStudentInput;
  status: 'present' | 'absent';
  excusedCorrection: boolean;
  correctionReason?: string;
  verificationMethod: ReportDetailRow['verificationMethod'];
  markedAt: string;
  fromDatabase: boolean;
}

export function buildAttendanceReport(params: {
  students: AnalyticsStudentInput[];
  teachers: AnalyticsTeacherInput[];
  classes: AnalyticsClassInput[];
  attendance: AnalyticsAttendanceInput[];
  filters?: ReportFilters;
  viewerTeacherUid?: string;
  nowMs?: number;
}): AttendanceReportPayload {
  const nowMs = params.nowMs ?? Date.now();
  const rawFilters = params.filters ?? {};
  const scope: ReportScope = rawFilters.scope === 'assigned' ? 'assigned' : 'all';

  const effectiveTeacherUid =
    scope === 'assigned' && params.viewerTeacherUid
      ? params.viewerTeacherUid
      : rawFilters.teacherUid?.trim() || undefined;

  const { startDate, endDate } = resolvePeriodDateRange(
    rawFilters.period,
    rawFilters.startDate,
    rawFilters.endDate,
    nowMs
  );

  const normalizedFilters: ReportFilters = {
    ...rawFilters,
    scope,
    ...(startDate ? { startDate } : {}),
    ...(endDate ? { endDate } : {}),
    ...(effectiveTeacherUid ? { teacherUid: effectiveTeacherUid } : {}),
  };

  const approvedStudents = params.students.filter(
    (s) => s.accountStatus === 'APPROVED'
  );
  const studentByUid = new Map<string, AnalyticsStudentInput>();
  for (const s of approvedStudents) {
    studentByUid.set(s.uid, s);
  }
  for (const s of params.students) {
    if (!studentByUid.has(s.uid)) {
      studentByUid.set(s.uid, s);
    }
  }

  const nonCancelledClasses = params.classes.filter(
    (c) => c.status !== 'cancelled'
  );
  const classById = new Map<string, AnalyticsClassInput>();
  for (const c of nonCancelledClasses) {
    classById.set(c.id, c);
  }

  const dedupedAttendance = deduplicateAttendanceRecords(params.attendance).filter(
    (r) => classById.has(r.classId)
  );

  // Build available filter options from unscoped/role-visible entities
  const visibleClassesForOptions =
    scope === 'assigned' && effectiveTeacherUid
      ? nonCancelledClasses.filter((c) => c.instructorUid === effectiveTeacherUid)
      : nonCancelledClasses;

  const trackOptionMap = new Map<string, string>();
  for (const t of ANALYTICS_PROGRAMME_TRACKS) {
    trackOptionMap.set(t.id, t.title);
  }
  for (const c of visibleClassesForOptions) {
    const tid = c.trackId?.trim() || GENERAL_TRACK_ID;
    if (!trackOptionMap.has(tid)) {
      trackOptionMap.set(tid, resolveTrackTitle(tid));
    }
  }

  const departmentOptionMap = new Map<string, string>();
  for (const s of approvedStudents) {
    if (s.academic?.departmentId && s.academic?.departmentName) {
      departmentOptionMap.set(
        s.academic.departmentId,
        s.academic.departmentName
      );
    }
  }

  const teacherOptionMap = new Map<string, string>();
  for (const t of params.teachers) {
    if (t.active !== false) {
      teacherOptionMap.set(t.uid, t.displayName);
    }
  }
  for (const c of nonCancelledClasses) {
    if (c.instructorUid && !teacherOptionMap.has(c.instructorUid)) {
      teacherOptionMap.set(c.instructorUid, c.instructorName || 'Instructor');
    }
  }

  const filterOptions: ReportFilterOptions = {
    classes: [...visibleClassesForOptions]
      .sort((a, b) =>
        `${b.scheduledDate}T${b.startTime}`.localeCompare(
          `${a.scheduledDate}T${a.startTime}`
        )
      )
      .map((c) => ({
        id: c.id,
        label: `${c.title} (${c.scheduledDate})`,
        scheduledDate: c.scheduledDate,
      })),
    tracks: Array.from(trackOptionMap.entries()).map(([id, label]) => ({
      id,
      label,
    })),
    departments: Array.from(departmentOptionMap.entries())
      .map(([id, label]) => ({ id, label }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    students: [...approvedStudents]
      .sort((a, b) => {
        const tsA = Date.parse(a.createdAt || '') || 0;
        const tsB = Date.parse(b.createdAt || '') || 0;
        if (tsB !== tsA) return tsB - tsA;
        return a.fullName.localeCompare(b.fullName);
      })
      .map((s) => ({
        uid: s.uid,
        label: s.studentId ? `${s.fullName} (${s.studentId})` : s.fullName,
        studentId: s.studentId || '—',
      })),
    teachers: Array.from(teacherOptionMap.entries())
      .map(([uid, label]) => ({ uid, label }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };

  // Filter classes according to date range, classId, trackId, teacherUid
  const matchedClasses = nonCancelledClasses.filter((cls) => {
    if (effectiveTeacherUid && cls.instructorUid !== effectiveTeacherUid) {
      return false;
    }
    if (rawFilters.classId && rawFilters.classId !== 'ALL' && cls.id !== rawFilters.classId) {
      return false;
    }
    const clsTrackId = cls.trackId?.trim() || GENERAL_TRACK_ID;
    if (rawFilters.trackId && rawFilters.trackId !== 'ALL' && clsTrackId !== rawFilters.trackId) {
      return false;
    }
    if (startDate && cls.scheduledDate < startDate) {
      return false;
    }
    if (endDate && cls.scheduledDate > endDate) {
      return false;
    }
    return true;
  });

  // Filter approved students according to departmentId, studentUid
  const matchedStudents = approvedStudents.filter((student) => {
    if (
      rawFilters.departmentId &&
      rawFilters.departmentId !== 'ALL' &&
      student.academic?.departmentId !== rawFilters.departmentId
    ) {
      return false;
    }
    if (
      rawFilters.studentUid &&
      rawFilters.studentUid !== 'ALL' &&
      student.uid !== rawFilters.studentUid
    ) {
      return false;
    }
    return true;
  });

  const matchedStudentUids = new Set(matchedStudents.map((s) => s.uid));
  const matchedClassIds = new Set(matchedClasses.map((c) => c.id));

  // Index existing DB attendance records for matched classes
  const recordLookup = new Map<string, AnalyticsAttendanceInput>();
  for (const rec of dedupedAttendance) {
    if (!matchedClassIds.has(rec.classId)) continue;
    recordLookup.set(`${rec.classId}__${rec.studentUid}`, rec);
  }

  // Construct unified eligible attendance entries across matchedClasses x matchedStudents
  // (+ any historical record matching filters whose student may have changed status later)
  const searchQuery = rawFilters.searchQuery?.trim().toLowerCase() || '';
  const allEligibleEntries: NormalizedEntry[] = [];
  const seenKeys = new Set<string>();

  for (const cls of matchedClasses) {
    const win = getAttendanceWindowState(cls, nowMs);
    const isClosedOrHeld =
      win.state === 'closed' || cls.status === 'completed' || cls.held === true;
    const isOnline =
      cls.attendanceType === 'online' || cls.deliveryMode === 'virtual';
    const trackId = cls.trackId?.trim() || GENERAL_TRACK_ID;
    const trackTitle = resolveTrackTitle(trackId);

    for (const student of matchedStudents) {
      const key = `${cls.id}__${student.uid}`;
      const existing = recordLookup.get(key);
      if (!existing && !isClosedOrHeld) {
        continue;
      }
      if (!existing && !isStudentEligibleForClass(student, cls, nowMs)) {
        continue;
      }

      seenKeys.add(key);
      const status: 'present' | 'absent' = existing
        ? existing.status
        : 'absent';
      const excusedCorrection = Boolean(
        existing && existing.status === 'present' && existing.excusedCorrection
      );
      const verificationMethod: ReportDetailRow['verificationMethod'] = existing
        ? existing.verificationMethod ||
          (excusedCorrection
            ? 'teacher_excused'
            : status === 'present'
              ? isOnline
                ? 'online_code'
                : 'gps'
              : 'auto_absent')
        : 'pending_absent';
      const markedAt = existing
        ? existing.correctedAt || existing.markedAt || `${cls.scheduledDate}T${cls.endTime}:00+01:00`
        : `${cls.scheduledDate}T${cls.attendanceClosesAt || cls.endTime}:00+01:00`;

      if (searchQuery) {
        const hay = [
          student.fullName,
          student.studentId || '',
          student.academic?.departmentName || '',
          cls.title,
          trackTitle,
          cls.instructorName,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(searchQuery)) continue;
      }

      allEligibleEntries.push({
        id: existing?.id || key,
        classItem: cls,
        trackId,
        trackTitle,
        attendanceType: isOnline ? 'online' : 'physical',
        student,
        status,
        excusedCorrection,
        correctionReason: existing?.correctionReason,
        verificationMethod,
        markedAt,
        fromDatabase: Boolean(existing),
      });
    }
  }

  // Include any explicit attendance record whose student wasn't in approvedStudents
  // (e.g. later suspended) unless filtered out
  if (!rawFilters.departmentId || rawFilters.departmentId === 'ALL') {
    for (const rec of dedupedAttendance) {
      if (!matchedClassIds.has(rec.classId)) continue;
      if (
        rawFilters.studentUid &&
        rawFilters.studentUid !== 'ALL' &&
        rec.studentUid !== rawFilters.studentUid
      ) {
        continue;
      }
      const key = `${rec.classId}__${rec.studentUid}`;
      if (seenKeys.has(key)) continue;

      const cls = classById.get(rec.classId);
      if (!cls) continue;
      const studentObj: AnalyticsStudentInput = studentByUid.get(rec.studentUid) ?? {
        uid: rec.studentUid,
        fullName: rec.studentName || 'Student',
        studentId: rec.studentId || '—',
        accountStatus: 'APPROVED',
      };
      if (
        matchedStudentUids.size > 0 &&
        rawFilters.studentUid &&
        rawFilters.studentUid !== 'ALL' &&
        !matchedStudentUids.has(rec.studentUid)
      ) {
        continue;
      }
      const isOnline =
        cls.attendanceType === 'online' || cls.deliveryMode === 'virtual';
      const trackId = cls.trackId?.trim() || GENERAL_TRACK_ID;
      const trackTitle = resolveTrackTitle(trackId);
      const excusedCorrection = Boolean(
        rec.status === 'present' && rec.excusedCorrection
      );

      if (searchQuery) {
        const hay = [
          studentObj.fullName,
          studentObj.studentId || '',
          cls.title,
          trackTitle,
          cls.instructorName,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(searchQuery)) continue;
      }

      seenKeys.add(key);
      allEligibleEntries.push({
        id: rec.id,
        classItem: cls,
        trackId,
        trackTitle,
        attendanceType: isOnline ? 'online' : 'physical',
        student: studentObj,
        status: rec.status,
        excusedCorrection,
        correctionReason: rec.correctionReason,
        verificationMethod:
          rec.verificationMethod ||
          (excusedCorrection ? 'teacher_excused' : 'auto_absent'),
        markedAt: rec.correctedAt || rec.markedAt || `${cls.scheduledDate}T${cls.endTime}:00+01:00`,
        fromDatabase: true,
      });
    }
  }

  const filteredEntries = allEligibleEntries.filter((entry) =>
    matchesAttendanceStatusFilter(
      rawFilters.status,
      entry.status,
      entry.excusedCorrection
    )
  );

  // Overview stats always derive from accurate totals
  const heldClasses = matchedClasses.filter((cls) => {
    const win = getAttendanceWindowState(cls, nowMs);
    return (
      win.state === 'closed' || cls.status === 'completed' || cls.held === true
    );
  });

  const classesWithRecords = new Set(
    allEligibleEntries.filter((e) => e.fromDatabase).map((e) => e.classItem.id)
  );
  const attendanceSessionIds = new Set<string>([
    ...heldClasses.map((c) => c.id),
    ...classesWithRecords,
  ]);

  const presentTotal = allEligibleEntries.filter(
    (e) => e.status === 'present'
  ).length;
  const absentTotal = allEligibleEntries.filter(
    (e) => e.status === 'absent'
  ).length;
  const excusedTotal = allEligibleEntries.filter(
    (e) => e.excusedCorrection
  ).length;
  const dbRecordCount = allEligibleEntries.filter((e) => e.fromDatabase).length;

  const activeTeachersCount =
    scope === 'assigned' && effectiveTeacherUid
      ? 1
      : Math.max(
          params.teachers.filter((t) => t.active !== false).length,
          teacherOptionMap.size
        );

  const overview: ReportOverviewStats = {
    totalRegisteredStudents:
      rawFilters.departmentId && rawFilters.departmentId !== 'ALL'
        ? matchedStudents.length
        : params.students.length,
    approvedStudents: matchedStudents.length,
    totalTeachers: activeTeachersCount,
    totalClasses: matchedClasses.length,
    heldClasses: heldClasses.length,
    totalAttendanceSessions: attendanceSessionIds.size,
    totalAttendanceRecords: dbRecordCount,
    eligibleSessions: allEligibleEntries.length,
    presentCount: presentTotal,
    absentCount: absentTotal,
    excusedCount: excusedTotal,
    attendancePercentage: calculateRate(presentTotal, allEligibleEntries.length),
  };

  // Aggregations
  const classAgg = new Map<
    string,
    {
      cls: AnalyticsClassInput;
      present: number;
      absent: number;
      excused: number;
      eligible: number;
    }
  >();
  for (const cls of matchedClasses) {
    classAgg.set(cls.id, {
      cls,
      present: 0,
      absent: 0,
      excused: 0,
      eligible: 0,
    });
  }

  const subjectAgg = new Map<
    string,
    {
      trackId: string;
      trackTitle: string;
      classIds: Set<string>;
      sessionIds: Set<string>;
      latestClassDate: string;
      present: number;
      absent: number;
      excused: number;
      eligible: number;
    }
  >();
  for (const cls of matchedClasses) {
    const tid = cls.trackId?.trim() || GENERAL_TRACK_ID;
    const entry = subjectAgg.get(tid) ?? {
      trackId: tid,
      trackTitle: resolveTrackTitle(tid),
      classIds: new Set<string>(),
      sessionIds: new Set<string>(),
      latestClassDate: '',
      present: 0,
      absent: 0,
      excused: 0,
      eligible: 0,
    };
    entry.classIds.add(cls.id);
    if (cls.scheduledDate && cls.scheduledDate > entry.latestClassDate) {
      entry.latestClassDate = cls.scheduledDate;
    }
    if (attendanceSessionIds.has(cls.id)) {
      entry.sessionIds.add(cls.id);
    }
    subjectAgg.set(tid, entry);
  }

  const studentAgg = new Map<
    string,
    {
      student: AnalyticsStudentInput;
      latestActivityAt: string;
      present: number;
      absent: number;
      excused: number;
      eligible: number;
    }
  >();
  for (const student of matchedStudents) {
    studentAgg.set(student.uid, {
      student,
      latestActivityAt: student.createdAt || '',
      present: 0,
      absent: 0,
      excused: 0,
      eligible: 0,
    });
  }

  const teacherAgg = new Map<
    string,
    {
      instructorUid: string;
      instructorName: string;
      classIds: Set<string>;
      heldIds: Set<string>;
      latestClassDate: string;
      present: number;
      absent: number;
      excused: number;
      eligible: number;
    }
  >();
  for (const cls of matchedClasses) {
    const tid = cls.instructorUid || 'unknown';
    const entry = teacherAgg.get(tid) ?? {
      instructorUid: tid,
      instructorName: cls.instructorName || 'Instructor',
      classIds: new Set<string>(),
      heldIds: new Set<string>(),
      latestClassDate: '',
      present: 0,
      absent: 0,
      excused: 0,
      eligible: 0,
    };
    entry.classIds.add(cls.id);
    if (cls.scheduledDate && cls.scheduledDate > entry.latestClassDate) {
      entry.latestClassDate = cls.scheduledDate;
    }
    if (attendanceSessionIds.has(cls.id)) {
      entry.heldIds.add(cls.id);
    }
    teacherAgg.set(tid, entry);
  }

  const deptAgg = new Map<
    string,
    {
      departmentId: string;
      departmentName: string;
      collegeCode: string;
      studentUids: Set<string>;
      latestActivityAt: string;
      present: number;
      absent: number;
      excused: number;
      eligible: number;
    }
  >();
  for (const student of matchedStudents) {
    const deptId = student.academic?.departmentId || 'unassigned';
    const deptName = student.academic?.departmentName || 'Unassigned Department';
    const collegeCode = student.academic?.collegeCode || '—';
    const entry = deptAgg.get(deptId) ?? {
      departmentId: deptId,
      departmentName: deptName,
      collegeCode,
      studentUids: new Set<string>(),
      latestActivityAt: student.createdAt || '',
      present: 0,
      absent: 0,
      excused: 0,
      eligible: 0,
    };
    entry.studentUids.add(student.uid);
    if (student.createdAt && student.createdAt > entry.latestActivityAt) {
      entry.latestActivityAt = student.createdAt;
    }
    deptAgg.set(deptId, entry);
  }

  const monthAgg = new Map<
    string,
    {
      key: string;
      label: string;
      classIds: Set<string>;
      present: number;
      absent: number;
      excused: number;
      eligible: number;
    }
  >();
  const weekAgg = new Map<
    string,
    {
      key: string;
      label: string;
      classIds: Set<string>;
      present: number;
      absent: number;
      excused: number;
      eligible: number;
    }
  >();
  const dayAgg = new Map<
    string,
    {
      key: string;
      label: string;
      classIds: Set<string>;
      present: number;
      absent: number;
      excused: number;
      eligible: number;
    }
  >();

  for (const cls of matchedClasses) {
    if (!cls.scheduledDate) continue;
    const monthKey = cls.scheduledDate.slice(0, 7);
    const mEntry = monthAgg.get(monthKey) ?? {
      key: monthKey,
      label: formatMonthLabel(monthKey),
      classIds: new Set<string>(),
      present: 0,
      absent: 0,
      excused: 0,
      eligible: 0,
    };
    mEntry.classIds.add(cls.id);
    monthAgg.set(monthKey, mEntry);

    const weekKey = getWeekStartIso(cls.scheduledDate);
    const wEntry = weekAgg.get(weekKey) ?? {
      key: weekKey,
      label: `Week of ${formatLagosDateDisplay(weekKey)}`,
      classIds: new Set<string>(),
      present: 0,
      absent: 0,
      excused: 0,
      eligible: 0,
    };
    wEntry.classIds.add(cls.id);
    weekAgg.set(weekKey, wEntry);

    const dEntry = dayAgg.get(cls.scheduledDate) ?? {
      key: cls.scheduledDate,
      label: formatLagosDateDisplay(cls.scheduledDate),
      classIds: new Set<string>(),
      present: 0,
      absent: 0,
      excused: 0,
      eligible: 0,
    };
    dEntry.classIds.add(cls.id);
    dayAgg.set(cls.scheduledDate, dEntry);
  }

  for (const entry of allEligibleEntries) {
    const isPresent = entry.status === 'present';
    const isAbsent = entry.status === 'absent';
    const isExcused = entry.excusedCorrection;

    const cAgg = classAgg.get(entry.classItem.id);
    if (cAgg) {
      cAgg.eligible += 1;
      if (isPresent) cAgg.present += 1;
      if (isAbsent) cAgg.absent += 1;
      if (isExcused) cAgg.excused += 1;
    }

    const sAgg = subjectAgg.get(entry.trackId);
    if (sAgg) {
      sAgg.eligible += 1;
      if (isPresent) sAgg.present += 1;
      if (isAbsent) sAgg.absent += 1;
      if (isExcused) sAgg.excused += 1;
    }

    const stAgg = studentAgg.get(entry.student.uid) ?? {
      student: entry.student,
      latestActivityAt: entry.student.createdAt || '',
      present: 0,
      absent: 0,
      excused: 0,
      eligible: 0,
    };
    stAgg.eligible += 1;
    if (isPresent) stAgg.present += 1;
    if (isAbsent) stAgg.absent += 1;
    if (isExcused) stAgg.excused += 1;
    if (entry.markedAt && entry.markedAt > stAgg.latestActivityAt) {
      stAgg.latestActivityAt = entry.markedAt;
    }
    studentAgg.set(entry.student.uid, stAgg);

    const tAgg = teacherAgg.get(entry.classItem.instructorUid || 'unknown');
    if (tAgg) {
      tAgg.eligible += 1;
      if (isPresent) tAgg.present += 1;
      if (isAbsent) tAgg.absent += 1;
      if (isExcused) tAgg.excused += 1;
    }

    const deptId = entry.student.academic?.departmentId || 'unassigned';
    const dpAgg = deptAgg.get(deptId);
    if (dpAgg) {
      dpAgg.eligible += 1;
      if (isPresent) dpAgg.present += 1;
      if (isAbsent) dpAgg.absent += 1;
      if (isExcused) dpAgg.excused += 1;
      if (entry.markedAt && entry.markedAt > dpAgg.latestActivityAt) {
        dpAgg.latestActivityAt = entry.markedAt;
      }
    }

    const dateStr = entry.classItem.scheduledDate;
    if (dateStr) {
      const mAgg = monthAgg.get(dateStr.slice(0, 7));
      if (mAgg) {
        mAgg.eligible += 1;
        if (isPresent) mAgg.present += 1;
        if (isAbsent) mAgg.absent += 1;
        if (isExcused) mAgg.excused += 1;
      }

      const wAgg = weekAgg.get(getWeekStartIso(dateStr));
      if (wAgg) {
        wAgg.eligible += 1;
        if (isPresent) wAgg.present += 1;
        if (isAbsent) wAgg.absent += 1;
        if (isExcused) wAgg.excused += 1;
      }

      const dAgg = dayAgg.get(dateStr);
      if (dAgg) {
        dAgg.eligible += 1;
        if (isPresent) dAgg.present += 1;
        if (isAbsent) dAgg.absent += 1;
        if (isExcused) dAgg.excused += 1;
      }
    }
  }

  const bySubject: SubjectAttendanceSummary[] = Array.from(subjectAgg.values())
    .sort(
      (a, b) =>
        b.latestClassDate.localeCompare(a.latestClassDate) ||
        b.eligible - a.eligible
    )
    .map((item) => ({
      trackId: item.trackId,
      trackTitle: item.trackTitle,
      classCount: item.classIds.size,
      sessionCount: item.sessionIds.size,
      present: item.present,
      absent: item.absent,
      excused: item.excused,
      eligible: item.eligible,
      rate: calculateRate(item.present, item.eligible),
    }));

  const byClass: ClassAttendanceSummary[] = Array.from(classAgg.values())
    .map((item) => {
      const win = getAttendanceWindowState(item.cls, nowMs);
      const isOnline =
        item.cls.attendanceType === 'online' ||
        item.cls.deliveryMode === 'virtual';
      const trackId = item.cls.trackId?.trim() || GENERAL_TRACK_ID;
      return {
        classId: item.cls.id,
        title: item.cls.title,
        scheduledDate: item.cls.scheduledDate,
        startTime: item.cls.startTime,
        endTime: item.cls.endTime,
        attendanceType: isOnline ? ('online' as const) : ('physical' as const),
        trackId,
        trackTitle: resolveTrackTitle(trackId),
        instructorUid: item.cls.instructorUid,
        instructorName: item.cls.instructorName || 'Instructor',
        windowState: win.state,
        present: item.present,
        absent: item.absent,
        excused: item.excused,
        eligible: item.eligible,
        rate: calculateRate(item.present, item.eligible),
      };
    })
    .sort((a, b) =>
      `${b.scheduledDate}T${b.startTime}`.localeCompare(
        `${a.scheduledDate}T${a.startTime}`
      )
    );

  const byStudentWithActivity = Array.from(studentAgg.values())
    .map((item) => {
      const rate = calculateRate(item.present, item.eligible);
      const lowAttendance = item.eligible > 0 && rate < 75;
      const frequentAbsences = item.absent >= 2 || (item.eligible >= 3 && rate < 60);
      return {
        latestActivityAt: item.latestActivityAt || item.student.createdAt || '',
        row: {
          uid: item.student.uid,
          fullName: item.student.fullName,
          studentId: item.student.studentId || '—',
          collegeCode: item.student.academic?.collegeCode || '—',
          departmentId: item.student.academic?.departmentId || 'unassigned',
          departmentName:
            item.student.academic?.departmentName || 'Unassigned Department',
          programmeName: item.student.academic?.programmeName || '—',
          present: item.present,
          absent: item.absent,
          excused: item.excused,
          eligible: item.eligible,
          rate,
          lowAttendance,
          frequentAbsences,
        } satisfies StudentAttendanceSummary,
      };
    })
    .filter(({ row }) => {
      if (rawFilters.status === 'present') return row.present > 0;
      if (rawFilters.status === 'absent') return row.absent > 0;
      if (rawFilters.status === 'excused') return row.excused > 0;
      return true;
    })
    .filter(({ row }) => {
      if (!searchQuery) return true;
      return [
        row.fullName,
        row.studentId,
        row.departmentName,
        row.programmeName,
      ]
        .join(' ')
        .toLowerCase()
        .includes(searchQuery);
    })
    .sort((a, b) => {
      const tsA = Date.parse(a.latestActivityAt) || 0;
      const tsB = Date.parse(b.latestActivityAt) || 0;
      if (tsB !== tsA) return tsB - tsA;
      return (
        b.latestActivityAt.localeCompare(a.latestActivityAt) ||
        a.row.fullName.localeCompare(b.row.fullName)
      );
    });

  const byStudent: StudentAttendanceSummary[] = byStudentWithActivity.map(
    (entry) => entry.row
  );

  const distribution: AttendanceDistributionStats = {
    totalTrackedStudents: 0,
    excellent90Plus: 0,
    good75To89: 0,
    fair50To74: 0,
    lowBelow50: 0,
    frequentAbsenceStudents: 0,
  };
  for (const row of byStudent) {
    if (row.frequentAbsences) {
      distribution.frequentAbsenceStudents += 1;
    }
    if (row.eligible === 0) continue;
    distribution.totalTrackedStudents += 1;
    if (row.rate >= 90) distribution.excellent90Plus += 1;
    else if (row.rate >= 75) distribution.good75To89 += 1;
    else if (row.rate >= 50) distribution.fair50To74 += 1;
    else distribution.lowBelow50 += 1;
  }

  const byTeacher: TeacherAttendanceSummary[] = Array.from(teacherAgg.values())
    .sort(
      (a, b) =>
        b.latestClassDate.localeCompare(a.latestClassDate) ||
        b.classIds.size - a.classIds.size
    )
    .map((item) => ({
      instructorUid: item.instructorUid,
      instructorName: item.instructorName,
      classCount: item.classIds.size,
      heldCount: item.heldIds.size,
      present: item.present,
      absent: item.absent,
      excused: item.excused,
      eligible: item.eligible,
      rate: calculateRate(item.present, item.eligible),
    }));

  const byDepartment: DepartmentAttendanceSummary[] = Array.from(
    deptAgg.values()
  )
    .sort((a, b) => {
      const tsA = Date.parse(a.latestActivityAt) || 0;
      const tsB = Date.parse(b.latestActivityAt) || 0;
      if (tsB !== tsA) return tsB - tsA;
      return b.studentUids.size - a.studentUids.size;
    })
    .map((item) => ({
      departmentId: item.departmentId,
      departmentName: item.departmentName,
      collegeCode: item.collegeCode,
      studentCount: item.studentUids.size,
      present: item.present,
      absent: item.absent,
      excused: item.excused,
      eligible: item.eligible,
      rate: calculateRate(item.present, item.eligible),
    }));

  const toTrendList = (
    map: Map<
      string,
      {
        key: string;
        label: string;
        classIds: Set<string>;
        present: number;
        absent: number;
        excused: number;
        eligible: number;
      }
    >,
    ascending = false
  ): PeriodAttendanceTrend[] =>
    Array.from(map.values())
      .map((item) => ({
        key: item.key,
        label: item.label,
        classCount: item.classIds.size,
        present: item.present,
        absent: item.absent,
        excused: item.excused,
        eligible: item.eligible,
        rate: calculateRate(item.present, item.eligible),
      }))
      .sort((a, b) =>
        ascending ? a.key.localeCompare(b.key) : b.key.localeCompare(a.key)
      );

  const monthlyTrends = toTrendList(monthAgg, false);
  const weeklyTrends = toTrendList(weekAgg, false);
  const dailyTrends = toTrendList(dayAgg, false);

  const records: ReportDetailRow[] = filteredEntries
    .map((entry) => ({
      id: entry.id,
      classId: entry.classItem.id,
      classTitle: entry.classItem.title,
      classDate: entry.classItem.scheduledDate,
      trackId: entry.trackId,
      trackTitle: entry.trackTitle,
      instructorUid: entry.classItem.instructorUid,
      instructorName: entry.classItem.instructorName || 'Instructor',
      attendanceType: entry.attendanceType,
      studentUid: entry.student.uid,
      studentName: entry.student.fullName,
      studentId: entry.student.studentId || '—',
      departmentId: entry.student.academic?.departmentId || 'unassigned',
      departmentName:
        entry.student.academic?.departmentName || 'Unassigned Department',
      status: entry.status,
      excusedCorrection: entry.excusedCorrection,
      ...(entry.correctionReason
        ? { correctionReason: entry.correctionReason }
        : {}),
      verificationMethod: entry.verificationMethod,
      markedAt: entry.markedAt,
    }))
    .sort((a, b) => {
      const tsA = Date.parse(a.markedAt || '') || 0;
      const tsB = Date.parse(b.markedAt || '') || 0;
      if (tsB !== tsA) return tsB - tsA;
      return (
        b.classDate.localeCompare(a.classDate) ||
        b.markedAt.localeCompare(a.markedAt)
      );
    });

  return {
    generatedAt: new Date(nowMs).toISOString(),
    scope,
    appliedFilters: normalizedFilters,
    overview,
    distribution,
    bySubject,
    byClass,
    byStudent,
    byTeacher,
    byDepartment,
    monthlyTrends,
    weeklyTrends,
    dailyTrends,
    records,
    filterOptions,
  };
}

export function buildStudentPersonalReport(params: {
  student: AnalyticsStudentInput;
  classes: AnalyticsClassInput[];
  attendance: AnalyticsAttendanceInput[];
  filters?: Pick<
    ReportFilters,
    'startDate' | 'endDate' | 'trackId' | 'status' | 'period' | 'searchQuery'
  >;
  nowMs?: number;
}): AttendanceReportPayload {
  const safeStudentRecords = params.attendance.filter(
    (r) => r.studentUid === params.student.uid
  );
  return buildAttendanceReport({
    students: [params.student],
    teachers: [],
    classes: params.classes,
    attendance: safeStudentRecords,
    filters: {
      ...params.filters,
      studentUid: params.student.uid,
      scope: 'all',
    },
    nowMs: params.nowMs,
  });
}
