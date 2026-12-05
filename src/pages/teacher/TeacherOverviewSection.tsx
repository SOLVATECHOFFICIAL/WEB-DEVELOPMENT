import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Calendar,
  CheckSquare,
  ClipboardList,
  Megaphone,
  UserCheck,
} from 'lucide-react';
import {
  EmptyState,
  SectionCard,
  StatCard,
  StatGrid,
  StatusBadge,
} from '../../components/ui';
import { deduplicateAttendanceRecords } from '../../../shared/attendance';
import { buildAttendanceReport } from '../../../shared/attendanceAnalytics';
import { classifyClasses } from '../../services/studentService';
import { useTrustedNow } from '../../hooks/useTrustedNow';
import { formatLagosDateDisplay } from '../../../shared/classSchedule';
import { useAuth } from '../../context/authContext';
import { getClassCardVisualTheme } from '../../utils/classCardTheme';
import type {
  AnnouncementRecord,
  ApplicationSettings,
  AttendanceRecord,
  AuditLogRecord,
  ClassRecord,
  StudentProfile,
} from '../../types/programme';
import {
  describeAuditTarget,
  formatAuditActionLabel,
  formatTeacherDateTime,
} from '../../utils/auditFormatting';

interface TeacherOverviewSectionProps {
  profiles: StudentProfile[];
  classes: ClassRecord[];
  attendance: AttendanceRecord[];
  announcements: AnnouncementRecord[];
  auditLogs: AuditLogRecord[];
  settings: ApplicationSettings | null;
  teacherSeatsFull: boolean;
  teacherCount?: number;
  loading: boolean;
}

