import { useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar,
  CheckSquare,
  Download,
  FileSpreadsheet,
  FileText,
  Users,
} from 'lucide-react';
import {
  deduplicateAttendanceRecords,
  getAttendanceWindowState,
  isStudentEligibleForClass,
} from '../../../shared/attendance';
import { useTrustedNow } from '../../hooks/useTrustedNow';
import {
  Button,
  DataTable,
  EmptyState,
  SearchInput,
  SectionCard,
  StatCard,
  StatGrid,
  type DataColumn,
} from '../../components/ui';
import type {
  AttendanceRecord,
  ClassRecord,
  StudentProfile,
} from '../../types/programme';

interface TeacherReportsSectionProps {
  profiles: StudentProfile[];
  classes: ClassRecord[];
  attendance: AttendanceRecord[];
  loading: boolean;
}

interface StudentAttendanceSummaryRow {
  uid: string;
  fullName: string;
  studentId: string;
  programmeName: string;
  present: number;
  absent: number;
  excused: number;
  rate: number;
}

export function TeacherReportsSection({
  profiles,
  classes,
  attendance,
  loading,
}: TeacherReportsSectionProps) {
  const trustedNowMs = useTrustedNow();
  const [searchTerm, setSearchTerm] = useState('');

  const approvedStudents = useMemo(
    () => profiles.filter((p) => p.accountStatus === 'APPROVED'),
    [profiles]
  );

  const cancelledClassIds = useMemo(
    () =>
      new Set(classes.filter((c) => c.status === 'cancelled').map((c) => c.id)),
    [classes]
  );

  const cleanAttendance = useMemo(
    () =>
      deduplicateAttendanceRecords(attendance).filter(
        (r) => !cancelledClassIds.has(r.classId)
      ),
    [attendance, cancelledClassIds]
  );

  const closedOrHeldClasses = useMemo(
    () =>
      classes.filter(
        (c) =>
          c.status !== 'cancelled' &&
          (getAttendanceWindowState(c, trustedNowMs).state === 'closed' ||
            c.status === 'completed' ||
            c.held === true)
      ),
    [classes, trustedNowMs]
  );

  const heldClassesCount = closedOrHeldClasses.length;

  const overallStats = useMemo(() => {
    const present = cleanAttendance.filter((r) => r.status === 'present').length;
    const absent = cleanAttendance.filter((r) => r.status === 'absent').length;
    const total = present + absent;
    const rate = total > 0 ? Math.round((present / total) * 100) : 0;
    return { total, present, absent, rate };
  }, [cleanAttendance]);

  const studentRows = useMemo<StudentAttendanceSummaryRow[]>(() => {
    const countsByUid = new Map<
      string,
      { present: number; absent: number; excused: number; classIds: Set<string> }
    >();

    for (const record of cleanAttendance) {
      const entry = countsByUid.get(record.studentUid) ?? {
        present: 0,
        absent: 0,
        excused: 0,
        classIds: new Set<string>(),
      };
      entry.classIds.add(record.classId);
      if (record.status === 'present') {
        entry.present += 1;
        if (record.excusedCorrection) entry.excused += 1;
      } else if (record.status === 'absent') {
        entry.absent += 1;
      }
      countsByUid.set(record.studentUid, entry);
    }

    return approvedStudents.map((student) => {
      const counts = countsByUid.get(student.uid) ?? {
        present: 0,
        absent: 0,
        excused: 0,
        classIds: new Set<string>(),
      };

      const eligibleIds = new Set<string>(counts.classIds);
      for (const cls of closedOrHeldClasses) {
        if (isStudentEligibleForClass(student, cls, trustedNowMs)) {
          eligibleIds.add(cls.id);
        }
      }
      const denom = eligibleIds.size;
      const rate =
        denom > 0 ? Math.min(100, Math.round((counts.present / denom) * 100)) : 0;
      return {
        uid: student.uid,
        fullName: student.fullName,
        studentId: student.studentId || '—',
        programmeName: student.academic?.programmeName || '—',
        present: counts.present,
        absent: counts.absent,
        excused: counts.excused,
        rate,
      };
    });
  }, [approvedStudents, cleanAttendance, closedOrHeldClasses, trustedNowMs]);

  const filteredRows = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return studentRows;
    return studentRows.filter((row) =>
      [row.fullName, row.studentId, row.programmeName]
        .join(' ')
        .toLowerCase()
        .includes(query)
    );
  }, [studentRows, searchTerm]);

  const columns: Array<DataColumn<StudentAttendanceSummaryRow>> = [
    {
      key: 'student',
      header: 'Student',
      render: (row) => (
        <div className="min-w-[160px]">
          <p className="font-medium text-[#172033]">{row.fullName}</p>
          <p className="font-mono text-xs text-[#64748B]">{row.studentId}</p>
        </div>
      ),
    },
    {
      key: 'programme',
      header: 'Programme',
      render: (row) => (
        <span className="text-xs text-[#64748B]">{row.programmeName}</span>
      ),
    },
    {
      key: 'present',
      header: 'Present',
      align: 'right',
      render: (row) => <span className="font-medium">{row.present}</span>,
    },
    {
      key: 'absent',
      header: 'Absent',
      align: 'right',
      render: (row) => <span>{row.absent}</span>,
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
        <span className="font-semibold text-[#102A43]">{row.rate}%</span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <StatGrid columns={4}>
        <StatCard
          label="Approved Students"
          value={approvedStudents.length}
          icon={<Users className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Completed Classes"
          value={heldClassesCount}
          helper={`${classes.length} total classes`}
          icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Recorded Check-ins"
          value={overallStats.total}
          helper={`${overallStats.present} present · ${overallStats.absent} absent`}
          icon={<CheckSquare className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Overall Rate"
          value={overallStats.total > 0 ? `${overallStats.rate}%` : '—'}
          tone="primary"
          icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
      </StatGrid>

      <SectionCard
        title="Attendance Report Exports"
        description="Download formatted cohort summaries as Excel spreadsheets or PDF documents."
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] text-[#2563EB]">
              <Download className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="text-xs leading-relaxed text-[#64748B]">
              <p className="font-medium text-[#172033]">
                Spreadsheet & PDF Report Exports
              </p>
              <p className="mt-0.5">
                Excel (.xlsx) and PDF report downloads will activate once scheduled attendance tracking is enabled.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" disabled>
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              <span>Export Excel</span>
            </Button>
            <Button variant="outline" size="sm" disabled>
              <FileText className="h-4 w-4" aria-hidden="true" />
              <span>Export PDF</span>
            </Button>
          </div>
        </div>
      </SectionCard>

      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-display text-base font-semibold text-[#102A43]">
            Participant Attendance Summary
          </h2>
          <div className="w-full sm:max-w-xs">
            <SearchInput
              value={searchTerm}
              onChange={setSearchTerm}
              placeholder="Filter by student or ID..."
              label="Filter report table"
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filteredRows}
          rowKey={(row) => row.uid}
          loading={loading}
          caption="Participant attendance report summary"
          emptyState={
            <EmptyState
              icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
              title="No approved participants to report"
              description="Approved students and their attendance summaries will appear here."
            />
          }
        />
      </div>
    </div>
  );
}
