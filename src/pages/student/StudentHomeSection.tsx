import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  Calendar,
  CheckSquare,
  Clock,
  Megaphone,
  Pin,
  Radio,
} from 'lucide-react';
import {
  Button,
  EmptyState,
  Modal,
  SectionCard,
  StatCard,
  StatGrid,
  StatusBadge,
} from '../../components/ui';
import {
  formatUnreadCount,
  markNotificationAsRead,
  resolveSafeNotificationRoute,
} from '../../services/notificationService';
import {
  calculateAttendanceSummary,
  classifyClasses,
} from '../../services/studentService';
import { useTrustedNow } from '../../hooks/useTrustedNow';
import { deduplicateAttendanceRecords } from '../../../shared/attendance';
import { formatLagosDateDisplay } from '../../../shared/classSchedule';
import { getClassCardVisualTheme } from '../../utils/classCardTheme';
import type {
  AnnouncementRecord,
  AttendanceRecord,
  ClassRecord,
  LiveClassState,
  NotificationRecord,
  StudentAccountStatus,
  StudentProfile,
} from '../../types/programme';

interface StudentHomeSectionProps {
  profile: StudentProfile | null;
  studentId?: string;
  accountStatus?: StudentAccountStatus | null;
  emailVerified?: boolean;
  classes: ClassRecord[];
  attendance: AttendanceRecord[];
  announcements: AnnouncementRecord[];
  notifications: NotificationRecord[];
  liveClass: LiveClassState | null;
}

function formatShortDate(dateValue?: string): string {
  if (!dateValue) return '—';
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) return dateValue;
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatAttendanceType(item: ClassRecord): string {
  if (item.attendanceType === 'online' || item.deliveryMode === 'virtual') {
    return 'Online';
  }
  return 'Physical';
}

