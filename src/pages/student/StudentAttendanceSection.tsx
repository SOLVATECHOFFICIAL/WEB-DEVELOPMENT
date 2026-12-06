import { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Navigation,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  deduplicateAttendanceRecords,
  getAttendanceWindowState,
} from '../../../shared/attendance';
import {
  buildStudentPersonalReport,
  type ClassAttendanceSummary,
  type PeriodAttendanceTrend,
  type ReportAttendanceStatusFilter,
  type ReportDetailRow,
  type ReportPeriodPreset,
  type SubjectAttendanceSummary,
} from '../../../shared/attendanceAnalytics';
import {
  PROGRAMME_TIMEZONE_LABEL,
  formatLagosDateDisplay,
  getLagosNow,
} from '../../../shared/classSchedule';
import {
  StudentCheckInModal,
  type StudentCheckInMode,
} from '../../components/attendance/StudentCheckInModal';
import {
  AttendanceOverviewVisual,
  MonthlyAttendanceTrendChart,
  SubjectComparisonChart,
} from '../../components/reports/AttendanceCharts';
import {
  Button,
  DataTable,
  EmptyState,
  FormInput,
  FormSelect,
  Pagination,
  SearchInput,
  SectionCard,
  SegmentedFilter,
  StatCard,
  StatGrid,
  StatusBadge,
  type DataColumn,
} from '../../components/ui';
import { useAuth } from '../../context/authContext';
import { useToast } from '../../context/toastContext';
import {
  ensureFreshStudentGps,
  getClassZoneStatus,
  useStudentLiveGps,
} from '../../hooks/useStudentLiveGps';
import { useTrustedNow } from '../../hooks/useTrustedNow';
import { submitPhysicalAttendance } from '../../services/attendanceService';
import { logReportExportAudit } from '../../services/reportService';
import { calculateAttendanceSummary } from '../../services/studentService';
import type {
  AttendanceRecord,
  ClassRecord,
  StudentProfile,
} from '../../types/programme';
import { AuthDomainError, getReadableAuthError } from '../../utils/firebaseErrors';
import { getClassCardVisualTheme } from '../../utils/classCardTheme';
import {
  exportAttendanceReportCsv,
  exportAttendanceReportPdf,
  exportAttendanceReportXlsx,
} from '../../utils/reportExport';

const PAGE_SIZE = 10;

interface StudentAttendanceSectionProps {
  records: AttendanceRecord[];
  classes: ClassRecord[];
  profile?: StudentProfile | null;
  loading?: boolean;
}

type StudentReportTab = 'history' | 'classes' | 'subjects' | 'monthly';

