import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckSquare,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  RotateCcw,
  Users,
} from 'lucide-react';
import {
  buildAttendanceReport,
  type AnalyticsTeacherInput,
  type AttendanceReportPayload,
  type ClassAttendanceSummary,
  type DepartmentAttendanceSummary,
  type PeriodAttendanceTrend,
  type ReportAttendanceStatusFilter,
  type ReportDetailRow,
  type ReportFilters,
  type ReportPeriodPreset,
  type ReportScope,
  type StudentAttendanceSummary,
  type SubjectAttendanceSummary,
  type TeacherAttendanceSummary,
} from '../../../shared/attendanceAnalytics';
import { formatLagosDateDisplay } from '../../../shared/classSchedule';
import {
  AttendanceOverviewVisual,
  ClassComparisonChart,
  CohortDistributionCard,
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
import { useTrustedNow } from '../../hooks/useTrustedNow';
import {
  fetchServerTeacherReport,
  logReportExportAudit,
} from '../../services/reportService';
import type {
  AttendanceRecord,
  ClassRecord,
  StudentProfile,
} from '../../types/programme';
import {
  exportAttendanceReportCsv,
  exportAttendanceReportPdf,
  exportAttendanceReportXlsx,
} from '../../utils/reportExport';

const PAGE_SIZE = 12;

interface TeacherReportsSectionProps {
  profiles: StudentProfile[];
  classes: ClassRecord[];
  attendance: AttendanceRecord[];
  teacherCount?: number;
  loading: boolean;
}

type ReportViewTab =
  | 'students'
  | 'classes'
  | 'subjects'
  | 'departments'
  | 'periods'
  | 'records';

type PeriodSubTab = 'monthly' | 'weekly' | 'daily';

export function TeacherReportsSection({
  profiles,
  classes,
  attendance,
  teacherCount = 1,
  loading,
}: TeacherReportsSectionProps) {
  const { user, canManageTeachers } = useAuth();
  const { showToast } = useToast();
  const trustedNowMs = useTrustedNow();

  const [scope, setScope] = useState<ReportScope>('all');
  const [period, setPeriod] = useState<ReportPeriodPreset>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('ALL');
  const [selectedTrackId, setSelectedTrackId] = useState('ALL');
  const [selectedDepartmentId, setSelectedDepartmentId] = useState('ALL');
  const [selectedStudentUid, setSelectedStudentUid] = useState('ALL');
  const [selectedTeacherUid, setSelectedTeacherUid] = useState('ALL');
  const [statusFilter, setStatusFilter] =
    useState<ReportAttendanceStatusFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const [activeTab, setActiveTab] = useState<ReportViewTab>('students');
  const [periodSubTab, setPeriodSubTab] = useState<PeriodSubTab>('monthly');
  const [currentPage, setCurrentPage] = useState(1);

  const [serverReport, setServerReport] =
    useState<AttendanceReportPayload | null>(null);
  const [syncingServer, setSyncingServer] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<
    'csv' | 'xlsx' | 'pdf' | null
  >(null);
  const lastReportRequestKeyRef = useRef<string>('');

  const activeFilters = useMemo<ReportFilters>(
    () => ({
      scope,
      period,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      classId: selectedClassId !== 'ALL' ? selectedClassId : undefined,
      trackId: selectedTrackId !== 'ALL' ? selectedTrackId : undefined,
      departmentId:
        selectedDepartmentId !== 'ALL' ? selectedDepartmentId : undefined,
      studentUid: selectedStudentUid !== 'ALL' ? selectedStudentUid : undefined,
      teacherUid:
        scope === 'assigned'
          ? user?.uid
          : selectedTeacherUid !== 'ALL'
            ? selectedTeacherUid
            : undefined,
      status: statusFilter,
      searchQuery: searchTerm.trim() || undefined,
    }),
    [
      scope,
      period,
      startDate,
      endDate,
      selectedClassId,
      selectedTrackId,
      selectedDepartmentId,
      selectedStudentUid,
      selectedTeacherUid,
      statusFilter,
      searchTerm,
      user,
    ]
  );

  // Derive known instructors from classes + signed-in teacher + known teacherCount
  const inferredTeachers = useMemo<AnalyticsTeacherInput[]>(() => {
    const map = new Map<string, AnalyticsTeacherInput>();
    if (user?.uid) {
      map.set(user.uid, {
        uid: user.uid,
        displayName: user.displayName || user.email || 'Teacher Admin',
        active: true,
      });
    }
    for (const cls of classes) {
      if (cls.instructorUid && !map.has(cls.instructorUid)) {
        map.set(cls.instructorUid, {
          uid: cls.instructorUid,
          displayName: cls.instructorName || 'Instructor',
          active: true,
        });
      }
    }
    while (map.size < Math.max(1, teacherCount)) {
      const idx = map.size + 1;
      map.set(`teacher_slot_${idx}`, {
        uid: `teacher_slot_${idx}`,
        displayName: `Instructor ${idx}`,
        active: true,
      });
    }
    return Array.from(map.values());
  }, [classes, user, teacherCount]);

  // Immediate client-side calculation from live Firestore subscriptions
  const liveReport = useMemo(
    () =>
      buildAttendanceReport({
        students: profiles,
        teachers: inferredTeachers,
        classes,
        attendance,
        filters: activeFilters,
        viewerTeacherUid: user?.uid,
        nowMs: trustedNowMs,
      }),
    [profiles, inferredTeachers, classes, attendance, activeFilters, user, trustedNowMs]
  );

  // Also sync authoritative server-side aggregated report (cached when unfiltered)
  useEffect(() => {
    if (!user) return;
    const requestKey = JSON.stringify({
      uid: user.uid,
      filters: activeFilters,
      a: attendance.length,
      c: classes.length,
      p: profiles.length,
    });
    if (lastReportRequestKeyRef.current === requestKey) {
      return;
    }

    let active = true;
    const timer = setTimeout(() => {
      setSyncingServer(true);
      void fetchServerTeacherReport(activeFilters)
        .then((res) => {
          if (!active) return;
          if (res.available) {
            lastReportRequestKeyRef.current = requestKey;
            setServerReport(res.report);
          } else {
            lastReportRequestKeyRef.current = '';
            setServerReport(null);
          }
        })
        .catch(() => {
          if (active) {
            lastReportRequestKeyRef.current = '';
            setServerReport(null);
          }
        })
        .finally(() => {
          if (active) setSyncingServer(false);
        });
    }, 450);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [user, activeFilters, attendance.length, classes.length, profiles.length]);

  const report = serverReport ?? liveReport;

  const handleForceRefresh = async () => {
    setSyncingServer(true);
    try {
      const res = await fetchServerTeacherReport({
        ...activeFilters,
        forceRefresh: true,
      });
      if (user) {
        lastReportRequestKeyRef.current = JSON.stringify({
          uid: user.uid,
          filters: activeFilters,
          a: attendance.length,
          c: classes.length,
          p: profiles.length,
        });
      }
      if (res.available) {
        setServerReport(res.report);
        showToast({
          tone: 'success',
          title: 'Report statistics refreshed',
          description: 'Latest database records synchronized.',
        });
      } else {
        setServerReport(null);
        showToast({
          tone: 'info',
          title: 'Report recalculated',
          description: 'Using real-time Firestore subscription data.',
        });
      }
    } finally {
      setSyncingServer(false);
    }
  };

  const hasActiveFilters =
    period !== 'all' ||
    Boolean(startDate) ||
    Boolean(endDate) ||
    selectedClassId !== 'ALL' ||
    selectedTrackId !== 'ALL' ||
    selectedDepartmentId !== 'ALL' ||
    selectedStudentUid !== 'ALL' ||
    (scope === 'all' && selectedTeacherUid !== 'ALL') ||
    statusFilter !== 'all' ||
    Boolean(searchTerm);

  const handleResetFilters = () => {
    setPeriod('all');
    setStartDate('');
    setEndDate('');
    setSelectedClassId('ALL');
    setSelectedTrackId('ALL');
    setSelectedDepartmentId('ALL');
    setSelectedStudentUid('ALL');
    setSelectedTeacherUid('ALL');
    setStatusFilter('all');
    setSearchTerm('');
    setCurrentPage(1);
  };

  const handleExport = async (format: 'csv' | 'xlsx' | 'pdf') => {
    setExportingFormat(format);
    const viewerMode = scope === 'assigned' ? 'teacher' : 'admin';
    const reportTitle =
      scope === 'assigned'
        ? 'Teacher Assigned Classes Attendance Report'
        : 'Institution-Wide Attendance & Statistics Report';

    try {
      if (format === 'csv') {
        exportAttendanceReportCsv({ report, reportTitle, viewerMode });
      } else if (format === 'xlsx') {
        await exportAttendanceReportXlsx({ report, reportTitle, viewerMode });
      } else {
        exportAttendanceReportPdf({ report, reportTitle, viewerMode });
      }

      void logReportExportAudit({
        format,
        scope,
        reportTitle,
      });

      showToast({
        tone: 'success',
        title: `Report exported (${format.toUpperCase()})`,
        description: `Downloaded ${reportTitle.toLowerCase()}.`,
      });
    } catch (error) {
      showToast({
        tone: 'error',
        title: 'Export failed',
        description:
          error instanceof Error
            ? error.message
            : 'Unable to export report file.',
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const activeTableItemsCount =
    activeTab === 'students'
      ? report.byStudent.length
      : activeTab === 'records'
        ? report.records.length
        : 0;
  const totalPages = Math.max(1, Math.ceil(activeTableItemsCount / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedStudents = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return report.byStudent.slice(start, start + PAGE_SIZE);
  }, [report.byStudent, safePage]);

  const paginatedRecords = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return report.records.slice(start, start + PAGE_SIZE);
  }, [report.records, safePage]);

  const studentColumns: Array<DataColumn<StudentAttendanceSummary>> = [
    {
      key: 'student',
      header: 'Student',
      render: (row) => (
        <div className="min-w-[170px]">
          <p className="font-medium text-[#172033]">{row.fullName}</p>
          <p className="font-mono text-xs text-[#64748B] tabular-nums">
            {row.studentId}
          </p>
        </div>
      ),
    },
    {
      key: 'department',
      header: 'Department',
      render: (row) => (
        <div className="min-w-[160px]">
          <p className="text-xs font-medium text-[#172033]">
            {row.departmentName}
          </p>
          <p className="text-[11px] text-[#64748B]">{row.programmeName}</p>
        </div>
      ),
    },
    {
      key: 'present',
      header: 'Present',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-[#16A34A]">{row.present}</span>
      ),
    },
    {
      key: 'absent',
      header: 'Absent',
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
    {
      key: 'standing',
      header: 'Standing',
      align: 'right',
      render: (row) =>
        row.eligible === 0 ? (
          <StatusBadge label="No Sessions" tone="neutral" withIcon={false} />
        ) : row.frequentAbsences ? (
          <StatusBadge label="Frequent Absences" tone="danger" />
        ) : row.lowAttendance ? (
          <StatusBadge label="Low Attendance" tone="warning" />
        ) : (
          <StatusBadge label="On Track" tone="success" />
        ),
    },
  ];

  const classColumns: Array<DataColumn<ClassAttendanceSummary>> = [
    {
      key: 'class',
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
      header: 'Date & Time',
      render: (row) => (
        <span className="text-xs text-[#64748B] whitespace-nowrap tabular-nums">
          {formatLagosDateDisplay(row.scheduledDate)} · {row.startTime}–
          {row.endTime}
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
      key: 'present',
      header: 'Present',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-[#16A34A]">{row.present}</span>
      ),
    },
    {
      key: 'absent',
      header: 'Absent',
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

  const subjectColumns: Array<DataColumn<SubjectAttendanceSummary>> = [
    {
      key: 'trackTitle',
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
      key: 'sessions',
      header: 'Held Sessions',
      align: 'right',
      render: (row) => <span>{row.sessionCount}</span>,
    },
    {
      key: 'present',
      header: 'Present',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-[#16A34A]">{row.present}</span>
      ),
    },
    {
      key: 'absent',
      header: 'Absent',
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

  const departmentColumns: Array<DataColumn<DepartmentAttendanceSummary>> = [
    {
      key: 'department',
      header: 'Department',
      render: (row) => (
        <div className="min-w-[180px]">
          <p className="font-medium text-[#172033]">{row.departmentName}</p>
          <p className="text-xs text-[#64748B]">{row.collegeCode}</p>
        </div>
      ),
    },
    {
      key: 'students',
      header: 'Students',
      align: 'right',
      render: (row) => <span>{row.studentCount}</span>,
    },
    {
      key: 'present',
      header: 'Present',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-[#16A34A]">{row.present}</span>
      ),
    },
    {
      key: 'absent',
      header: 'Absent',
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

  const teacherColumns: Array<DataColumn<TeacherAttendanceSummary>> = [
    {
      key: 'instructor',
      header: 'Instructor',
      render: (row) => (
        <span className="font-medium text-[#172033]">{row.instructorName}</span>
      ),
    },
    {
      key: 'classes',
      header: 'Scheduled',
      align: 'right',
      render: (row) => <span>{row.classCount}</span>,
    },
    {
      key: 'held',
      header: 'Held Sessions',
      align: 'right',
      render: (row) => <span>{row.heldCount}</span>,
    },
    {
      key: 'present',
      header: 'Present',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-[#16A34A]">{row.present}</span>
      ),
    },
    {
      key: 'absent',
      header: 'Absent',
      align: 'right',
      render: (row) => (
        <span className="font-medium text-[#DC2626]">{row.absent}</span>
      ),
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

  const periodColumns: Array<DataColumn<PeriodAttendanceTrend>> = [
    {
      key: 'label',
      header:
        periodSubTab === 'monthly'
          ? 'Month'
          : periodSubTab === 'weekly'
            ? 'Week'
            : 'Date',
      render: (row) => (
        <span className="font-medium text-[#172033]">{row.label}</span>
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
      header: 'Present',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-[#16A34A]">{row.present}</span>
      ),
    },
    {
      key: 'absent',
      header: 'Absent',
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

  const recordColumns: Array<DataColumn<ReportDetailRow>> = [
    {
      key: 'student',
      header: 'Student',
      render: (row) => (
        <div className="min-w-[150px]">
          <p className="font-medium text-[#172033]">{row.studentName}</p>
          <p className="font-mono text-xs text-[#64748B]">{row.studentId}</p>
        </div>
      ),
    },
    {
      key: 'class',
      header: 'Class',
      render: (row) => (
        <div className="min-w-[170px]">
          <p className="text-xs font-medium text-[#172033]">{row.classTitle}</p>
          <p className="text-xs text-[#64748B] tabular-nums">
            {formatLagosDateDisplay(row.classDate)} · {row.trackTitle}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <div className="inline-flex flex-wrap items-center gap-1.5">
          <StatusBadge
            label={row.status === 'present' ? 'Present' : 'Absent'}
            tone={row.status === 'present' ? 'success' : 'danger'}
          />
          {row.excusedCorrection ? (
            <span className="rounded border border-[#DBEAFE] bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-medium text-[#2563EB]">
              Excused
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'method',
      header: 'Verification',
      render: (row) => {
        const label =
          row.verificationMethod === 'gps'
            ? 'GPS verified'
            : row.verificationMethod === 'online_code'
              ? '12-char code'
              : row.verificationMethod === 'teacher_excused'
                ? 'Instructor excused'
                : 'Window closed';
        return (
          <div className="text-xs text-[#64748B]">
            <p>{label}</p>
            {row.correctionReason ? (
              <p className="max-w-[200px] truncate text-[11px]">
                {row.correctionReason}
              </p>
            ) : null}
          </div>
        );
      },
    },
  ];

  const activePeriodRows =
    periodSubTab === 'monthly'
      ? report.monthlyTrends
      : periodSubTab === 'weekly'
        ? report.weeklyTrends
        : report.dailyTrends;

  return (
    <div className="space-y-6">
      {/* Scope Switcher & Export Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedFilter
            ariaLabel="Report access scope"
            value={scope}
            onChange={(val) => {
              const nextScope = val as ReportScope;
              setScope(nextScope);
              if (nextScope === 'assigned' && user?.uid) {
                setSelectedTeacherUid(user.uid);
              } else if (nextScope === 'all') {
                setSelectedTeacherUid('ALL');
              }
              setCurrentPage(1);
            }}
            options={[
              { value: 'all', label: 'All Classes' },
              { value: 'assigned', label: 'My Classes' },
            ]}
          />
          <Button
            size="sm"
            variant="outline"
            loading={syncingServer}
            onClick={() => void handleForceRefresh()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="outline"
            loading={exportingFormat === 'csv'}
            onClick={() => void handleExport('csv')}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            loading={exportingFormat === 'xlsx'}
            onClick={() => void handleExport('xlsx')}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export Excel</span>
          </Button>
          <Button
            size="sm"
            variant="primary"
            loading={exportingFormat === 'pdf'}
            onClick={() => void handleExport('pdf')}
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export PDF</span>
          </Button>
        </div>
      </div>

      {/* Overview Statistics */}
      <StatGrid columns={4}>
        <StatCard
          label="Students (Approved / Registered)"
          value={`${report.overview.approvedStudents} / ${report.overview.totalRegisteredStudents}`}
          helper={
            canManageTeachers
              ? `${report.overview.totalTeachers} registered instructor${report.overview.totalTeachers === 1 ? '' : 's'}`
              : 'Active participant cohort'
          }
          icon={<Users className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Classes & Attendance Sessions"
          value={report.overview.totalClasses}
          helper={`${report.overview.totalAttendanceSessions} sessions · ${report.overview.totalAttendanceRecords} DB records`}
          icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Present & Excused"
          value={report.overview.presentCount}
          helper={`${report.overview.absentCount} absent · ${report.overview.excusedCount} excused`}
          tone="success"
          icon={<CheckSquare className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Overall Attendance Rate"
          value={
            report.overview.eligibleSessions > 0
              ? `${report.overview.attendancePercentage}%`
              : '—'
          }
          helper={`${report.distribution.frequentAbsenceStudents} student${report.distribution.frequentAbsenceStudents === 1 ? '' : 's'} with frequent absences`}
          tone="primary"
          icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
      </StatGrid>

      {/* Combined Filters Panel */}
      <SectionCard
        title="Report Filters"
        description={
          scope === 'assigned'
            ? 'Restricted strictly to classes assigned to your instructor account.'
            : 'Combine date range, period, class, subject, department, student, teacher, and status filters.'
        }
        action={
          hasActiveFilters ? (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB] hover:underline cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset All</span>
            </button>
          ) : null
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FormSelect
            label="Period Preset"
            value={period}
            onChange={(e) => {
              setPeriod(e.target.value as ReportPeriodPreset);
              setCurrentPage(1);
            }}
            options={[
              { value: 'all', label: 'All Dates' },
              { value: 'daily', label: 'Daily (Today)' },
              { value: 'weekly', label: 'Weekly (Last 7 Days)' },
              { value: 'monthly', label: 'Monthly (Current Month)' },
              { value: 'semester', label: 'Semester (Last 120 Days)' },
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
            label="Attendance Status"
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
          <FormSelect
            label="Class"
            value={selectedClassId}
            onChange={(e) => {
              setSelectedClassId(e.target.value);
              setCurrentPage(1);
            }}
            options={[
              { value: 'ALL', label: 'All Classes' },
              ...report.filterOptions.classes.map((c) => ({
                value: c.id,
                label: c.label,
              })),
            ]}
          />
          <FormSelect
            label="Subject / Track"
            value={selectedTrackId}
            onChange={(e) => {
              setSelectedTrackId(e.target.value);
              setCurrentPage(1);
            }}
            options={[
              { value: 'ALL', label: 'All Subjects / Tracks' },
              ...report.filterOptions.tracks.map((t) => ({
                value: t.id,
                label: t.label,
              })),
            ]}
          />
          <FormSelect
            label="Department"
            value={selectedDepartmentId}
            onChange={(e) => {
              setSelectedDepartmentId(e.target.value);
              setCurrentPage(1);
            }}
            options={[
              { value: 'ALL', label: 'All Departments' },
              ...report.filterOptions.departments.map((d) => ({
                value: d.id,
                label: d.label,
              })),
            ]}
          />
          <FormSelect
            label="Student"
            value={selectedStudentUid}
            onChange={(e) => {
              setSelectedStudentUid(e.target.value);
              setCurrentPage(1);
            }}
            options={[
              { value: 'ALL', label: 'All Approved Students' },
              ...report.filterOptions.students.map((s) => ({
                value: s.uid,
                label: s.label,
              })),
            ]}
          />
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {canManageTeachers ? (
            <FormSelect
              label="Teacher / Instructor"
              value={scope === 'assigned' && user?.uid ? user.uid : selectedTeacherUid}
              disabled={scope === 'assigned'}
              onChange={(e) => {
                setSelectedTeacherUid(e.target.value);
                setCurrentPage(1);
              }}
              options={
                scope === 'assigned' && user?.uid
                  ? [
                      {
                        value: user.uid,
                        label: `${user.displayName || user.email || 'You'} (Assigned Scope)`,
                      },
                    ]
                  : [
                      { value: 'ALL', label: 'All Instructors' },
                      ...report.filterOptions.teachers.map((t) => ({
                        value: t.uid,
                        label: t.label,
                      })),
                    ]
              }
            />
          ) : null}
          <div
            className={`${
              canManageTeachers ? 'sm:col-span-1 lg:col-span-3' : 'sm:col-span-2 lg:col-span-4'
            } flex flex-col justify-end min-w-0`}
          >
            <SearchInput
              value={searchTerm}
              onChange={(val) => {
                setSearchTerm(val);
                setCurrentPage(1);
              }}
              placeholder="Search student name, ID, department, class, or subject..."
              label="Search report data"
            />
          </div>
        </div>
      </SectionCard>

      {/* Analytics Visualizations */}
      <div className="grid gap-6 lg:grid-cols-2">
        <AttendanceOverviewVisual overview={report.overview} />
        <CohortDistributionCard distribution={report.distribution} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <MonthlyAttendanceTrendChart trends={report.monthlyTrends} />
        <ClassComparisonChart classes={report.byClass} />
        <SubjectComparisonChart subjects={report.bySubject} />
      </div>

      {/* Tabbed Detailed Summaries */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SegmentedFilter
            ariaLabel="Attendance report sections"
            value={activeTab}
            onChange={(val) => {
              setActiveTab(val as ReportViewTab);
              setCurrentPage(1);
            }}
            options={[
              {
                value: 'students',
                label: `Students (${report.byStudent.length})`,
              },
              {
                value: 'classes',
                label: `By Class (${report.byClass.length})`,
              },
              {
                value: 'subjects',
                label: `By Subject (${report.bySubject.length})`,
              },
              {
                value: 'departments',
                label: canManageTeachers ? 'Depts & Instructors' : 'Departments',
              },
              {
                value: 'periods',
                label: `Time Summaries`,
              },
              {
                value: 'records',
                label: `Records (${report.records.length})`,
              },
            ]}
          />

          {report.distribution.frequentAbsenceStudents > 0 ? (
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#DC2626] tabular-nums">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {report.distribution.frequentAbsenceStudents} student
                {report.distribution.frequentAbsenceStudents === 1 ? '' : 's'}{' '}
                flagged for frequent absences
              </span>
            </div>
          ) : null}
        </div>

        {activeTab === 'students' ? (
          <>
            <DataTable
              columns={studentColumns}
              data={paginatedStudents}
              rowKey={(row) => row.uid}
              loading={loading}
              caption="Participant attendance report summary"
              emptyState={
                <EmptyState
                  icon={<Users className="h-5 w-5" aria-hidden="true" />}
                  title="No matching participants"
                  description="Approved participants matching your current filters will appear here."
                />
              }
            />
            <Pagination
              currentPage={safePage}
              totalPages={totalPages}
              totalItems={report.byStudent.length}
              onPageChange={setCurrentPage}
            />
          </>
        ) : activeTab === 'classes' ? (
          <DataTable
            columns={classColumns}
            data={report.byClass}
            rowKey={(row) => row.classId}
            loading={loading}
            caption="Class-by-class attendance comparison"
            emptyState={
              <EmptyState
                icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
                title="No matching classes"
                description="Scheduled classes matching your selected filters will appear here."
              />
            }
          />
        ) : activeTab === 'subjects' ? (
          <DataTable
            columns={subjectColumns}
            data={report.bySubject}
            rowKey={(row) => row.trackId}
            loading={loading}
            caption="Subject and track attendance comparison"
            emptyState={
              <EmptyState
                icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
                title="No subject summaries yet"
                description="Subject attendance summaries appear as classes are scheduled."
              />
            }
          />
        ) : activeTab === 'departments' ? (
          <div className="space-y-6">
            <div className="space-y-3">
              <h3 className="font-display text-sm font-semibold text-[#102A43]">
                Attendance by Academic Department
              </h3>
              <DataTable
                columns={departmentColumns}
                data={report.byDepartment}
                rowKey={(row) => row.departmentId}
                loading={loading}
                caption="Department attendance comparison"
                emptyState={
                  <EmptyState
                    icon={<Users className="h-5 w-5" aria-hidden="true" />}
                    title="No department summaries yet"
                    description="Department breakdowns populate from approved participant placements."
                  />
                }
              />
            </div>

            {canManageTeachers && scope === 'all' ? (
              <div className="space-y-3">
                <h3 className="font-display text-sm font-semibold text-[#102A43]">
                  Attendance by Instructor
                </h3>
                <DataTable
                  columns={teacherColumns}
                  data={report.byTeacher}
                  rowKey={(row) => row.instructorUid}
                  loading={loading}
                  caption="Instructor attendance comparison"
                  emptyState={
                    <EmptyState
                      icon={<Users className="h-5 w-5" aria-hidden="true" />}
                      title="No instructor sessions yet"
                      description="Instructor summaries appear once classes are created."
                    />
                  }
                />
              </div>
            ) : null}
          </div>
        ) : activeTab === 'periods' ? (
          <div className="space-y-4">
            <SegmentedFilter
              ariaLabel="Time summary granularity"
              value={periodSubTab}
              onChange={(val) => setPeriodSubTab(val as PeriodSubTab)}
              options={[
                {
                  value: 'monthly',
                  label: `Monthly (${report.monthlyTrends.length})`,
                },
                {
                  value: 'weekly',
                  label: `Weekly (${report.weeklyTrends.length})`,
                },
                {
                  value: 'daily',
                  label: `Daily (${report.dailyTrends.length})`,
                },
              ]}
            />
            <DataTable
              columns={periodColumns}
              data={activePeriodRows}
              rowKey={(row) => row.key}
              loading={loading}
              caption="Time-period attendance summaries"
              emptyState={
                <EmptyState
                  icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
                  title="No period summaries yet"
                  description="Daily, weekly, and monthly summaries populate as classes run."
                />
              }
            />
          </div>
        ) : (
          <>
            <DataTable
              columns={recordColumns}
              data={paginatedRecords}
              rowKey={(row) => row.id}
              loading={loading}
              caption="Detailed attendance records"
              emptyState={
                <EmptyState
                  icon={<CheckSquare className="h-5 w-5" aria-hidden="true" />}
                  title="No matching attendance records"
                  description="Adjust your active filters or wait for scheduled sessions to conclude."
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
        )}
      </div>
    </div>
  );
}
