import { useMemo, useState } from 'react';
import { CheckCircle2, CheckSquare, XCircle } from 'lucide-react';
import {
  DataTable,
  EmptyState,
  Pagination,
  StatCard,
  StatGrid,
  StatusBadge,
  type DataColumn,
} from '../../components/ui';
import { calculateAttendanceSummary } from '../../services/studentService';
import type { AttendanceRecord, ClassRecord } from '../../types/programme';

const PAGE_SIZE = 10;

interface StudentAttendanceSectionProps {
  records: AttendanceRecord[];
  classes: ClassRecord[];
}

function formatDateDisplay(value?: string): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function StudentAttendanceSection({
  records,
  classes,
}: StudentAttendanceSectionProps) {
  const [currentPage, setCurrentPage] = useState(1);

  const summary = useMemo(
    () => calculateAttendanceSummary(records, classes),
    [records, classes]
  );

  const classMap = useMemo(() => {
    const map = new Map<string, ClassRecord>();
    for (const cls of classes) {
      map.set(cls.id, cls);
    }
    return map;
  }, [classes]);

  const totalPages = Math.max(1, Math.ceil(records.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRecords = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return records.slice(start, start + PAGE_SIZE);
  }, [records, safePage]);

  const columns: Array<DataColumn<AttendanceRecord>> = [
    {
      key: 'classTitle',
      header: 'Class Title',
      render: (row) => {
        const linkedClass = classMap.get(row.classId);
        return (
          <span className="font-medium text-[#172033]">
            {row.classTitle || linkedClass?.title || 'WEBDEV Class Session'}
          </span>
        );
      },
    },
    {
      key: 'classDate',
      header: 'Date',
      render: (row) => {
        const linkedClass = classMap.get(row.classId);
        return (
          <span className="text-xs text-[#64748B] whitespace-nowrap">
            {formatDateDisplay(
              row.classDate || linkedClass?.scheduledDate || row.markedAt
            )}
          </span>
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

  return (
    <div className="space-y-6">
      <StatGrid columns={4}>
        <StatCard
          label="Attendance Percentage"
          value={`${summary.percentage}%`}
          helper="Present ÷ Total Held Classes × 100"
          tone="primary"
          icon={<CheckSquare className="h-5 w-5" aria-hidden="true" />}
        />
        <StatCard
          label="Present"
          value={summary.presentCount}
          helper={
            summary.excusedCorrectedCount > 0
              ? `Includes ${summary.excusedCorrectedCount} excused correction${
                  summary.excusedCorrectedCount === 1 ? '' : 's'
                }`
              : 'Official Present records'
          }
          tone="success"
          icon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
        />
        <StatCard
          label="Absent"
          value={summary.absentCount}
          helper="Official Absent records"
          tone="danger"
          icon={<XCircle className="h-5 w-5" aria-hidden="true" />}
        />
        <StatCard
          label="Total Held Classes"
          value={summary.heldClassesCount}
          helper="Completed programme sessions"
        />
      </StatGrid>

      <DataTable
        columns={columns}
        data={paginatedRecords}
        rowKey={(row) => row.id}
        caption="Your official WEBDEV attendance history"
        emptyState={
          <EmptyState
            icon={<CheckSquare className="h-5 w-5" aria-hidden="true" />}
            title="No attendance records yet"
            description="Your attendance records will appear here after classes are held."
          />
        }
      />

      <Pagination
        currentPage={safePage}
        totalPages={totalPages}
        totalItems={records.length}
        onPageChange={setCurrentPage}
      />
    </div>
  );
}
