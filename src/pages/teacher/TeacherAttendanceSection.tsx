import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  KeyRound,
  Radio,
  UserCheck,
  UserX,
} from 'lucide-react';
import {
  deduplicateAttendanceRecords,
  getAttendanceWindowState,
  isStudentEligibleForClass,
} from '../../../shared/attendance';
import {
  PROGRAMME_TIMEZONE_LABEL,
  formatLagosDateDisplay,
  getClassLifecyclePermissions,
  getLagosNow,
} from '../../../shared/classSchedule';
import { ClassAttendanceQuickModal } from '../../components/attendance/ClassAttendanceQuickModal';
import { OnlineAttendanceCodesModal } from '../../components/attendance/OnlineAttendanceCodesModal';
import {
  AlertBanner,
  Button,
  DataTable,
  EmptyState,
  FilterBar,
  FormSelect,
  Modal,
  SearchInput,
  SectionCard,
  SegmentedFilter,
  StatCard,
  StatGrid,
  StatusBadge,
  type DataColumn,
} from '../../components/ui';
import { useToast } from '../../context/toastContext';
import { useTrustedNow } from '../../hooks/useTrustedNow';
import { revokeOnlineAttendanceCode } from '../../services/attendanceService';
import { correctAttendanceToExcused } from '../../services/teacherService';
import type {
  AttendanceRecord,
  ClassRecord,
  OnlineAttendanceCodeRecord,
  StudentProfile,
} from '../../types/programme';
import { formatTeacherDateTime } from '../../utils/auditFormatting';
import { getClassCardVisualTheme } from '../../utils/classCardTheme';
import { getReadableAuthError } from '../../utils/firebaseErrors';

interface TeacherAttendanceSectionProps {
  attendance: AttendanceRecord[];
  attendanceCodes?: OnlineAttendanceCodeRecord[];
  classes: ClassRecord[];
  profiles: StudentProfile[];
  loading: boolean;
}

type AttendanceFilter = 'ALL' | 'present' | 'absent';
type AttendanceViewTab = 'records' | 'history' | 'codes';

interface ClassHistoryRow {
  classItem: ClassRecord;
  isOnline: boolean;
  windowState: ReturnType<typeof getAttendanceWindowState>['state'];
  eligibleCount: number;
  presentCount: number;
  absentCount: number;
  excusedCount: number;
  rate: number;
}

