import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  ClipboardCheck,
  ShieldCheck,
  UserCheck,
  UserX,
} from 'lucide-react';
import {
  AlertBanner,
  Button,
  DataTable,
  EmptyState,
  FilterBar,
  FormSelect,
  Modal,
  SearchInput,
  SegmentedFilter,
  StatCard,
  StatGrid,
  StatusBadge,
  type DataColumn,
} from '../../components/ui';
import { useToast } from '../../context/toastContext';
import { correctAttendanceToExcused } from '../../services/teacherService';
import type {
  AttendanceRecord,
  ClassRecord,
  StudentProfile,
} from '../../types/programme';
import { formatTeacherDateTime } from '../../utils/auditFormatting';
import { getReadableAuthError } from '../../utils/firebaseErrors';

interface TeacherAttendanceSectionProps {
  attendance: AttendanceRecord[];
  classes: ClassRecord[];
  profiles: StudentProfile[];
  loading: boolean;
}

type AttendanceFilter = 'ALL' | 'present' | 'absent' | 'excused';

export function TeacherAttendanceSection({
  attendance,
  classes,
  profiles,
  loading,
}: TeacherAttendanceSectionProps) {
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialClassId = searchParams.get('classId') ?? 'ALL';

  const [selectedClassId, setSelectedClassId] = useState<string>(initialClassId);
  const [statusFilter, setStatusFilter] = useState<AttendanceFilter>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  // Excused correction modal
  const [correctTarget, setCorrectTarget] = useState<AttendanceRecord | null>(
    null
  );
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [savingCorrection, setSavingCorrection] = useState(false);

  const profileLookup = useMemo(() => {
    const map = new Map<string, StudentProfile>();
    for (const item of profiles) {
      map.set(item.uid, item);
    }
    return map;
  }, [profiles]);

  const classLookup = useMemo(() => {
    const map = new Map<string, ClassRecord>();
    for (const item of classes) {
      map.set(item.id, item);
    }
    return map;
  }, [classes]);

  const classScopedRecords = useMemo(() => {
    if (selectedClassId === 'ALL') return attendance;
    return attendance.filter((item) => item.classId === selectedClassId);
  }, [attendance, selectedClassId]);

  const stats = useMemo(() => {
    let present = 0;
    let absent = 0;
    let excused = 0;
    for (const item of classScopedRecords) {
      if (item.status === 'present') {
        present += 1;
        if (item.excusedCorrection) excused += 1;
      } else if (item.status === 'absent') {
        absent += 1;
      }
    }
    return {
      total: classScopedRecords.length,
      present,
      absent,
      excused,
    };
  }, [classScopedRecords]);

  const filteredRecords = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return classScopedRecords.filter((record) => {
      if (statusFilter === 'present' && record.status !== 'present') {
        return false;
      }
      if (statusFilter === 'absent' && record.status !== 'absent') {
        return false;
      }
      if (
        statusFilter === 'excused' &&
        !(record.status === 'present' && record.excusedCorrection)
      ) {
        return false;
      }
      if (!query) return true;
      const profile = profileLookup.get(record.studentUid);
      const classItem = classLookup.get(record.classId);
      const haystack = [
        record.studentName,
        profile?.studentId ?? '',
        profile?.email ?? '',
        record.classTitle ?? classItem?.title ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [classScopedRecords, statusFilter, searchTerm, profileLookup, classLookup]);

  const handleClassChange = (value: string) => {
    setSelectedClassId(value);
    if (value === 'ALL') {
      searchParams.delete('classId');
    } else {
      searchParams.set('classId', value);
    }
    setSearchParams(searchParams, { replace: true });
  };

  const openCorrectionModal = (record: AttendanceRecord) => {
    setCorrectTarget(record);
    setCorrectionReason('');
    setCorrectionError(null);
  };

  const handleConfirmExcusedCorrection = async () => {
    if (!correctTarget) return;
    if (correctionReason.trim().length < 3) {
      setCorrectionError('Enter an excuse reason (minimum 3 characters).');
      return;
    }

    setCorrectionError(null);
    setSavingCorrection(true);
    try {
      await correctAttendanceToExcused({
        recordId: correctTarget.id,
        reason: correctionReason.trim(),
      });
      showToast({
        tone: 'success',
        title: 'Attendance updated',
        description: `${correctTarget.studentName} marked Present (Excused).`,
      });
      setCorrectTarget(null);
    } catch (error) {
      setCorrectionError(getReadableAuthError(error));
    } finally {
      setSavingCorrection(false);
    }
  };

  const columns: Array<DataColumn<AttendanceRecord>> = [
    {
      key: 'student',
      header: 'Student',
      render: (row) => {
        const student = profileLookup.get(row.studentUid);
        return (
          <div className="min-w-[160px]">
            <p className="font-medium text-[#172033]">
              {student?.fullName || row.studentName}
            </p>
            <p className="font-mono text-xs text-[#64748B]">
              {student?.studentId || '—'}
            </p>
          </div>
        );
      },
    },
    {
      key: 'class',
      header: 'Class',
      render: (row) => {
        const classInfo = classLookup.get(row.classId);
        return (
          <div className="min-w-[160px]">
            <p className="text-xs font-medium text-[#172033]">
              {row.classTitle || classInfo?.title || 'Programme Session'}
            </p>
            <p className="text-xs text-[#64748B]">
              {row.classDate || classInfo?.scheduledDate || '—'}
            </p>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            label={
              row.status === 'present'
                ? row.excusedCorrection
                  ? 'Present (Excused)'
                  : 'Present'
                : 'Absent'
            }
            tone={
              row.status === 'present'
                ? row.excusedCorrection
                  ? 'info'
                  : 'success'
                : 'danger'
            }
          />
          {row.correctionReason ? (
            <span className="text-xs text-[#64748B]">
              {row.correctionReason}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'recorded',
      header: 'Recorded',
      render: (row) => (
        <div className="text-xs text-[#64748B] whitespace-nowrap">
          <p>{formatTeacherDateTime(row.correctedAt || row.markedAt)}</p>
          <p>{row.markedBy === 'teacher' ? 'Instructor' : 'Check-in'}</p>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (row) =>
        row.status === 'absent' ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => openCorrectionModal(row)}
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Mark Excused</span>
          </Button>
        ) : (
          <span className="text-xs text-[#64748B]">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <StatGrid columns={4}>
        <StatCard
          label="Total Records"
          value={stats.total}
          helper={selectedClassId === 'ALL' ? 'Across all classes' : 'Selected class'}
          icon={<ClipboardCheck className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Present"
          value={stats.present}
          tone="success"
          icon={<UserCheck className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Absent"
          value={stats.absent}
          tone="danger"
          icon={<UserX className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Excused Corrections"
          value={stats.excused}
          tone="primary"
          icon={<ShieldCheck className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
      </StatGrid>

      <div className="grid gap-4 sm:grid-cols-12 sm:items-end">
        <div className="sm:col-span-5">
          <FormSelect
            label="Filter by Class"
            value={selectedClassId}
            onChange={(e) => handleClassChange(e.target.value)}
            options={[
              { value: 'ALL', label: `All Classes (${classes.length})` },
              ...classes.map((c) => ({
                value: c.id,
                label: `${c.title} (${c.scheduledDate})`,
              })),
            ]}
          />
        </div>
        <div className="sm:col-span-7">
          <FilterBar>
            <div className="w-full sm:max-w-xs">
              <SearchInput
                value={searchTerm}
                onChange={setSearchTerm}
                placeholder="Search student name or ID..."
                label="Search attendance records"
              />
            </div>

            <SegmentedFilter
              ariaLabel="Filter attendance status"
              value={statusFilter}
              onChange={(val) => setStatusFilter(val as AttendanceFilter)}
              options={[
                { value: 'ALL', label: 'All' },
                { value: 'present', label: 'Present' },
                { value: 'absent', label: 'Absent' },
                { value: 'excused', label: 'Excused' },
              ]}
            />
          </FilterBar>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={filteredRecords}
        rowKey={(row) => row.id}
        loading={loading}
        caption="Student attendance records"
        emptyState={
          <EmptyState
            icon={<ClipboardCheck className="h-5 w-5" aria-hidden="true" />}
            title={
              attendance.length === 0
                ? 'No attendance records yet'
                : 'No matching attendance records'
            }
            description={
              attendance.length === 0
                ? 'Attendance check-ins will appear here once sessions are recorded.'
                : 'Try changing the selected class or status filter.'
            }
          />
        }
      />

      <Modal
        open={Boolean(correctTarget)}
        onClose={() => {
          if (!savingCorrection) setCorrectTarget(null);
        }}
        title="Correct Absent to Present (Excused)"
        description={
          correctTarget
            ? `${correctTarget.studentName} · ${correctTarget.classTitle || ''}`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setCorrectTarget(null)}
              disabled={savingCorrection}
            >
              Cancel
            </Button>
            <Button
              onClick={() => void handleConfirmExcusedCorrection()}
              loading={savingCorrection}
            >
              Mark Present (Excused)
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {correctionError ? (
            <AlertBanner tone="error" message={correctionError} />
          ) : null}

          <div>
            <label
              htmlFor="attendance-excuse-reason"
              className="block text-sm font-medium text-[#172033]"
            >
              Excuse Reason (Required)
            </label>
            <textarea
              id="attendance-excuse-reason"
              rows={3}
              value={correctionReason}
              onChange={(e) => {
                setCorrectionReason(e.target.value);
                if (correctionError) setCorrectionError(null);
              }}
              placeholder="Explain why this absence is excused..."
              className="mt-1.5 block w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#172033] placeholder:text-[#64748B]/70 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