export function StudentAttendanceSection({
  records,
  classes,
  profile,
  loading = false,
}: StudentAttendanceSectionProps) {
  const { user, studentId: authStudentId } = useAuth();
  const { showToast } = useToast();
  const trustedNowMs = useTrustedNow();
  const { liveGps, refreshing: refreshingGps, refresh: refreshGps } =
    useStudentLiveGps(true);

  const [submittingClassId, setSubmittingClassId] = useState<string | null>(
    null
  );
  const [checkInState, setCheckInState] = useState<{
    item: ClassRecord;
    mode: StudentCheckInMode;
  } | null>(null);
  const [attendanceBoxScope, setAttendanceBoxScope] = useState<'today' | 'all'>(
    'today'
  );
  const [activeTab, setActiveTab] = useState<StudentReportTab>('history');
  const [currentPage, setCurrentPage] = useState(1);

  // Personal report filters
  const [period, setPeriod] = useState<ReportPeriodPreset>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [trackId, setTrackId] = useState('ALL');
  const [statusFilter, setStatusFilter] =
    useState<ReportAttendanceStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [exportingFormat, setExportingFormat] = useState<
    'csv' | 'xlsx' | 'pdf' | null
  >(null);

  const summary = useMemo(
    () => calculateAttendanceSummary(records, classes, profile, trustedNowMs),
    [records, classes, profile, trustedNowMs]
  );

  const classMap = useMemo(() => {
    const map = new Map<string, ClassRecord>();
    for (const cls of classes) {
      map.set(cls.id, cls);
    }
    return map;
  }, [classes]);

  const cleanRecords = useMemo(() => {
    return deduplicateAttendanceRecords(records).filter((r) => {
      const cls = classMap.get(r.classId);
      return !cls || cls.status !== 'cancelled';
    });
  }, [records, classMap]);

  const recordByClassId = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const rec of cleanRecords) {
      map.set(rec.classId, rec);
    }
    return map;
  }, [cleanRecords]);

  const lagosToday = getLagosNow(trustedNowMs).date;
  const allNonCancelledNewest = useMemo(() => {
    return classes
      .filter((c) => c.status !== 'cancelled')
      .sort((a, b) =>
        `${b.scheduledDate}T${b.startTime}|${b.createdAt || ''}`.localeCompare(
          `${a.scheduledDate}T${a.startTime}|${a.createdAt || ''}`
        )
      );
  }, [classes]);

  const todaysClasses = useMemo(() => {
    return allNonCancelledNewest.filter((c) => {
      const win = getAttendanceWindowState(c, trustedNowMs);
      return c.scheduledDate === lagosToday || win.state === 'open';
    });
  }, [allNonCancelledNewest, lagosToday, trustedNowMs]);

  const displayedAttendanceClasses =
    attendanceBoxScope === 'all' || todaysClasses.length === 0
      ? allNonCancelledNewest
      : todaysClasses;

  const studentIdentity = useMemo(
    () => ({
      uid: profile?.uid || user?.uid || 'student',
      fullName: profile?.fullName || user?.displayName || 'Student',
      studentId: profile?.studentId || authStudentId,
      accountStatus: profile?.accountStatus || 'APPROVED',
      reviewedAt: profile?.reviewedAt,
      createdAt: profile?.createdAt,
      academic: profile?.academic,
    }),
    [profile, user, authStudentId]
  );

  const report = useMemo(
    () =>
      buildStudentPersonalReport({
        student: studentIdentity,
        classes,
        attendance: records,
        filters: {
          period,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          trackId: trackId !== 'ALL' ? trackId : undefined,
          status: statusFilter,
          searchQuery: searchQuery || undefined,
        },
        nowMs: trustedNowMs,
      }),
    [
      studentIdentity,
      classes,
      records,
      period,
      startDate,
      endDate,
      trackId,
      statusFilter,
      searchQuery,
      trustedNowMs,
    ]
  );

  const hasActiveFilters =
    period !== 'all' ||
    Boolean(startDate) ||
    Boolean(endDate) ||
    trackId !== 'ALL' ||
    statusFilter !== 'all' ||
    Boolean(searchQuery);

  const handleResetFilters = () => {
    setPeriod('all');
    setStartDate('');
    setEndDate('');
    setTrackId('ALL');
    setStatusFilter('all');
    setSearchQuery('');
    setCurrentPage(1);
  };

  const handleRefreshGps = async () => {
    const sample = await refreshGps();
    if (!sample) {
      showToast({
        tone: 'warning',
        title: 'Location not refreshed',
        description:
          'Turn on precise GPS / Location Services or open Preview Location.',
      });
    }
  };

  const handlePhysicalMarkClick = async (cls: ClassRecord) => {
    if (submittingClassId) return;
    const zone = getClassZoneStatus(cls, liveGps);
    if (!zone.isInside) {
      setCheckInState({ item: cls, mode: 'preview' });
      return;
    }

    setSubmittingClassId(cls.id);
    try {
      const freshGps = await ensureFreshStudentGps();
      const freshZone = getClassZoneStatus(cls, freshGps);
      if (!freshGps || !freshZone.isInside) {
        showToast({
          tone: 'warning',
          title: !freshZone.hasGps
            ? 'GPS signal needed'
            : `${freshZone.metersOutside} m outside circle`,
          description: 'Check your live position in Preview and tap Refresh.',
        });
        setCheckInState({ item: cls, mode: 'preview' });
        return;
      }

      await submitPhysicalAttendance({
        classId: cls.id,
        latitude: freshGps.latitude,
        longitude: freshGps.longitude,
        accuracyMeters: freshGps.accuracy,
        sampledAtMs: freshGps.timestamp,
        sampleCount: freshGps.sampleCount,
      });

      showToast({
        tone: 'success',
        title: 'Attendance recorded',
        description: `${cls.title} marked Present.`,
      });
    } catch (error) {
      if (
        error instanceof AuthDomainError &&
        (error.code === 'OUTSIDE_CLASSROOM_RADIUS' ||
          error.code === 'STALE_GPS_READING')
      ) {
        showToast({
          tone: 'warning',
          title: 'Move inside the green circle',
          description: getReadableAuthError(error),
        });
        void refreshGps();
        setCheckInState({ item: cls, mode: 'preview' });
      } else {
        showToast({
          tone: 'error',
          title: 'Unable to mark attendance',
          description: getReadableAuthError(error),
        });
      }
    } finally {
      setSubmittingClassId(null);
    }
  };

  const handleExport = async (format: 'csv' | 'xlsx' | 'pdf') => {
    setExportingFormat(format);
    const participantLabel = studentIdentity.studentId
      ? `${studentIdentity.fullName} (${studentIdentity.studentId})`
      : studentIdentity.fullName;
    const reportTitle = 'Personal Student Attendance Report';

    try {
      if (format === 'csv') {
        exportAttendanceReportCsv({
          report,
          reportTitle,
          viewerMode: 'student',
          studentLabel: participantLabel,
        });
      } else if (format === 'xlsx') {
        await exportAttendanceReportXlsx({
          report,
          reportTitle,
          viewerMode: 'student',
          studentLabel: participantLabel,
        });
      } else {
        exportAttendanceReportPdf({
          report,
          reportTitle,
          viewerMode: 'student',
          studentLabel: participantLabel,
        });
      }

      void logReportExportAudit({
        format,
        scope: 'student',
        reportTitle,
        studentUid: studentIdentity.uid,
      });

      showToast({
        tone: 'success',
        title: `Personal report exported (${format.toUpperCase()})`,
        description: 'Only your own attendance records were included.',
      });
    } catch (error) {
      showToast({
        tone: 'error',
        title: 'Export failed',
        description:
          error instanceof Error
            ? error.message
            : 'Unable to generate your export file.',
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(report.records.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRecords = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return report.records.slice(start, start + PAGE_SIZE);
  }, [report.records, safePage]);

  const historyColumns: Array<DataColumn<ReportDetailRow>> = [
    {
      key: 'classTitle',
      header: 'Class',
      render: (row) => (
        <div className="min-w-[180px]">
          <p className="font-medium text-[#172033]">{row.classTitle}</p>
          <p className="text-xs text-[#64748B]">
            {row.trackTitle} ·{' '}
            {row.attendanceType === 'online' ? 'Online' : 'Physical'}
          </p>
        </div>
      ),
    },
    {
      key: 'classDate',
      header: 'Date',
      render: (row) => (
        <span className="text-xs text-[#64748B] whitespace-nowrap tabular-nums">
          {formatLagosDateDisplay(row.classDate)}
        </span>
      ),
    },
    {
      key: 'verification',
      header: 'Verification',
      render: (row) => {
        const label =
          row.verificationMethod === 'gps'
            ? 'GPS location verified'
            : row.verificationMethod === 'online_code'
              ? 'Attendance code verified'
              : row.verificationMethod === 'teacher_excused' ||
                  row.excusedCorrection
                ? 'Instructor correction'
                : 'Window closed';
        return (
          <div className="text-xs text-[#64748B]">
            <p>{label}</p>
            {row.correctionReason ? (
              <p className="max-w-[220px] truncate text-[11px]">
                {row.correctionReason}
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Official Status',
      render: (row) => {
        const isPresent = row.status === 'present';
        return (
          <div className="inline-flex flex-col items-start gap-1">
            <StatusBadge
              label={isPresent ? 'Present' : 'Absent'}
              tone={isPresent ? 'success' : 'danger'}
            />
            {isPresent && row.excusedCorrection ? (
              <span className="inline-flex items-center rounded border border-[#DBEAFE] bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-medium text-[#2563EB]">
                Excused
              </span>
            ) : null}
          </div>
        );
      },
    },
  ];

  const classColumns: Array<DataColumn<ClassAttendanceSummary>> = [
    {
      key: 'title',
      header: 'Class Session',
      render: (row) => (
        <div className="min-w-[180px]">
          <p className="font-medium text-[#172033]">{row.title}</p>
          <p className="text-xs text-[#64748B]">
            {row.trackTitle} ·{' '}
            {row.attendanceType === 'online' ? 'Online' : 'Physical'}
          </p>
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Schedule',
      render: (row) => (
        <span className="text-xs text-[#64748B] whitespace-nowrap tabular-nums">
          {formatLagosDateDisplay(row.scheduledDate)} · {row.startTime}–
          {row.endTime} WAT
        </span>
      ),
    },
    {
      key: 'instructor',
      header: 'Instructor',
      render: (row) => (
        <span className="text-xs text-[#475569]">{row.instructorName}</span>
      ),
    },
    {
      key: 'result',
      header: 'My Status',
      align: 'right',
      render: (row) => {
        if (row.eligible === 0) {
          return (
            <StatusBadge
              label={row.windowState === 'open' ? 'Open' : 'Upcoming'}
              tone={row.windowState === 'open' ? 'info' : 'neutral'}
            />
          );
        }
        return (
          <div className="inline-flex items-center gap-1.5">
            <StatusBadge
              label={row.present > 0 ? 'Present' : 'Absent'}
              tone={row.present > 0 ? 'success' : 'danger'}
            />
            {row.excused > 0 ? (
              <span className="rounded border border-[#DBEAFE] bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-medium text-[#2563EB]">
                Excused
              </span>
            ) : null}
          </div>
        );
      },
    },
  ];

  const subjectColumns: Array<DataColumn<SubjectAttendanceSummary>> = [
    {
      key: 'subject',
      header: 'Subject / Track',
      render: (row) => (
        <span className="font-medium text-[#172033]">{row.trackTitle}</span>
      ),
    },
    {
      key: 'classes',
      header: 'Classes',
      align: 'right',
      render: (row) => <span>{row.classCount}</span>,
    },
    {
      key: 'present',
      header: 'Attended',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-[#16A34A]">{row.present}</span>
      ),
    },
    {
      key: 'absent',
      header: 'Absences',
      align: 'right',
      render: (row) => (
        <span className="font-medium text-[#DC2626]">{row.absent}</span>
      ),
    },
    {
      key: 'excused',
      header: 'Excused',
      align: 'right',
      render: (row) => <span>{row.excused}</span>,
    },
    {
      key: 'rate',
      header: 'Rate',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-[#102A43]">
          {row.eligible > 0 ? `${row.rate}%` : '—'}
        </span>
      ),
    },
  ];

  const monthlyColumns: Array<DataColumn<PeriodAttendanceTrend>> = [
    {
      key: 'month',
      header: 'Month',
      render: (row) => (
        <span className="font-medium text-[#172033]">{row.label}</span>
      ),
    },
    {
      key: 'classes',
      header: 'Scheduled Classes',
      align: 'right',
      render: (row) => <span>{row.classCount}</span>,
    },
    {
      key: 'present',
      header: 'Attended',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-[#16A34A]">{row.present}</span>
      ),
    },
    {
      key: 'absent',
      header: 'Absences',
      align: 'right',
      render: (row) => (
        <span className="font-medium text-[#DC2626]">{row.absent}</span>
      ),
    },
    {
      key: 'excused',
      header: 'Excused',
      align: 'right',
      render: (row) => <span>{row.excused}</span>,
    },
    {
      key: 'rate',
      header: 'Attendance %',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-[#102A43]">
          {row.eligible > 0 ? `${row.rate}%` : '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <SectionCard
        title="Classes & Attendance"
        description={`Full-color class boxes in ${PROGRAMME_TIMEZONE_LABEL} (newest first). Mark Attendance turns green inside the circle for instant check-in.`}
        action={
          allNonCancelledNewest.length > 0 ? (
            <SegmentedFilter
              ariaLabel="Filter top attendance class boxes"
              value={
                todaysClasses.length === 0 ? 'all' : attendanceBoxScope
              }
              onChange={(val) =>
                setAttendanceBoxScope(val as 'today' | 'all')
              }
              options={[
                { value: 'today', label: `Today (${todaysClasses.length})` },
                {
                  value: 'all',
                  label: `All (${allNonCancelledNewest.length})`,
                },
              ]}
            />
          ) : undefined
        }
      >
        {loading && classes.length === 0 && records.length === 0 ? (
          <div className="space-y-3">
            <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
            <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
          </div>
        ) : displayedAttendanceClasses.length === 0 ? (
          <p className="text-xs text-[#64748B]">
            No class attendance sessions scheduled yet.
          </p>
        ) : (
          <div className="space-y-3">
            {displayedAttendanceClasses.map((cls) => {
              const isOnline =
                cls.attendanceType === 'online' ||
                cls.deliveryMode === 'virtual';
              const win = getAttendanceWindowState(cls, trustedNowMs);
              const existingRecord = recordByClassId.get(cls.id);
              const theme = getClassCardVisualTheme(
                cls,
                existingRecord,
                trustedNowMs
              );

              const hasCoordinates =
                !isOnline &&
                typeof cls.latitude === 'number' &&
                typeof cls.longitude === 'number';

              return (
                <div
                  key={cls.id}
                  className={`flex overflow-hidden rounded-xl transition-all ${theme.cardClassName}`}
                >
                  <div
                    className={`w-2 shrink-0 ${theme.sidebarClassName}`}
                    aria-hidden="true"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-display text-base font-bold text-white drop-shadow-xs">
                          {cls.title}
                        </p>
                        <span className="inline-flex items-center rounded-md bg-white/95 px-2.5 py-0.5 text-xs font-bold text-[#102A43] shadow-xs">
                          {theme.statusLabel}
                        </span>
                        <span className="inline-flex items-center rounded-md border border-white/30 bg-black/20 px-2 py-0.5 text-[11px] font-semibold text-white">
                          {isOnline ? 'Online' : 'Physical'}
                        </span>
                      </div>
                      <p className={`inline-flex flex-wrap items-center gap-2 text-xs font-medium tabular-nums ${theme.accentTextClassName}`}>
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{formatLagosDateDisplay(cls.scheduledDate)}</span>
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            Window {cls.attendanceOpensAt || cls.startTime}–
                            {cls.attendanceClosesAt || cls.endTime} WAT
                          </span>
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {hasCoordinates && cls.status !== 'cancelled' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setCheckInState({ item: cls, mode: 'preview' })
                          }
                        >
                          <Navigation
                            className="h-3.5 w-3.5 text-[#2563EB]"
                            aria-hidden="true"
                          />
                          <span>Preview Location</span>
                        </Button>
                      ) : null}

                      {existingRecord ? (
                        <div className="inline-flex items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-bold shadow-xs ${
                              existingRecord.status === 'present'
                                ? 'bg-white text-[#15803D]'
                                : 'bg-white text-[#DC2626]'
                            }`}
                          >
                            {existingRecord.status === 'present'
                              ? 'Present'
                              : 'Absent'}
                          </span>
                          {existingRecord.status === 'present' &&
                          existingRecord.excusedCorrection ? (
                            <span className="inline-flex items-center rounded border border-white/40 bg-black/25 px-2 py-1 text-[11px] font-semibold text-white">
                              Excused
                            </span>
                          ) : null}
                        </div>
                      ) : win.state === 'open' ? (
                        isOnline ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setCheckInState({ item: cls, mode: 'auto' })
                            }
                          >
                            <KeyRound className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
                            <span>Mark Online Attendance</span>
                          </Button>
                        ) : (() => {
                          const zone = getClassZoneStatus(cls, liveGps);
                          const isSubmitting = submittingClassId === cls.id;
                          return (
                            <div className="inline-flex flex-wrap items-center gap-1.5">
                              <Button
                                size="sm"
                                variant={zone.isInside ? 'success' : 'muted'}
                                className={
                                  zone.isInside
                                    ? 'ring-2 ring-white shadow-md'
                                    : ''
                                }
                                loading={isSubmitting}
                                disabled={
                                  Boolean(submittingClassId) && !isSubmitting
                                }
                                onClick={() => void handlePhysicalMarkClick(cls)}
                              >
                                <CheckCircle2
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Mark Attendance</span>
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                loading={refreshingGps}
                                disabled={Boolean(submittingClassId)}
                                onClick={() => void handleRefreshGps()}
                                aria-label={`Refresh location for ${cls.title}`}
                                title="Refresh my GPS location"
                              >
                                {!refreshingGps ? (
                                  <RefreshCw
                                    className="h-3.5 w-3.5 text-[#2563EB]"
                                    aria-hidden="true"
                                  />
                                ) : null}
                                <span>Refresh</span>
                              </Button>
                            </div>
                          );
                        })()
                      ) : (
                        <span className="inline-flex items-center rounded-md border border-white/30 bg-black/25 px-2.5 py-1 text-xs font-semibold text-white">
                          {win.state === 'before_open'
                            ? `Opens ${cls.attendanceOpensAt || cls.startTime} WAT`
                            : 'Window Closed'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      <StatGrid columns={4}>
        <StatCard
          label="Attendance Percentage"
          value={`${summary.percentage}%`}
          helper={`${summary.presentCount} of ${summary.heldClassesCount} eligible classes`}
          tone="primary"
          icon={<CheckSquare className="h-5 w-5" aria-hidden="true" />}
        />
        <StatCard
          label="Classes Attended"
          value={summary.presentCount}
          helper="Verified Present sessions"
          tone="success"
          icon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
        />
        <StatCard
          label="Total Absences"
          value={summary.absentCount}
          helper="Missed attendance windows"
          tone="danger"
          icon={<XCircle className="h-5 w-5" aria-hidden="true" />}
        />
        <StatCard
          label="Excused Absences"
          value={summary.excusedCorrectedCount}
          helper="Counted as Present in totals"
          icon={<ShieldCheck className="h-5 w-5" aria-hidden="true" />}
        />
      </StatGrid>

      {/* Personal Report Filters & Exports */}
      <SectionCard
        title="My Attendance Report & Export"
        description="Filter your personal attendance history by date, subject, or status and export your own report."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              loading={exportingFormat === 'csv'}
              onClick={() => void handleExport('csv')}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>CSV</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              loading={exportingFormat === 'xlsx'}
              onClick={() => void handleExport('xlsx')}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Excel</span>
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={exportingFormat === 'pdf'}
              onClick={() => void handleExport('pdf')}
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>PDF</span>
            </Button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <FormSelect
            label="Period"
            value={period}
            onChange={(e) => {
              setPeriod(e.target.value as ReportPeriodPreset);
              setCurrentPage(1);
            }}
            options={[
              { value: 'all', label: 'All Dates' },
              { value: 'daily', label: 'Today' },
              { value: 'weekly', label: 'Last 7 Days' },
              { value: 'monthly', label: 'This Month' },
              { value: 'semester', label: 'Current Semester' },
            ]}
          />
          <FormInput
            label="Start Date"
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setCurrentPage(1);
            }}
          />
          <FormInput
            label="End Date"
            type="date"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setCurrentPage(1);
            }}
          />
          <FormSelect
            label="Subject / Track"
            value={trackId}
            onChange={(e) => {
              setTrackId(e.target.value);
              setCurrentPage(1);
            }}
            options={[
              { value: 'ALL', label: 'All Subjects' },
              ...report.filterOptions.tracks.map((t) => ({
                value: t.id,
                label: t.label,
              })),
            ]}
          />
          <FormSelect
            label="Status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as ReportAttendanceStatusFilter);
              setCurrentPage(1);
            }}
            options={[
              { value: 'all', label: 'All Statuses' },
              { value: 'present', label: 'Present' },
              { value: 'absent', label: 'Absent' },
              { value: 'excused', label: 'Excused Only' },
            ]}
          />
          <div className="flex flex-col justify-end">
            <SearchInput
              value={searchQuery}
              onChange={(val) => {
                setSearchQuery(val);
                setCurrentPage(1);
              }}
              placeholder="Search class..."
              label="Search personal attendance"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] tabular-nums">
          <span>
            Filtered summary: {report.overview.presentCount} present ·{' '}
            {report.overview.absentCount} absent · {report.overview.excusedCount}{' '}
            excused ({report.overview.attendancePercentage}%)
          </span>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 font-medium text-[#2563EB] hover:underline cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Filters</span>
            </button>
          ) : null}
        </div>
      </SectionCard>

      {/* Personal Visual Analytics */}
      <div className="grid gap-6 lg:grid-cols-3">
        <AttendanceOverviewVisual
          overview={report.overview}
          title="My Attendance Breakdown"
        />
        <MonthlyAttendanceTrendChart trends={report.monthlyTrends} />
        <SubjectComparisonChart subjects={report.bySubject} />
      </div>

      {/* Tabbed Personal Tables */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SegmentedFilter
            ariaLabel="Student attendance report views"
            value={activeTab}
            onChange={(val) => {
              setActiveTab(val as StudentReportTab);
              setCurrentPage(1);
            }}
            options={[
              {
                value: 'history',
                label: `Attendance History (${report.records.length})`,
              },
              {
                value: 'classes',
                label: `Class-by-Class (${report.byClass.length})`,
              },
              {
                value: 'subjects',
                label: `By Subject (${report.bySubject.length})`,
              },
              {
                value: 'monthly',
                label: `Monthly Summary (${report.monthlyTrends.length})`,
              },
            ]}
          />
          <span className="inline-flex items-center gap-1.5 text-xs text-[#64748B]">
            <Calendar className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
            <span>Showing only your personal records</span>
          </span>
        </div>

        {activeTab === 'history' ? (
          <>
            <DataTable
              columns={historyColumns}
              data={paginatedRecords}
              rowKey={(row) => row.id}
              caption="Your official WEBDEV attendance history"
              emptyState={
                <EmptyState
                  icon={<CheckSquare className="h-5 w-5" aria-hidden="true" />}
                  title="No matching attendance records"
                  description={
                    hasActiveFilters
                      ? 'Adjust your filters to view other attendance sessions.'
                      : 'Your attendance records will appear here after classes are held.'
                  }
                />
              }
            />
            <Pagination
              currentPage={safePage}
              totalPages={totalPages}
              totalItems={report.records.length}
              onPageChange={setCurrentPage}
            />
          </>
        ) : activeTab === 'classes' ? (
          <DataTable
            columns={classColumns}
            data={report.byClass}
            rowKey={(row) => row.classId}
            caption="Class-by-class attendance breakdown"
            emptyState={
              <EmptyState
                icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
                title="No classes match your filters"
                description="Scheduled classes matching your selected criteria will appear here."
              />
            }
          />
        ) : activeTab === 'subjects' ? (
          <DataTable
            columns={subjectColumns}
            data={report.bySubject}
            rowKey={(row) => row.trackId}
            caption="Subject-by-subject attendance breakdown"
            emptyState={
              <EmptyState
                icon={<CheckSquare className="h-5 w-5" aria-hidden="true" />}
                title="No subject summaries yet"
                description="Subject summaries calculate once classes are scheduled."
              />
            }
          />
        ) : (
          <DataTable
            columns={monthlyColumns}
            data={report.monthlyTrends}
            rowKey={(row) => row.key}
            caption="Monthly attendance summaries"
            emptyState={
              <EmptyState
                icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
                title="No monthly summaries yet"
                description="Monthly attendance summaries populate as classes take place."
              />
            }
          />
        )}
      </div>

      <StudentCheckInModal
        open={Boolean(checkInState)}
        onClose={() => setCheckInState(null)}
        classItem={checkInState?.item ?? null}
        trustedNowMs={trustedNowMs}
        initialMode={checkInState?.mode ?? 'auto'}
      />
    </div>
  );
}
