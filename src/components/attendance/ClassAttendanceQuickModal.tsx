import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { CheckCircle2, Users, XCircle } from 'lucide-react';
import { deduplicateAttendanceRecords } from '../../../shared/attendance';
import { formatLagosDateDisplay } from '../../../shared/classSchedule';
import { useToast } from '../../context/toastContext';
import { auth, db } from '../../lib/firebase';
import { correctAttendanceToExcused } from '../../services/teacherService';
import { parseApiResponse } from '../../utils/apiResponse';
import type {
  AttendanceRecord,
  ClassRecord,
  StudentProfile,
} from '../../types/programme';
import { getReadableAuthError } from '../../utils/firebaseErrors';
import { AlertBanner, Button, Modal, SegmentedFilter, StatusBadge } from '../ui';

interface ClassAttendanceQuickModalProps {
  open: boolean;
  classItem: ClassRecord | null;
  attendance: AttendanceRecord[];
  profiles: StudentProfile[];
  onClose: () => void;
}

type QuickStatusFilter = 'ALL' | 'present' | 'absent';

const EXCUSE_PRESETS = [
  'Medical / Sick',
  'Official Excuse',
  'Verified Present',
] as const;

function getCombinedFullName(
  record: AttendanceRecord,
  profile?: StudentProfile
): string {
  const parts = [profile?.firstName, profile?.middleName, profile?.surname]
    .map((part) => (part ?? '').trim())
    .filter(Boolean);
  if (parts.length > 0) {
    return parts.join(' ');
  }
  if (profile?.fullName?.trim()) {
    return profile.fullName.trim();
  }
  return record.studentName.trim() || 'Student';
}