export function TeacherAttendanceSection({
  attendance,
  attendanceCodes = [],
  classes,
  profiles,
  loading,
}: TeacherAttendanceSectionProps) {
  const { showToast } = useToast();
  const trustedNowMs = useTrustedNow();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialClassId = searchParams.get('classId') ?? 'ALL';

  const [viewTab, setViewTab] = useState<AttendanceViewTab>('records');
  const [selectedClassId, setSelectedClassId] = useState<string>(initialClassId);
  const [selectedDate, setSelectedDate] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<AttendanceFilter>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  // Quick class attendance popup & online code manager modal
  const [quickRecordsClass, setQuickRecordsClass] =
    useState<ClassRecord | null>(null);
  const [codesModalClass, setCodesModalClass] = useState<ClassRecord | null>(
    null
  );
  const [revokingCodeId, setRevokingCodeId] = useState<string | null>(null);

  // Excused correction modal
  const [correctTarget, setCorrectTarget] = useState<AttendanceRecord | null>(
    null
  );
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [savingCorrection, setSavingCorrection] = useState(false);

  const lagosToday = getLagosNow(trustedNowMs).date;

  const approvedStudents = useMemo(
    () => profiles.filter((p) => p.accountStatus === 'APPROVED'),
    [profiles]
  );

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

  const cancelledClassIds = useMemo(
    () =>
      new Set(classes.filter((c) => c.status === 'cancelled').map((c) => c.id)),
    [classes]
  );

  const cleanAttendance = useMemo(
    () =>
      deduplicateAttendanceRecords(attendance)
        .filter((r) => !cancelledClassIds.has(r.classId))
        .sort((a, b) => {
          const tsA = Date.parse(a.correctedAt || a.markedAt || '') || 0;
          const tsB = Date.parse(b.correctedAt || b.markedAt || '') || 0;
          if (tsB !== tsA) return tsB - tsA;
          return (b.classDate || '').localeCompare(a.classDate || '');
        }),
    [attendance, cancelledClassIds]
  );

  const todayAndActiveClasses = useMemo(() => {
    return classes
      .filter((c) => {
        if (c.status === 'cancelled') return false;
        const win = getAttendanceWindowState(c, trustedNowMs);
        return c.scheduledDate === lagosToday || win.state === 'open';
      })
      .sort((a, b) =>
        `${b.scheduledDate}T${b.startTime}|${b.createdAt || ''}`.localeCompare(
          `${a.scheduledDate}T${a.startTime}|${a.createdAt || ''}`
        )
      );
  }, [classes, lagosToday, trustedNowMs]);

  const activeSessionsCount = useMemo(
    () =>
      classes.filter(
        (c) =>
          c.status !== 'cancelled' &&
          getAttendanceWindowState(c, trustedNowMs).state === 'open'
      ).length,
    [classes, trustedNowMs]
  );

  const availableDates = useMemo(() => {
    const dates = new Set<string>();
    for (const cls of classes) {
      if (cls.status !== 'cancelled' && cls.scheduledDate) {
        dates.add(cls.scheduledDate);
      }
    }
    return Array.from(dates).sort((a, b) => b.localeCompare(a));
  }, [classes]);

  const classScopedRecords = useMemo(() => {
    return cleanAttendance.filter((item) => {
      if (selectedClassId !== 'ALL' && item.classId !== selectedClassId) {
        return false;
      }
      const cls = classLookup.get(item.classId);
      const itemDate = item.classDate || cls?.scheduledDate || '';
      if (selectedDate !== 'ALL' && itemDate !== selectedDate) {
        return false;
      }
      return true;
    });
  }, [cleanAttendance, selectedClassId, selectedDate, classLookup]);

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
    const total = present + absent;
    const rate = total > 0 ? Math.round((present / total) * 100) : 0;
    return {
      total,
      present,
      absent,
      excused,
      rate,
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
      if (!query) return true;
      const profile = profileLookup.get(record.studentUid);
      const classItem = classLookup.get(record.classId);
      const haystack = [
        record.studentName,
        record.studentId ?? '',
        profile?.studentId ?? '',
        profile?.email ?? '',
        record.classTitle ?? classItem?.title ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [classScopedRecords, statusFilter, searchTerm, profileLookup, classLookup]);

  const classHistoryRows = useMemo<ClassHistoryRow[]>(() => {
    return classes
      .filter((cls) => cls.status !== 'cancelled')
      .filter(
        (cls) => selectedDate === 'ALL' || cls.scheduledDate === selectedDate
      )
      .sort((a, b) =>
        `${b.scheduledDate}T${b.startTime}`.localeCompare(
          `${a.scheduledDate}T${a.startTime}`
        )
      )
      .map((cls) => {
        const isOnline =
          cls.attendanceType === 'online' || cls.deliveryMode === 'virtual';
        const win = getAttendanceWindowState(cls, trustedNowMs);
        const classRecords = cleanAttendance.filter(
          (r) => r.classId === cls.id
        );
        const presentCount = classRecords.filter(
          (r) => r.status === 'present'
        ).length;
        const absentCount = classRecords.filter(
          (r) => r.status === 'absent'
        ).length;
        const excusedCount = classRecords.filter(
          (r) => r.status === 'present' && r.excusedCorrection === true
        ).length;

        const eligibleStudents = approvedStudents.filter((s) =>
          isStudentEligibleForClass(s, cls, trustedNowMs)
        );
        const eligibleCount = Math.max(
          eligibleStudents.length,
          presentCount + absentCount
        );
        const rate =
          eligibleCount > 0
            ? Math.min(100, Math.round((presentCount / eligibleCount) * 100))
            : 0;

        return {
          classItem: cls,
          isOnline,
          windowState: win.state,
          eligibleCount,
          presentCount,
          absentCount,
          excusedCount,
          rate,
        };
      });
  }, [classes, selectedDate, trustedNowMs, cleanAttendance, approvedStudents]);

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
        description: `${correctTarget.studentName} changed to Present with an Excused tag.`,
      });
      setCorrectTarget(null);
    } catch (error) {
      setCorrectionError(getReadableAuthError(error));
    } finally {
      setSavingCorrection(false);
    }
  };

  const handleQuickRevokeCode = async (code: OnlineAttendanceCodeRecord) => {
    setRevokingCodeId(code.id);
    try {
      await revokeOnlineAttendanceCode({ codeId: code.id });
      showToast({
        tone: 'info',
        title: 'Attendance code revoked',
        description: `${code.codeMask} is no longer accepted.`,
      });
    } catch (error) {
      showToast({
        tone: 'error',
        title: 'Unable to revoke code',
        description: getReadableAuthError(error),
      });
    } finally {
      setRevokingCodeId(null);
    }
  };

  const recordColumns: Array<DataColumn<AttendanceRecord>> = [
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
            <p className="font-mono text-xs text-[#64748B] tabular-nums">
              {student?.studentId || row.studentId || '—'}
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
        const mode =
          row.attendanceType === 'online' ||
          classInfo?.attendanceType === 'online' ||
          classInfo?.deliveryMode === 'virtual'
            ? 'Online'
            : 'Physical';
        return (
          <div className="min-w-[170px]">
            <p className="text-xs font-medium text-[#172033]">
              {row.classTitle || classInfo?.title || 'Programme Session'}
            </p>
            <p className="text-xs text-[#64748B] tabular-nums">
              {formatLagosDateDisplay(row.classDate || classInfo?.scheduledDate)}{' '}
              · {mode}
            </p>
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
            <div className="flex flex-wrap items-center gap-1.5">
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
            {row.correctionReason ? (
              <span className="max-w-[240px] truncate text-[11px] text-[#64748B]">
                {row.correctionReason}
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'verification',
      header: 'Recorded',
      render: (row) => {
        const methodLabel =
          row.verificationMethod === 'gps'
            ? typeof row.distanceMeters === 'number'
              ? `GPS (${row.distanceMeters}m)`
              : 'GPS verified'
            : row.verificationMethod === 'online_code'
              ? '12-char code'
              : row.verificationMethod === 'teacher_excused' ||
                  row.excusedCorrection
                ? 'Instructor excused'
                : row.verificationMethod === 'auto_absent'
                  ? 'Window closed'
                  : row.markedBy === 'teacher'
                    ? 'Instructor'
                    : 'Check-in';
        return (
          <div className="text-xs text-[#64748B] whitespace-nowrap tabular-nums">
            <p>{formatTeacherDateTime(row.correctedAt || row.markedAt)}</p>
            <p>{methodLabel}</p>
          </div>
        );
      },
    },
    {
      key: 'action',
      header: 'Correction',
      align: 'right',
      render: (row) => {
        const cls = classLookup.get(row.classId);
        const isCancelled = cls?.status === 'cancelled';
        return row.status === 'absent' && !isCancelled ? (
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
        );
      },
    },
  ];

  const historyColumns: Array<DataColumn<ClassHistoryRow>> = [
    {
      key: 'class',
      header: 'Class',
      render: (row) => (
        <div className="min-w-[180px]">
          <p className="font-medium text-[#172033]">{row.classItem.title}</p>
          <p className="text-xs text-[#64748B]">
            {row.isOnline ? 'Online (WhatsApp)' : 'Physical'} ·{' '}
            {formatLagosDateDisplay(row.classItem.scheduledDate)}
          </p>
        </div>
      ),
    },
    {
      key: 'window',
      header: 'Attendance Window',
      render: (row) => {
        const perms = getClassLifecyclePermissions(row.classItem, trustedNowMs);
        return (
          <div className="space-y-1 text-xs whitespace-nowrap tabular-nums">
            <p className="text-[#172033]">
              {row.classItem.attendanceOpensAt || row.classItem.startTime}–
              {row.classItem.attendanceClosesAt || row.classItem.endTime} WAT
            </p>
            <StatusBadge
              label={
                perms.isFinished
                  ? 'Finished'
                  : row.windowState === 'open'
                    ? 'Open Now'
                    : row.windowState === 'before_open'
                      ? 'Scheduled'
                      : 'Closed'
              }
              tone={
                row.windowState === 'open'
                  ? 'success'
                  : row.windowState === 'before_open'
                    ? 'info'
                    : 'neutral'
              }
            />
          </div>
        );
      },
    },
    {
      key: 'present',
      header: 'Present',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-[#16A34A] tabular-nums">
          {row.presentCount}
          {row.excusedCount > 0 ? (
            <span className="ml-1 text-[11px] font-normal text-[#2563EB]">
              ({row.excusedCount} exc.)
            </span>
          ) : null}
        </span>
      ),
    },
    {
      key: 'absent',
      header: 'Absent',
      align: 'right',
      render: (row) => (
        <span className="font-medium text-[#DC2626] tabular-nums">
          {row.absentCount}
        </span>
      ),
    },
    {
      key: 'rate',
      header: 'Rate',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-[#102A43] tabular-nums">
          {row.rate}%
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => {
        const perms = getClassLifecyclePermissions(row.classItem, trustedNowMs);
        return (
          <div className="flex items-center justify-end gap-1.5">
            {row.isOnline && perms.canManageAttendanceCodes ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setCodesModalClass(row.classItem)}
              >
                <KeyRound className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
                <span>Codes</span>
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              onClick={() => setQuickRecordsClass(row.classItem)}
            >
              <span>Records</span>
            </Button>
          </div>
        );
      },
    },
  ];

  const codeColumns: Array<DataColumn<OnlineAttendanceCodeRecord>> = [
    {
      key: 'codeMask',
      header: 'Code',
      render: (row) => (
        <div className="min-w-[140px]">
          <p className="font-mono text-xs font-semibold text-[#102A43]">
            {row.codeMask}
          </p>
          <p className="text-[11px] text-[#64748B]">{row.createdByName}</p>
        </div>
      ),
    },
    {
      key: 'class',
      header: 'Online Class',
      render: (row) => (
        <span className="text-xs font-medium text-[#172033]">
          {row.classTitle}
        </span>
      ),
    },
    {
      key: 'usage',
      header: 'Submissions',
      render: (row) => {
        const remaining =
          !row.isUnlimited && typeof row.maxUses === 'number'
            ? Math.max(0, row.maxUses - row.usedCount)
            : null;
        return (
          <span className="text-xs text-[#475569] tabular-nums">
            {row.isUnlimited
              ? `${row.usedCount} used · Unlimited`
              : `${row.usedCount} / ${row.maxUses} used (${remaining} left)`}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => {
        const expired =
          !row.revoked &&
          row.status === 'active' &&
          trustedNowMs > row.expiresAtMs;
        const label = row.revoked
          ? 'Revoked'
          : row.status === 'exhausted'
            ? 'Limit Reached'
            : expired
              ? 'Expired'
              : 'Active';
        const tone = row.revoked
          ? 'danger'
          : row.status === 'exhausted' || expired
            ? 'neutral'
            : 'success';
        return <StatusBadge label={label} tone={tone} />;
      },
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (row) => {
        const cls = classLookup.get(row.classId);
        const canManageCodes = cls
          ? getClassLifecyclePermissions(cls, trustedNowMs)
              .canManageAttendanceCodes
          : true;
        const expired = trustedNowMs > row.expiresAtMs;
        return (
          <div className="flex items-center justify-end gap-1.5">
            {cls ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setCodesModalClass(cls)}
              >
                <span>{canManageCodes ? 'Manage' : 'View'}</span>
              </Button>
            ) : null}
            {canManageCodes &&
            !row.revoked &&
            row.status === 'active' &&
            !expired ? (
              <Button
                size="sm"
                variant="danger"
                loading={revokingCodeId === row.id}
                onClick={() => void handleQuickRevokeCode(row)}
              >
                <span>Revoke</span>
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      {todayAndActiveClasses.length > 0 ? (
        <SectionCard
          title="Today's Classes & Active Attendance Sessions"
          description={`Live attendance monitoring in ${PROGRAMME_TIMEZONE_LABEL}.`}
        >
          <div className="space-y-3">
            {todayAndActiveClasses.map((cls) => {
              const perms = getClassLifecyclePermissions(cls, trustedNowMs);
              const isOnline =
                cls.attendanceType === 'online' ||
                cls.deliveryMode === 'virtual';
              const win = getAttendanceWindowState(cls, trustedNowMs);
              const theme = getClassCardVisualTheme(
                cls,
                undefined,
                trustedNowMs
              );
              const clsRecords = cleanAttendance.filter(
                (r) => r.classId === cls.id
              );
              const present = clsRecords.filter(
                (r) => r.status === 'present'
              ).length;
              const absent = clsRecords.filter(
                (r) => r.status === 'absent'
              ).length;
              const eligible = Math.max(
                approvedStudents.filter((s) =>
                  isStudentEligibleForClass(s, cls, trustedNowMs)
                ).length,
                present + absent
              );
              const rate =
                eligible > 0
                  ? Math.min(100, Math.round((present / eligible) * 100))
                  : 0;
              const activeCodeCount = attendanceCodes.filter(
                (c) =>
                  c.classId === cls.id &&
                  !c.revoked &&
                  c.status === 'active' &&
                  trustedNowMs <= c.expiresAtMs
              ).length;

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
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-display text-sm font-bold text-white drop-shadow-xs">
                          {cls.title}
                        </p>
                        <span className="inline-flex items-center rounded-md bg-white/95 px-2.5 py-0.5 text-xs font-bold text-[#102A43] shadow-xs">
                          {theme.statusLabel}
                        </span>
                      </div>
                      <p className={`text-xs font-medium tabular-nums ${theme.accentTextClassName}`}>
                        {isOnline ? 'Online (WhatsApp)' : 'Physical'} · Window{' '}
                        {cls.attendanceOpensAt || cls.startTime}–
                        {cls.attendanceClosesAt || cls.endTime} WAT · {present}{' '}
                        Present / {eligible} Eligible ({rate}%)
                        {isOnline && activeCodeCount > 0
                          ? ` · ${activeCodeCount} active code${activeCodeCount === 1 ? '' : 's'}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isOnline && perms.canManageAttendanceCodes ? (
                        <Button
                          size="sm"
                          variant={win.state === 'open' ? 'primary' : 'outline'}
                          onClick={() => setCodesModalClass(cls)}
                          className={
                            win.state === 'open'
                              ? 'bg-[#16A34A] text-white hover:bg-[#15803D] ring-2 ring-white/85 shadow-sm'
                              : 'border-white/50 bg-white/95 text-[#102A43] hover:bg-white shadow-xs'
                          }
                        >
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Generate Attendance Code</span>
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setQuickRecordsClass(cls)}
                        className="border-white/50 bg-white/95 text-[#102A43] hover:bg-white shadow-xs"
                      >
                        <span>View Records</span>
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedFilter
          ariaLabel="Attendance management view"
          value={viewTab}
          onChange={(val) => setViewTab(val as AttendanceViewTab)}
          options={[
            { value: 'records', label: `Attendance Records (${filteredRecords.length})` },
            { value: 'history', label: `Class History (${classHistoryRows.length})` },
            { value: 'codes', label: `Online Codes (${attendanceCodes.length})` },
          ]}
        />
        <p className="inline-flex items-center gap-1.5 text-xs text-[#64748B]">
          <Clock className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
          <span>{PROGRAMME_TIMEZONE_LABEL}</span>
        </p>
      </div>

      {viewTab === 'records' ? (
        <>
          <div className="grid gap-4 sm:grid-cols-12 sm:items-end">
            <div className="sm:col-span-4">
              <FormSelect
                label="Filter by Class"
                value={selectedClassId}
                onChange={(e) => handleClassChange(e.target.value)}
                options={[
                  { value: 'ALL', label: `All Classes (${classes.length})` },
                  ...classes
                    .filter((c) => c.status !== 'cancelled')
                    .sort((a, b) =>
                      `${b.scheduledDate}T${b.startTime}|${b.createdAt || ''}`.localeCompare(
                        `${a.scheduledDate}T${a.startTime}|${a.createdAt || ''}`
                      )
                    )
                    .map((c) => ({
                      value: c.id,
                      label: `${c.title} (${c.scheduledDate})`,
                    })),
                ]}
              />
            </div>
            <div className="sm:col-span-3">
              <FormSelect
                label="Filter by Date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                options={[
                  { value: 'ALL', label: 'All Dates' },
                  ...availableDates.map((dateStr) => ({
                    value: dateStr,
                    label: formatLagosDateDisplay(dateStr),
                  })),
                ]}
              />
            </div>
            <div className="sm:col-span-5">
              <FilterBar>
                <div className="w-full sm:flex-1">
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
                  ]}
                />
              </FilterBar>
            </div>
          </div>

          <DataTable
            columns={recordColumns}
            data={filteredRecords}
            rowKey={(row) => row.id}
            loading={loading}
            caption="Student attendance records"
            emptyState={
              <EmptyState
                icon={<ClipboardCheck className="h-5 w-5" aria-hidden="true" />}
                title={
                  cleanAttendance.length === 0
                    ? 'No attendance records yet'
                    : 'No matching attendance records'
                }
                description={
                  cleanAttendance.length === 0
                    ? 'Check-ins and finalized Absent entries will appear here automatically.'
                    : 'Try changing the selected class, date, status, or search filter.'
                }
              />
            }
          />
        </>
      ) : viewTab === 'history' ? (
        <div className="space-y-4">
          <div className="w-full sm:max-w-xs">
            <FormSelect
              label="Filter History by Date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              options={[
                { value: 'ALL', label: 'All Dates' },
                ...availableDates.map((dateStr) => ({
                  value: dateStr,
                  label: formatLagosDateDisplay(dateStr),
                })),
              ]}
            />
          </div>

          <DataTable
            columns={historyColumns}
            data={classHistoryRows}
            rowKey={(row) => row.classItem.id}
            loading={loading}
            caption="Class attendance history"
            emptyState={
              <EmptyState
                icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
                title="No class attendance history yet"
                description="Scheduled physical and online classes will appear here."
              />
            }
          />
        </div>
      ) : (
        <DataTable
          columns={codeColumns}
          data={attendanceCodes}
          rowKey={(row) => row.id}
          loading={loading}
          caption="Online class attendance codes"
          emptyState={
            <EmptyState
              icon={<KeyRound className="h-5 w-5" aria-hidden="true" />}
              title="No online attendance codes generated yet"
              description="Open an online class from Today's Classes or Class Management to generate a 12-character code."
            />
          }
        />
      )}

      <StatGrid columns={4}>
        <StatCard
          label="Today's Classes"
          value={todayAndActiveClasses.length}
          helper={`${activeSessionsCount} active attendance session${activeSessionsCount === 1 ? '' : 's'}`}
          icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Active Sessions"
          value={activeSessionsCount}
          helper="Open check-in windows"
          tone={activeSessionsCount > 0 ? 'primary' : 'default'}
          icon={<Radio className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Total Present"
          value={stats.present}
          helper={
            stats.excused > 0
              ? `Includes ${stats.excused} excused correction${stats.excused === 1 ? '' : 's'}`
              : `${stats.rate}% attendance rate`
          }
          tone="success"
          icon={<UserCheck className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Total Absent"
          value={stats.absent}
          helper={`${stats.total} total recorded entries`}
          tone="danger"
          icon={<UserX className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
      </StatGrid>

      {/* Excused Correction Modal */}
      <Modal
        open={Boolean(correctTarget)}
        onClose={() => {
          if (!savingCorrection) setCorrectTarget(null);
        }}
        title="Correct Absent to Present"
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
              Confirm Present (Excused)
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {correctionError ? (
            <AlertBanner tone="error" message={correctionError} />
          ) : null}

          <AlertBanner
            tone="info"
            message="The official status will change from Absent to Present with an Excused tag, and will count as Present in attendance statistics."
          />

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

      <OnlineAttendanceCodesModal
        open={Boolean(codesModalClass)}
        onClose={() => setCodesModalClass(null)}
        classItem={codesModalClass}
        codes={attendanceCodes}
      />

      <ClassAttendanceQuickModal
        open={Boolean(quickRecordsClass)}
        classItem={quickRecordsClass}
        attendance={attendance}
        profiles={profiles}
        onClose={() => setQuickRecordsClass(null)}
      />
    </div>
  );
}
