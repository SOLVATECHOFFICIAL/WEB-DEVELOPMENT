import { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  KeyRound,
  XCircle,
} from 'lucide-react';
import {
  deduplicateAttendanceRecords,
  getAttendanceWindowState,
} from '../../../shared/attendance';
import {
  PROGRAMME_TIMEZONE_LABEL,
  formatLagosDateDisplay,
  getLagosNow,
} from '../../../shared/classSchedule';
import { StudentCheckInModal } from '../../components/attendance/StudentCheckInModal';
import {
  Button,
  DataTable,
  EmptyState,
  Pagination,
  SectionCard,
  StatCard,
  StatGrid,
  StatusBadge,
  type DataColumn,
} from '../../components/ui';
import { useTrustedNow } from '../../hooks/useTrustedNow';
import { calculateAttendanceSummary } from '../../services/studentService';
import type {
  AttendanceRecord,
  ClassRecord,
  StudentProfile,
} from '../../types/programme';

const PAGE_SIZE = 10;

interface StudentAttendanceSectionProps {
  records: AttendanceRecord[];
  classes: ClassRecord[];
  profile?: StudentProfile | null;
}

export function StudentAttendanceSection({
  records,
  classes,
  profile,
}: StudentAttendanceSectionProps) {
  const trustedNowMs = useTrustedNow();
  const [currentPage, setCurrentPage] = useState(1);
  const [checkInClass, setCheckInClass] = useState<ClassRecord | null>(null);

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
  const todaysClasses = useMemo(() => {
    return classes
      .filter((c) => {
        if (c.status === 'cancelled') return false;
        const win = getAttendanceWindowState(c, trustedNowMs);
        return c.scheduledDate === lagosToday || win.state === 'open';
      })
      .sort((a, b) =>
        `${a.scheduledDate}T${a.startTime}`.localeCompare(
          `${b.scheduledDate}T${b.startTime}`
        )
      );
  }, [classes, lagosToday, trustedNowMs]);

  const totalPages = Math.max(1, Math.ceil(cleanRecords.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRecords = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return cleanRecords.slice(start, start + PAGE_SIZE);
  }, [cleanRecords, safePage]);

  const columns: Array<DataColumn<AttendanceRecord>> = [
    {
      key: 'classTitle',
      header: 'Class',
      render: (row) => {
        const linkedClass = classMap.get(row.classId);
        const isOnline =
          row.attendanceType === 'online' ||
          linkedClass?.attendanceType === 'online' ||
          linkedClass?.deliveryMode === 'virtual';
        return (
          <div className="min-w-[180px]">
            <p className="font-medium text-[#172033]">
              {row.classTitle || linkedClass?.title || 'WEBDEV Class Session'}
            </p>
            <p className="text-xs text-[#64748B]">
              {isOnline ? 'Online (WhatsApp)' : 'Physical Classroom'}
            </p>
          </div>
        );
      },
    },
    {
      key: 'classDate',
      header: 'Date',
      render: (row) => {
        const linkedClass = classMap.get(row.classId);
        return (
          <span className="text-xs text-[#64748B] whitespace-nowrap tabular-nums">
            {formatLagosDateDisplay(
              row.classDate || linkedClass?.scheduledDate
            )}
          </span>
        );
      },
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
                : row.verificationMethod === 'auto_absent'
                  ? 'Window closed'
                  : 'Recorded';
        return <span className="text-xs text-[#64748B]">{label}</span>;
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
          helper="Present ÷ Total Eligible Classes × 100"
          tone="primary"
          icon={<CheckSquare className="h-5 w-5" aria-hidden="true" />}
        />
        <StatCard
          label="Present Classes"
          value={summary.presentCount}
          helper={
            summary.excusedCorrectedCount > 0
              ? `Includes ${summary.excusedCorrectedCount} excused correction${
                  summary.excusedCorrectedCount === 1 ? '' : 's'
                }`
              : 'Verified Present records'
          }
          tone="success"
          icon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
        />
        <StatCard
          label="Absent Classes"
          value={summary.absentCount}
          helper="Missed attendance windows"
          tone="danger"
          icon={<XCircle className="h-5 w-5" aria-hidden="true" />}
        />
        <StatCard
          label="Total Eligible Classes"
          value={summary.heldClassesCount}
          helper={
            summary.excusedCorrectedCount > 0
              ? `${summary.excusedCorrectedCount} Excused tag applied`
              : 'Excludes cancelled classes'
          }
          icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
        />
      </StatGrid>

      <SectionCard
        title="Today's Attendance"
        description={`Today's attendance status in ${PROGRAMME_TIMEZONE_LABEL}.`}
      >
        {todaysClasses.length === 0 ? (
          <p className="text-xs text-[#64748B]">
            No class attendance sessions scheduled for today.
          </p>
        ) : (
          <div className="divide-y divide-[#E2E8F0]">
            {todaysClasses.map((cls) => {
              const isOnline =
                cls.attendanceType === 'online' ||
                cls.deliveryMode === 'virtual';
              const win = getAttendanceWindowState(cls, trustedNowMs);
              const existingRecord = recordByClassId.get(cls.id);

              return (
                <div
                  key={cls.id}
                  className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-[#172033]">
                        {cls.title}
                      </p>
                      <StatusBadge
                        label={isOnline ? 'Online' : 'Physical'}
                        tone={isOnline ? 'info' : 'neutral'}
                        withIcon={false}
                      />
                    </div>
                    <p className="inline-flex items-center gap-1.5 text-xs text-[#64748B] tabular-nums">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        Window {cls.attendanceOpensAt || cls.startTime}–
                        {cls.attendanceClosesAt || cls.endTime} WAT
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {existingRecord ? (
                      <div className="inline-flex items-center gap-1.5">
                        <StatusBadge
                          label={
                            existingRecord.status === 'present'
                              ? 'Present'
                              : 'Absent'
                          }
                          tone={
                            existingRecord.status === 'present'
                              ? 'success'
                              : 'danger'
                          }
                        />
                        {existingRecord.status === 'present' &&
                        existingRecord.excusedCorrection ? (
                          <span className="inline-flex items-center rounded border border-[#DBEAFE] bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-medium text-[#2563EB]">
                            Excused
                          </span>
                        ) : null}
                      </div>
                    ) : win.state === 'open' ? (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => setCheckInClass(cls)}
                      >
                        {isOnline ? (
                          <>
                            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Mark Online Attendance</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Mark Attendance</span>
                          </>
                        )}
                      </Button>
                    ) : (
                      <StatusBadge
                        label={
                          win.state === 'before_open'
                            ? `Opens ${cls.attendanceOpensAt || cls.startTime} WAT`
                            : 'Window Closed'
                        }
                        tone={win.state === 'before_open' ? 'info' : 'neutral'}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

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
        totalItems={cleanRecords.length}
        onPageChange={setCurrentPage}
      />

      <StudentCheckInModal
        open={Boolean(checkInClass)}
        onClose={() => setCheckInClass(null)}
        classItem={checkInClass}
        trustedNowMs={trustedNowMs}
      />
    </div>
  );
}