export function ClassAttendanceQuickModal({
  open,
  classItem,
  attendance,
  profiles,
  onClose,
}: ClassAttendanceQuickModalProps) {
  const { showToast } = useToast();
  const [statusFilter, setStatusFilter] = useState<QuickStatusFilter>('ALL');
  const [excuseTargetId, setExcuseTargetId] = useState<string | null>(null);
  const [excuseReason, setExcuseReason] = useState('');
  const [excuseError, setExcuseError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [fallbackState, setFallbackState] = useState<{
    classId: string | null;
    records: AttendanceRecord[];
  }>({ classId: null, records: [] });

  const liveClassAttendanceCount = useMemo(() => {
    if (!classItem) return 0;
    let count = 0;
    for (const record of attendance) {
      if (record.classId === classItem.id) count += 1;
    }
    return count;
  }, [attendance, classItem]);

  useEffect(() => {
    if (!open || !classItem || liveClassAttendanceCount > 0) {
      return;
    }

    let cancelled = false;
    const targetClassId = classItem.id;

    const loadClassAttendance = async () => {
      try {
        if (auth?.currentUser) {
          const idToken = await auth.currentUser.getIdToken();
          const response = await fetch(
            `/api/teacher/attendance?classId=${encodeURIComponent(targetClassId)}`,
            {
              headers: {
                Authorization: `Bearer ${idToken}`,
              },
            }
          );
          const parsed = await parseApiResponse<{
            records?: AttendanceRecord[];
          }>(response);
          if (parsed.ok && Array.isArray(parsed.data?.records)) {
            if (!cancelled) {
              setFallbackState({
                classId: targetClassId,
                records: parsed.data.records,
              });
            }
            return;
          }
          if (
            parsed.code &&
            parsed.code !== 'ADMIN_NOT_CONFIGURED' &&
            parsed.code !== 'API_UNAVAILABLE'
          ) {
            if (!cancelled) {
              setFallbackState({ classId: targetClassId, records: [] });
            }
            return;
          }
        }

        if (!db) {
          if (!cancelled) {
            setFallbackState({ classId: targetClassId, records: [] });
          }
          return;
        }

        const snap = await getDocs(
          query(
            collection(db, 'attendance'),
            where('classId', '==', targetClassId),
            limit(400)
          )
        );
        if (cancelled) return;
        const loaded = snap.docs.map((docSnap) => ({
          ...(docSnap.data() as AttendanceRecord),
          id: docSnap.id,
        }));
        setFallbackState({ classId: targetClassId, records: loaded });
      } catch {
        if (!cancelled) {
          setFallbackState({ classId: targetClassId, records: [] });
        }
      }
    };

    void loadClassAttendance();

    return () => {
      cancelled = true;
    };
  }, [open, classItem, liveClassAttendanceCount]);

  const loadingFallback = Boolean(
    open &&
      classItem &&
      db &&
      liveClassAttendanceCount === 0 &&
      fallbackState.classId !== classItem.id
  );

  const fallbackRecords = useMemo(
    () =>
      classItem && fallbackState.classId === classItem.id
        ? fallbackState.records
        : [],
    [classItem, fallbackState]
  );

  const profileLookup = useMemo(() => {
    const map = new Map<string, StudentProfile>();
    for (const profile of profiles) {
      map.set(profile.uid, profile);
    }
    return map;
  }, [profiles]);

  const classRows = useMemo(() => {
    if (!classItem) return [];
    const sourceRecords =
      liveClassAttendanceCount > 0 ? attendance : fallbackRecords;
    const deduped = deduplicateAttendanceRecords(sourceRecords).filter(
      (record) => record.classId === classItem.id
    );
    return deduped
      .map((record) => ({
        record,
        fullName: getCombinedFullName(record, profileLookup.get(record.studentUid)),
      }))
      .sort((a, b) => {
        if (a.record.status !== b.record.status) {
          return a.record.status === 'present' ? -1 : 1;
        }
        return a.fullName.localeCompare(b.fullName);
      });
  }, [
    attendance,
    classItem,
    fallbackRecords,
    liveClassAttendanceCount,
    profileLookup,
  ]);

  const counts = useMemo(() => {
    let present = 0;
    let absent = 0;
    for (const item of classRows) {
      if (item.record.status === 'present') {
        present += 1;
      } else {
        absent += 1;
      }
    }
    return {
      total: classRows.length,
      present,
      absent,
    };
  }, [classRows]);

  const visibleRows = useMemo(() => {
    if (statusFilter === 'ALL') return classRows;
    return classRows.filter((item) => item.record.status === statusFilter);
  }, [classRows, statusFilter]);

  const handleClose = () => {
    if (savingId) return;
    setStatusFilter('ALL');
    setExcuseTargetId(null);
    setExcuseReason('');
    setExcuseError(null);
    setFallbackState({ classId: null, records: [] });
    onClose();
  };

  const openExcuseBox = (recordId: string) => {
    setExcuseTargetId(recordId);
    setExcuseReason('Official Excuse');
    setExcuseError(null);
  };

  const handleSubmitExcuse = async (record: AttendanceRecord, fullName: string) => {
    const trimmed = excuseReason.trim();
    if (trimmed.length < 3) {
      setExcuseError('Enter a brief excuse reason (minimum 3 characters).');
      return;
    }

    setExcuseError(null);
    setSavingId(record.id);
    try {
      const res = await correctAttendanceToExcused({
        recordId: record.id,
        reason: trimmed,
      });
      setFallbackState((prev) => ({
        ...prev,
        records: prev.records.map((item) =>
          item.id === record.id
            ? {
                ...item,
                status: 'present',
                excusedCorrection: true,
                correctionReason: trimmed,
                correctedAt: res.correctedAt,
              }
            : item
        ),
      }));
      showToast({
        tone: 'success',
        title: 'Absence excused',
        description: `${fullName} is now marked Present (Excused).`,
      });
      setExcuseTargetId(null);
      setExcuseReason('');
    } catch (error) {
      setExcuseError(getReadableAuthError(error));
    } finally {
      setSavingId(null);
    }
  };

  return (
    <Modal
      open={open && Boolean(classItem)}
      onClose={handleClose}
      title={classItem ? classItem.title : 'Class Attendance'}
      description={
        classItem
          ? `${formatLagosDateDisplay(classItem.scheduledDate)} · ${classItem.startTime}–${classItem.endTime} WAT`
          : undefined
      }
      size="md"
      footer={
        <Button variant="outline" onClick={handleClose} disabled={Boolean(savingId)}>
          Close
        </Button>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedFilter
            ariaLabel="Filter class attendance popup"
            value={statusFilter}
            onChange={(value) => setStatusFilter(value as QuickStatusFilter)}
            options={[
              { value: 'ALL', label: `All (${counts.total})` },
              { value: 'present', label: `Present (${counts.present})` },
              { value: 'absent', label: `Absent (${counts.absent})` },
            ]}
          />
          <div className="flex items-center gap-3 text-xs font-semibold tabular-nums">
            <span className="inline-flex items-center gap-1 text-[#16A34A]">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {counts.present} Present
            </span>
            <span className="inline-flex items-center gap-1 text-[#DC2626]">
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              {counts.absent} Absent
            </span>
          </div>
        </div>

        {visibleRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-10 text-center">
            <Users className="h-6 w-6 text-[#64748B]" aria-hidden="true" />
            <p className="mt-2 text-sm font-semibold text-[#102A43]">
              {loadingFallback
                ? 'Loading attendance records...'
                : counts.total === 0
                  ? 'No attendance records yet'
                  : 'No students in this filter'}
            </p>
            <p className="mt-1 text-xs text-[#64748B]">
              {loadingFallback
                ? 'Fetching archived records for this class session.'
                : counts.total === 0
                  ? 'Records appear here once students check in or absences are recorded.'
                  : 'Switch between All, Present, or Absent to view other students.'}
            </p>
          </div>
        ) : (
          <div className="max-h-[54vh] overflow-y-auto overscroll-contain rounded-xl border border-[#E2E8F0] bg-white divide-y divide-[#E2E8F0]">
            {visibleRows.map(({ record, fullName }) => {
              const isPresent = record.status === 'present';
              const isExcusing = excuseTargetId === record.id;
              const isSaving = savingId === record.id;

              return (
                <div key={record.id} className="px-3.5 py-2.5">
                  <div className="flex items-center justify-between gap-2.5">
                    <p className="min-w-0 flex-1 text-sm font-semibold text-[#172033] break-words">
                      {fullName}
                    </p>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isPresent ? (
                        <>
                          <StatusBadge label="Present" tone="success" />
                          {record.excusedCorrection ? (
                            <StatusBadge label="Excused" tone="info" />
                          ) : null}
                        </>
                      ) : (
                        <>
                          <StatusBadge label="Absent" tone="danger" />
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openExcuseBox(record.id)}
                            disabled={Boolean(savingId)}
                            className="min-h-[30px] px-2.5 py-1 text-xs"
                          >
                            Excuse
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {!isPresent && isExcusing ? (
                    <div className="mt-2.5 space-y-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                      {excuseError ? (
                        <AlertBanner tone="error" message={excuseError} />
                      ) : null}
                      <div className="flex flex-wrap gap-1.5">
                        {EXCUSE_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setExcuseReason(preset);
                              if (excuseError) setExcuseError(null);
                            }}
                            className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                              excuseReason === preset
                                ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]'
                                : 'border-[#E2E8F0] bg-white text-[#475569] hover:text-[#172033]'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <input
                        type="text"
                        value={excuseReason}
                        onChange={(e) => {
                          setExcuseReason(e.target.value);
                          if (excuseError) setExcuseError(null);
                        }}
                        placeholder="Reason for excuse..."
                        className="block w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-sm text-[#172033] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setExcuseTargetId(null);
                            setExcuseError(null);
                          }}
                          disabled={isSaving}
                        >
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          loading={isSaving}
                          onClick={() => void handleSubmitExcuse(record, fullName)}
                        >
                          Confirm Excuse
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