export function StudentHomeSection({
  profile,
  studentId,
  accountStatus,
  emailVerified = true,
  classes,
  attendance,
  announcements,
  notifications,
  liveClass,
}: StudentHomeSectionProps) {
  const navigate = useNavigate();
  const [selectedAnnouncement, setSelectedAnnouncement] =
    useState<AnnouncementRecord | null>(null);
  const trustedNowMs = useTrustedNow();
  const firstName = profile?.firstName?.trim() || 'Student';
  const assignedId = profile?.studentId || studentId || 'Assigned on approval';
  const resolvedStatus = !emailVerified
    ? 'EMAIL_VERIFICATION_PENDING'
    : (accountStatus ?? profile?.accountStatus ?? 'APPROVED');
  const statusBadge =
    resolvedStatus === 'APPROVED'
      ? { label: 'Approved & Active', tone: 'success' as const }
      : resolvedStatus === 'EMAIL_VERIFICATION_PENDING'
        ? { label: 'Verify Email', tone: 'warning' as const }
        : resolvedStatus === 'AWAITING_APPROVAL'
          ? { label: 'Awaiting Approval', tone: 'info' as const }
          : resolvedStatus === 'REJECTED'
            ? { label: 'Not Approved', tone: 'danger' as const }
            : { label: 'Suspended', tone: 'danger' as const };
  const { upcoming, todayClasses } = classifyClasses(classes, trustedNowMs);
  const attendanceByClassId = new Map<string, AttendanceRecord>();
  for (const record of deduplicateAttendanceRecords(attendance)) {
    attendanceByClassId.set(record.classId, record);
  }
  const featuredClasses = (() => {
    const map = new Map<string, ClassRecord>();
    for (const item of [...todayClasses, ...upcoming]) {
      if (item.status !== 'cancelled' && !map.has(item.id)) {
        map.set(item.id, item);
      }
    }
    return Array.from(map.values()).slice(0, 6);
  })();
  const attendanceSummary = calculateAttendanceSummary(
    attendance,
    classes,
    profile,
    trustedNowMs
  );
  const unreadCount = notifications.filter((n) => !n.read).length;

  const isRecentNotice = (item: AnnouncementRecord) => {
    const raw = item.publishedAt || item.createdAt;
    if (!raw) return false;
    const ms = Date.parse(raw);
    return !Number.isNaN(ms) && trustedNowMs - ms <= 48 * 60 * 60 * 1000;
  };

  const handleOpenRecentNotification = (note: NotificationRecord) => {
    const safeRoute =
      resolveSafeNotificationRoute('STUDENT', note.actionRoute) ||
      '/student/notifications';
    if (!note.read) {
      void markNotificationAsRead(note.id).catch(() => undefined);
    }
    navigate(safeRoute);
  };

  return (
    <div className="space-y-6">
      {/* Welcome & Student Identity Summary */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#2563EB]">
              WEBDEV Skill Acquisition Programme
            </p>
            <h2 className="font-display text-xl font-bold tracking-tight text-[#102A43] sm:text-2xl">
              Welcome back, {firstName}
            </h2>
            <p className="text-sm text-[#64748B]">
              {profile?.academic
                ? `${profile.academic.collegeCode} · ${profile.academic.departmentName} · ${profile.academic.programmeName}`
                : 'Your WEBDEV participant dashboard.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <StatusBadge label={statusBadge.label} tone={statusBadge.tone} />
            <span className="inline-flex items-center rounded-md border border-[#DBEAFE] bg-[#EFF6FF] px-2.5 py-1 font-mono text-xs font-semibold text-[#102A43] tabular-nums">
              {assignedId}
            </span>
          </div>
        </div>

        {liveClass && liveClass.status !== 'ended' ? (
          <div className="mt-4 flex flex-col gap-2 rounded-lg border border-blue-200 bg-[#EFF6FF] px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-[#102A43]">
              <Radio className="h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
              <span>
                <span className="font-semibold">Live Class Update:</span>{' '}
                {liveClass.title} ({liveClass.status}) · {liveClass.instructorName}
              </span>
            </div>
            <Link
              to="/student/classes"
              className="font-medium text-[#2563EB] hover:underline shrink-0"
            >
              View in My Classes
            </Link>
          </div>
        ) : null}
      </div>

      {/* Today's & Upcoming Classes FIRST at Top */}
      <SectionCard
        title="Today's & Upcoming Classes"
        description={
          todayClasses.length > 0
            ? `${todayClasses.length} session${todayClasses.length === 1 ? '' : 's'} scheduled today.`
            : 'Live, upcoming, and recent programme sessions.'
        }
        action={
          <div className="flex items-center gap-3">
            <Link
              to="/student/attendance"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#16A34A] hover:underline"
            >
              <span>Mark Attendance</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <Link
              to="/student/classes"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline"
            >
              <span>All Classes</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        }
      >
        {featuredClasses.length === 0 ? (
          <EmptyState
            icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
            title="No upcoming classes"
            description="Scheduled classes will appear here."
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {featuredClasses.map((cls) => {
              const rec = attendanceByClassId.get(cls.id);
              const theme = getClassCardVisualTheme(cls, rec, trustedNowMs);
              return (
                <Link
                  key={cls.id}
                  to={theme.windowOpen && !rec ? '/student/attendance' : '/student/classes'}
                  className={`group flex overflow-hidden rounded-xl transition-all hover:shadow-md ${theme.cardClassName}`}
                >
                  <div
                    className={`w-2 shrink-0 ${theme.sidebarClassName}`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1 space-y-2 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-display text-sm font-bold text-white drop-shadow-xs group-hover:underline">
                          {cls.title}
                        </p>
                        <p className={`text-[11px] font-semibold ${theme.accentTextClassName}`}>
                          {cls.subName ? `${cls.subName} · ` : ''}
                          {formatAttendanceType(cls)} · {cls.instructorName}
                        </p>
                      </div>
                      <span className="inline-flex items-center rounded-md bg-white/95 px-2 py-0.5 text-[11px] font-bold text-[#102A43] shadow-xs shrink-0">
                        {theme.statusLabel}
                      </span>
                    </div>
                    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums ${theme.accentTextClassName}`}>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{formatLagosDateDisplay(cls.scheduledDate)}</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {cls.startTime}–{cls.endTime} WAT
                        </span>
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </SectionCard>

      {/* Statistics & Attendance Overview BELOW Classes */}
      <StatGrid columns={4}>
        <StatCard
          label="Student ID"
          value={assignedId}
          helper={profile?.academic?.collegeCode ?? 'WEBDEV Participant'}
          tone="primary"
          icon={<BadgeCheck className="h-5 w-5" aria-hidden="true" />}
        />
        <StatCard
          label="Attendance Rate"
          value={`${attendanceSummary.percentage}%`}
          helper={`${attendanceSummary.presentCount} present / ${attendanceSummary.heldClassesCount} held`}
          tone="success"
          icon={<CheckSquare className="h-5 w-5" aria-hidden="true" />}
        />
        <StatCard
          label="Today's Classes"
          value={todayClasses.length}
          helper={
            todayClasses.length > 0
              ? todayClasses[0].title
              : 'No session scheduled today'
          }
          icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
        />
        <StatCard
          label="Unread Notifications"
          value={formatUnreadCount(unreadCount)}
          helper={`${notifications.length} total alerts`}
          tone={unreadCount > 0 ? 'warning' : 'default'}
          icon={<Bell className="h-5 w-5" aria-hidden="true" />}
        />
      </StatGrid>

      <SectionCard
        title="Attendance Overview"
        description="Official attendance percentage = (Present / Held Classes) × 100."
        action={
          <Link
            to="/student/attendance"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline"
          >
            <span>History</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        }
      >
        <div className="space-y-4">
          <div className="flex items-baseline justify-between">
            <span className="font-display text-3xl font-bold text-[#102A43] tabular-nums">
              {attendanceSummary.percentage}%
            </span>
            <span className="text-xs text-[#64748B] tabular-nums">
              {attendanceSummary.presentCount} of {attendanceSummary.heldClassesCount} held classes
            </span>
          </div>

          <div
            className="h-2.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]"
            role="progressbar"
            aria-valuenow={attendanceSummary.percentage}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Overall attendance percentage"
          >
            <div
              className="h-full rounded-full bg-[#2563EB] transition-all"
              style={{ width: `${attendanceSummary.percentage}%` }}
            />
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1 text-center text-xs">
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
              <p className="text-[#64748B]">Present</p>
              <p className="mt-1 font-semibold text-[#16A34A] tabular-nums">
                {attendanceSummary.presentCount}
              </p>
            </div>
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
              <p className="text-[#64748B]">Absent</p>
              <p className="mt-1 font-semibold text-[#DC2626] tabular-nums">
                {attendanceSummary.absentCount}
              </p>
            </div>
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
              <p className="text-[#64748B]">Held Classes</p>
              <p className="mt-1 font-semibold text-[#172033] tabular-nums">
                {attendanceSummary.heldClassesCount}
              </p>
            </div>
          </div>
        </div>
      </SectionCard>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Recent Announcements */}
        <SectionCard
          title="Recent Announcements"
          description="Official updates from programme instructors."
          action={
            <Link
              to="/student/announcements"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline"
            >
              <span>View All</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          }
        >
          {announcements.length === 0 ? (
            <EmptyState
              icon={<Megaphone className="h-5 w-5" aria-hidden="true" />}
              title="No announcements yet"
              description="New cohort notices will appear here."
            />
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {announcements.slice(0, 3).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedAnnouncement(item)}
                  className="block w-full text-left py-3 first:pt-0 last:pb-0 hover:bg-[#F8FAFC] rounded-md px-1 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {item.pinned ? (
                        <Pin
                          className="h-3.5 w-3.5 shrink-0 text-[#2563EB]"
                          aria-label="Pinned"
                        />
                      ) : null}
                      <p className="text-sm font-medium text-[#172033] truncate">
                        {item.title}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isRecentNotice(item) ? (
                        <StatusBadge label="New" tone="success" withIcon={false} />
                      ) : null}
                      {item.priority === 'important' ? (
                        <StatusBadge label="Important" tone="warning" withIcon={false} />
                      ) : null}
                    </div>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-[#64748B]">
                    {item.body}
                  </p>
                  <p className="mt-1.5 text-[11px] text-[#64748B]">
                    {formatShortDate(item.publishedAt || item.createdAt)} · {item.authorName}
                  </p>
                </button>
              ))}
            </div>
          )}
        </SectionCard>

        {/* Recent Notifications */}
        <SectionCard
          title="Recent Notifications"
          description="Your class and account alerts."
          action={
            <Link
              to="/student/notifications"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline"
            >
              <span>View All</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          }
        >
          {notifications.length === 0 ? (
            <EmptyState
              icon={<Bell className="h-5 w-5" aria-hidden="true" />}
              title="No notifications yet"
              description="Alerts for your account will appear here."
            />
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {notifications.slice(0, 3).map((note) => (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => handleOpenRecentNotification(note)}
                  className="block w-full text-left py-3 first:pt-0 last:pb-0 hover:bg-[#F8FAFC] rounded-md px-1 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className={`text-sm ${
                        note.read
                          ? 'font-medium text-[#172033]'
                          : 'font-semibold text-[#102A43]'
                      }`}
                    >
                      {note.title}
                    </p>
                    {!note.read ? (
                      <StatusBadge label="Unread" tone="info" withIcon={false} />
                    ) : null}
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-[#64748B]">
                    {note.body}
                  </p>
                  <p className="mt-1.5 text-[11px] text-[#64748B]">
                    {formatShortDate(note.createdAt)}
                  </p>
                </button>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      <Modal
        open={Boolean(selectedAnnouncement)}
        onClose={() => setSelectedAnnouncement(null)}
        title={selectedAnnouncement?.title ?? 'Announcement'}
        description={
          selectedAnnouncement
            ? `Published ${formatShortDate(
                selectedAnnouncement.publishedAt || selectedAnnouncement.createdAt
              )} by ${selectedAnnouncement.authorName}`
            : undefined
        }
        size="md"
        footer={
          <div className="flex items-center justify-between w-full gap-2">
            <Link
              to="/student/announcements"
              className="text-xs font-medium text-[#2563EB] hover:underline"
            >
              Open All Announcements
            </Link>
            <Button
              variant="outline"
              onClick={() => setSelectedAnnouncement(null)}
            >
              Close
            </Button>
          </div>
        }
      >
        {selectedAnnouncement ? (
          <div className="space-y-3">
            {selectedAnnouncement.pinned ||
            selectedAnnouncement.priority === 'important' ? (
              <div className="flex flex-wrap gap-2">
                {selectedAnnouncement.pinned ? (
                  <StatusBadge label="Pinned" tone="info" />
                ) : null}
                {selectedAnnouncement.priority === 'important' ? (
                  <StatusBadge label="Important Notice" tone="warning" />
                ) : null}
              </div>
            ) : null}
            <p className="whitespace-pre-line text-sm leading-relaxed text-[#172033]">
              {selectedAnnouncement.body}
            </p>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