export function TeacherOverviewSection({
  profiles,
  classes,
  attendance,
  announcements,
  auditLogs,
  settings,
  teacherSeatsFull,
  teacherCount = 1,
  loading,
}: TeacherOverviewSectionProps) {
  const { canManageTeachers } = useAuth();
  const approvedCount = useMemo(
    () => profiles.filter((item) => item.accountStatus === 'APPROVED').length,
    [profiles]
  );

  const awaitingApproval = useMemo(
    () => profiles.filter((item) => item.accountStatus === 'AWAITING_APPROVAL'),
    [profiles]
  );

  const trustedNowMs = useTrustedNow();

  const { upcoming, todayClasses } = useMemo(
    () => classifyClasses(classes, trustedNowMs),
    [classes, trustedNowMs]
  );

  const upcomingAfterToday = useMemo(() => {
    const todayIds = new Set(todayClasses.map((item) => item.id));
    return upcoming.filter((item) => !todayIds.has(item.id));
  }, [upcoming, todayClasses]);

  const attendanceStats = useMemo(() => {
    const cancelledIds = new Set(
      classes.filter((c) => c.status === 'cancelled').map((c) => c.id)
    );
    const valid = deduplicateAttendanceRecords(attendance).filter(
      (r) => !cancelledIds.has(r.classId)
    );
    const present = valid.filter((r) => r.status === 'present').length;
    const absent = valid.filter((r) => r.status === 'absent').length;
    const excused = valid.filter(
      (r) => r.status === 'present' && r.excusedCorrection === true
    ).length;
    const total = present + absent;
    const rate = total > 0 ? Math.round((present / total) * 100) : 0;
    return { present, absent, excused, total, rate };
  }, [attendance, classes]);

  const institutionOverview = useMemo(
    () =>
      buildAttendanceReport({
        students: profiles,
        teachers: Array.from({ length: Math.max(1, teacherCount) }).map(
          (_, idx) => ({
            uid: `teacher_${idx + 1}`,
            displayName: `Instructor ${idx + 1}`,
            active: true,
          })
        ),
        classes,
        attendance,
        nowMs: trustedNowMs,
      }).overview,
    [profiles, teacherCount, classes, attendance, trustedNowMs]
  );

  const profileLookup = useMemo(() => {
    const map = new Map<string, StudentProfile>();
    for (const item of profiles) {
      map.set(item.uid, item);
    }
    return map;
  }, [profiles]);

  const recentAnnouncements = useMemo(
    () => announcements.slice(0, 3),
    [announcements]
  );

  const recentLogs = useMemo(() => auditLogs.slice(0, 6), [auditLogs]);

  const teacherSignupEnabled = Boolean(settings?.teacherSignupEnabled);

  return (
    <div className="space-y-6">
      {canManageTeachers && !loading && teacherSignupEnabled && !teacherSeatsFull ? (
        <div className="flex flex-col gap-3 rounded-xl border border-blue-200 bg-[#EFF6FF] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs leading-relaxed text-[#1E40AF]">
            <p className="font-semibold text-[#102A43]">
              Instructor onboarding is currently enabled
            </p>
            <p className="mt-0.5">
              Disable Instructor Onboarding Access in Settings once pre-authorized setup is complete.
            </p>
          </div>
          <Link
            to="/teacher/settings"
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] whitespace-nowrap"
          >
            Manage in Settings
          </Link>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <SectionCard
            title="Today & Upcoming Classes"
            description="Scheduled sessions across the shared WEBDEV timetable."
            action={
              <Link
                to="/teacher/classes"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#172033] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
              >
                <span>Manage Classes</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            }
          >
            {loading ? (
              <div className="space-y-2.5">
                <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
                <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
              </div>
            ) : upcoming.length === 0 ? (
              <EmptyState
                icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
                title="No upcoming classes"
                description="Create a class schedule to notify approved students."
              />
            ) : (
              <div className="space-y-2.5">
                {upcoming.slice(0, 4).map((item) => {
                  const modeLabel =
                    item.attendanceType === 'online' ||
                    item.deliveryMode === 'virtual'
                      ? 'Online'
                      : 'Physical';
                  const theme = getClassCardVisualTheme(
                    item,
                    undefined,
                    trustedNowMs
                  );

                  return (
                    <div
                      key={item.id}
                      className={`flex overflow-hidden rounded-xl transition-all ${theme.cardClassName}`}
                    >
                      <div
                        className={`w-2 shrink-0 ${theme.sidebarClassName}`}
                        aria-hidden="true"
                      />
                      <div className="flex min-w-0 flex-1 flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <p className="font-display text-sm font-bold text-white drop-shadow-xs truncate">
                            {item.title}
                          </p>
                          <p className={`mt-0.5 text-xs font-medium tabular-nums ${theme.accentTextClassName}`}>
                            {formatLagosDateDisplay(item.scheduledDate)} · {item.startTime}–
                            {item.endTime} WAT · {modeLabel}
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="inline-flex items-center rounded-md bg-white/95 px-2.5 py-1 text-xs font-bold text-[#102A43] shadow-xs">
                            {theme.statusLabel}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="Applications Awaiting Review"
            description="Verified student applications ready for teacher approval."
            action={
              <Link
                to="/teacher/participants"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
              >
                <span>Participants</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            }
          >
            {loading ? (
              <div className="space-y-2.5">
                <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
                <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
              </div>
            ) : awaitingApproval.length === 0 ? (
              <p className="text-sm text-[#64748B]">
                No verified applications waiting for review.
              </p>
            ) : (
              <div className="divide-y divide-[#E2E8F0] rounded-lg border border-[#E2E8F0]">
                {awaitingApproval.slice(0, 4).map((student) => (
                  <div
                    key={student.uid}
                    className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#172033] truncate">
                        {student.fullName}
                      </p>
                      <p className="text-xs text-[#64748B] truncate">
                        {student.email} · {student.academic?.collegeCode ?? '—'} ·{' '}
                        {student.academic?.programmeName ?? '—'}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <StatusBadge label="Awaiting Review" tone="info" />
                      <Link
                        to="/teacher/participants"
                        className="text-xs font-medium text-[#2563EB] hover:underline whitespace-nowrap"
                      >
                        Review
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>

        <div className="space-y-6 lg:col-span-5">
          <SectionCard
            title="Recent Announcements"
            description="Latest shared drafts and published notices."
            action={
              <Link
                to="/teacher/announcements"
                className="text-xs font-medium text-[#2563EB] hover:underline whitespace-nowrap"
              >
                Manage
              </Link>
            }
          >
            {loading ? (
              <div className="space-y-2.5">
                <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
                <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
              </div>
            ) : recentAnnouncements.length === 0 ? (
              <EmptyState
                icon={<Megaphone className="h-5 w-5" aria-hidden="true" />}
                title="No announcements yet"
                description="Publish notices to reach approved students."
              />
            ) : (
              <div className="divide-y divide-[#E2E8F0]">
                {recentAnnouncements.map((item) => (
                  <div key={item.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-medium text-[#172033]">
                        {item.title}
                      </p>
                      <StatusBadge
                        label={item.published ? 'Published' : 'Draft'}
                        tone={item.published ? 'success' : 'neutral'}
                      />
                    </div>
                    <p className="mt-1 text-xs text-[#64748B] tabular-nums">
                      {item.authorName} ·{' '}
                      {formatTeacherDateTime(item.publishedAt || item.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="Recent Activity"
            description="Verified administrative audit log."
            action={
              <Link
                to="/teacher/participants"
                className="text-xs font-medium text-[#2563EB] hover:underline whitespace-nowrap"
              >
                View Log
              </Link>
            }
          >
            {loading ? (
              <div className="space-y-2.5">
                <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
                <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
                <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
              </div>
            ) : recentLogs.length === 0 ? (
              <p className="text-sm text-[#64748B]">
                No administrative activity recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-[#E2E8F0]">
                {recentLogs.map((log) => (
                  <div key={log.id} className="py-2.5 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#172033]">
                        {formatAuditActionLabel(log.action)}
                      </p>
                      <span className="text-[11px] text-[#64748B] whitespace-nowrap tabular-nums">
                        {formatTeacherDateTime(log.timestamp)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#64748B] truncate">
                      {describeAuditTarget(log, profileLookup)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      </div>

      <StatGrid columns={4}>
        <StatCard
          label="Approved Students"
          value={approvedCount}
          helper={`${profiles.length} total applications`}
          tone="success"
          icon={<UserCheck className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Awaiting Review"
          value={awaitingApproval.length}
          helper="Verified and ready"
          tone="primary"
          icon={<ClipboardList className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Today's Classes"
          value={todayClasses.length}
          helper={`${upcomingAfterToday.length} upcoming later`}
          icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Attendance Summary"
          value={
            institutionOverview.eligibleSessions > 0
              ? `${institutionOverview.attendancePercentage}%`
              : attendanceStats.total > 0
                ? `${attendanceStats.rate}%`
                : '—'
          }
          helper={
            institutionOverview.eligibleSessions > 0
              ? `${institutionOverview.presentCount} present · ${institutionOverview.absentCount} absent · ${institutionOverview.excusedCount} excused`
              : 'No attendance records yet'
          }
          icon={<CheckSquare className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
      </StatGrid>

      <SectionCard
        title="Institution & Attendance Statistics"
        description={
          canManageTeachers
            ? 'Live summary across registered participants, instructors, classes, and attendance records.'
            : 'Live summary across registered participants, classes, and attendance records.'
        }
        action={
          <Link
            to="/teacher/reports"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#2563EB] hover:bg-[#EFF6FF] whitespace-nowrap shrink-0"
          >
            <span>Open Full Reports</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        }
      >
        <div
          className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${
            canManageTeachers ? 'lg:grid-cols-6' : 'lg:grid-cols-5'
          }`}
        >
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
            <p className="text-[11px] font-medium text-[#64748B]">
              Registered Students
            </p>
            <p className="mt-1 font-display text-lg font-bold text-[#102A43] tabular-nums">
              {institutionOverview.totalRegisteredStudents}
            </p>
            <p className="text-[11px] text-[#64748B] tabular-nums">
              {institutionOverview.approvedStudents} approved
            </p>
          </div>
          {canManageTeachers ? (
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <p className="text-[11px] font-medium text-[#64748B]">
                Registered Instructors
              </p>
              <p className="mt-1 font-display text-lg font-bold text-[#102A43] tabular-nums">
                {Math.max(teacherCount, institutionOverview.totalTeachers)}
              </p>
              <p className="text-[11px] text-[#64748B]">Authorized admins</p>
            </div>
          ) : null}
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
            <p className="text-[11px] font-medium text-[#64748B]">
              Total Classes
            </p>
            <p className="mt-1 font-display text-lg font-bold text-[#102A43] tabular-nums">
              {institutionOverview.totalClasses}
            </p>
            <p className="text-[11px] text-[#64748B] tabular-nums">
              {institutionOverview.totalAttendanceSessions} sessions
            </p>
          </div>
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
            <p className="text-[11px] font-medium text-[#64748B]">
              Attendance Records
            </p>
            <p className="mt-1 font-display text-lg font-bold text-[#102A43] tabular-nums">
              {institutionOverview.totalAttendanceRecords}
            </p>
            <p className="text-[11px] text-[#64748B] tabular-nums">
              {institutionOverview.eligibleSessions} eligible slots
            </p>
          </div>
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
            <p className="text-[11px] font-medium text-[#64748B]">
              Present / Excused
            </p>
            <p className="mt-1 font-display text-lg font-bold text-[#16A34A] tabular-nums">
              {institutionOverview.presentCount}
            </p>
            <p className="text-[11px] text-[#64748B] tabular-nums">
              {institutionOverview.excusedCount} excused tags
            </p>
          </div>
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
            <p className="text-[11px] font-medium text-[#64748B]">
              Absent Records
            </p>
            <p className="mt-1 font-display text-lg font-bold text-[#DC2626] tabular-nums">
              {institutionOverview.absentCount}
            </p>
            <p className="text-[11px] text-[#64748B] tabular-nums">
              {institutionOverview.eligibleSessions > 0
                ? `${institutionOverview.attendancePercentage}% rate`
                : 'No closed classes'}
            </p>
          </div>
        </div>
      </SectionCard>
    </div>
  );
}
