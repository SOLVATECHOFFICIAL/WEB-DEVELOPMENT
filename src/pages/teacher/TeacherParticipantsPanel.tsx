import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import {
  AlertBanner,
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  FilterBar,
  FormInput,
  Modal,
  Pagination,
  SearchInput,
  SegmentedFilter,
  StatCard,
  StatGrid,
  StatusBadge,
  type DataColumn,
  type StatusTone,
} from '../../components/ui';
import { useToast } from '../../context/toastContext';
import {
  fetchAllStudentProfiles,
  fetchRecentAuditLogs,
  submitTeacherDecision,
  type TeacherDecisionAction,
} from '../../services/registrationService';
import { deleteStudentAccount } from '../../services/teacherService';
import type {
  AuditLogRecord,
  StudentAccountStatus,
  StudentProfile,
} from '../../types/programme';
import {
  describeAuditTarget,
  formatAuditActionLabel,
  formatTeacherDateTime,
} from '../../utils/auditFormatting';
import { getReadableAuthError } from '../../utils/firebaseErrors';

const PAGE_SIZE = 10;

type StatusFilterValue = 'ALL' | StudentAccountStatus;
type ViewMode = 'participants' | 'audit';

function getStatusBadgeMeta(status: StudentAccountStatus): {
  label: string;
  tone: StatusTone;
} {
  switch (status) {
    case 'APPROVED':
      return { label: 'Approved', tone: 'success' };
    case 'AWAITING_APPROVAL':
      return { label: 'Awaiting Approval', tone: 'info' };
    case 'EMAIL_VERIFICATION_PENDING':
      return { label: 'Email Unverified', tone: 'warning' };
    case 'REJECTED':
      return { label: 'Rejected', tone: 'danger' };
    case 'SUSPENDED':
      return { label: 'Suspended', tone: 'danger' };
    default:
      return { label: status, tone: 'neutral' };
  }
}

interface TeacherParticipantsPanelProps {
  profiles?: StudentProfile[];
  auditLogs?: AuditLogRecord[];
  loading?: boolean;
  onRefresh?: () => Promise<void> | void;
}

export function TeacherParticipantsPanel({
  profiles: sharedProfiles,
  auditLogs: sharedAuditLogs,
  loading: sharedLoading,
  onRefresh,
}: TeacherParticipantsPanelProps = {}) {
  const { showToast } = useToast();
  const isControlled = sharedProfiles !== undefined;

  const [viewMode, setViewMode] = useState<ViewMode>('participants');
  const [localProfiles, setLocalProfiles] = useState<StudentProfile[]>([]);
  const [localAuditLogs, setLocalAuditLogs] = useState<AuditLogRecord[]>([]);
  const [localLoading, setLocalLoading] = useState(!isControlled);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const profiles = sharedProfiles ?? localProfiles;
  const auditLogs = sharedAuditLogs ?? localAuditLogs;
  const loading = isControlled ? Boolean(sharedLoading) : localLoading;

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('ALL');
  const [currentPage, setCurrentPage] = useState(1);

  const [selectedStudent, setSelectedStudent] = useState<StudentProfile | null>(null);
  const [pendingAction, setPendingAction] = useState<TeacherDecisionAction | null>(
    null
  );
  const [actionReason, setActionReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);

  // Authorized backend account deletion state
  const [deleteTarget, setDeleteTarget] = useState<StudentProfile | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deletePhrase, setDeletePhrase] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingStudent, setDeletingStudent] = useState(false);

  const activeSelectedStudent = useMemo(() => {
    if (!selectedStudent) return null;
    return (
      profiles.find((item) => item.uid === selectedStudent.uid) ?? selectedStudent
    );
  }, [profiles, selectedStudent]);

  const loadData = useCallback(async (forceRefresh = false) => {
    setLocalLoading(true);
    setLoadError(null);
    try {
      const [fetchedProfiles, fetchedLogs] = await Promise.all([
        fetchAllStudentProfiles(forceRefresh),
        fetchRecentAuditLogs(forceRefresh),
      ]);
      setLocalProfiles(fetchedProfiles);
      setLocalAuditLogs(fetchedLogs);
      setSelectedStudent((current) =>
        current
          ? fetchedProfiles.find((item) => item.uid === current.uid) ?? null
          : null
      );
    } catch (error) {
      setLoadError(getReadableAuthError(error));
    } finally {
      setLocalLoading(false);
    }
  }, []);

  const handleManualRefresh = useCallback(async () => {
    setManualRefreshing(true);
    setLoadError(null);
    try {
      if (isControlled && onRefresh) {
        await onRefresh();
      } else {
        await loadData(true);
      }
    } catch (error) {
      setLoadError(getReadableAuthError(error));
    } finally {
      setManualRefreshing(false);
    }
  }, [isControlled, onRefresh, loadData]);

  useEffect(() => {
    if (isControlled) return undefined;
    let active = true;
    Promise.all([fetchAllStudentProfiles(), fetchRecentAuditLogs()])
      .then(([fetchedProfiles, fetchedLogs]) => {
        if (!active) return;
        setLocalProfiles(fetchedProfiles);
        setLocalAuditLogs(fetchedLogs);
      })
      .catch((error) => {
        if (active) {
          setLoadError(getReadableAuthError(error));
        }
      })
      .finally(() => {
        if (active) {
          setLocalLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [isControlled]);

  const stats = useMemo(() => {
    let awaiting = 0;
    let approved = 0;
    let flagged = 0;
    for (const item of profiles) {
      if (item.accountStatus === 'AWAITING_APPROVAL') awaiting += 1;
      else if (item.accountStatus === 'APPROVED') approved += 1;
      else if (
        item.accountStatus === 'REJECTED' ||
        item.accountStatus === 'SUSPENDED'
      ) {
        flagged += 1;
      }
    }
    return {
      total: profiles.length,
      awaiting,
      approved,
      flagged,
    };
  }, [profiles]);

  const filteredProfiles = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return profiles.filter((student) => {
      if (statusFilter !== 'ALL' && student.accountStatus !== statusFilter) {
        return false;
      }
      if (!query) return true;
      const haystack = [
        student.fullName,
        student.email,
        student.whatsappNumber,
        student.studentId ?? '',
        student.academic?.collegeCode ?? '',
        student.academic?.departmentName ?? '',
        student.academic?.programmeName ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [profiles, searchTerm, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredProfiles.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedProfiles = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredProfiles.slice(start, start + PAGE_SIZE);
  }, [filteredProfiles, safePage]);

  const openActionPrompt = (action: TeacherDecisionAction) => {
    setPendingAction(action);
    setActionReason('');
    setActionError(null);
  };

  const closeActionPrompt = () => {
    if (submittingAction) return;
    setPendingAction(null);
    setActionReason('');
    setActionError(null);
  };

  const executeDecision = async () => {
    if (!activeSelectedStudent || !pendingAction) return;

    const requiresReason =
      pendingAction === 'REJECT' ||
      pendingAction === 'REVERSE_REJECTION' ||
      pendingAction === 'SUSPEND';

    if (requiresReason && actionReason.trim().length < 3) {
      setActionError('Enter a clear administrative reason (minimum 3 characters).');
      return;
    }

    setActionError(null);
    setSubmittingAction(true);
    try {
      const result = await submitTeacherDecision({
        studentUid: activeSelectedStudent.uid,
        action: pendingAction,
        reason: requiresReason ? actionReason.trim() : undefined,
      });

      const toastTitle =
        pendingAction === 'APPROVE'
          ? `Approved · ${result.studentId ?? 'ID Assigned'}`
          : pendingAction === 'REJECT'
            ? 'Application rejected'
            : pendingAction === 'REVERSE_REJECTION'
              ? 'Rejection reversed'
              : pendingAction === 'SUSPEND'
                ? 'Student account suspended'
                : 'Student account restored';

      showToast({
        tone: pendingAction === 'REJECT' || pendingAction === 'SUSPEND' ? 'warning' : 'success',
        title: toastTitle,
        description: `${activeSelectedStudent.fullName} updated to ${result.accountStatus}.`,
      });

      setPendingAction(null);
      setActionReason('');
      if (!isControlled) {
        await loadData();
      }
    } catch (error) {
      setActionError(getReadableAuthError(error));
    } finally {
      setSubmittingAction(false);
    }
  };

  const openDeletePrompt = (student: StudentProfile) => {
    setDeleteTarget(student);
    setDeleteReason('');
    setDeletePhrase('');
    setDeleteError(null);
  };

  const closeDeletePrompt = () => {
    if (deletingStudent) return;
    setDeleteTarget(null);
    setDeleteReason('');
    setDeletePhrase('');
    setDeleteError(null);
  };

  const handleConfirmDeleteStudent = async () => {
    if (!deleteTarget) return;

    if (deleteReason.trim().length < 3) {
      setDeleteError('Provide an administrative reason (minimum 3 characters).');
      return;
    }

    if (deletePhrase.trim().toUpperCase() !== 'DELETE') {
      setDeleteError('Type DELETE to confirm permanent account removal.');
      return;
    }

    setDeleteError(null);
    setDeletingStudent(true);
    try {
      await deleteStudentAccount({
        studentUid: deleteTarget.uid,
        reason: deleteReason.trim(),
      });
      showToast({
        tone: 'warning',
        title: 'Student account deleted',
        description: `${deleteTarget.fullName} has been removed from WEBDEV.`,
      });
      setDeleteTarget(null);
      setSelectedStudent(null);
      if (!isControlled) {
        await loadData();
      }
    } catch (error) {
      setDeleteError(getReadableAuthError(error));
    } finally {
      setDeletingStudent(false);
    }
  };

  const participantColumns: Array<DataColumn<StudentProfile>> = [
    {
      key: 'applicant',
      header: 'Applicant',
      render: (row) => (
        <div className="min-w-[180px]">
          <p className="font-medium text-[#172033]">{row.fullName}</p>
          <p className="text-xs text-[#64748B]">{row.email}</p>
        </div>
      ),
    },
    {
      key: 'studentId',
      header: 'Student ID',
      render: (row) =>
        row.studentId ? (
          <span className="font-mono text-xs font-semibold text-[#102A43] tabular-nums">
            {row.studentId}
          </span>
        ) : (
          <span className="text-xs text-[#64748B]">Not assigned</span>
        ),
    },
    {
      key: 'placement',
      header: 'Academic Placement',
      render: (row) => (
        <div className="min-w-[210px]">
          <p className="text-xs font-medium text-[#172033]">
            {row.academic?.programmeName ?? 'Not recorded'}
          </p>
          <p className="text-xs text-[#64748B]">
            {row.academic
              ? `${row.academic.collegeCode} · ${row.academic.departmentName}`
              : '—'}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => {
        const badge = getStatusBadgeMeta(row.accountStatus);
        return <StatusBadge label={badge.label} tone={badge.tone} />;
      },
    },
    {
      key: 'submitted',
      header: 'Registered',
      render: (row) => (
        <span className="text-xs text-[#64748B] whitespace-nowrap">
          {formatTeacherDateTime(row.createdAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (row) => (
        <Button
          size="sm"
          variant={row.accountStatus === 'AWAITING_APPROVAL' ? 'primary' : 'outline'}
          onClick={(e) => {
            e.stopPropagation();
            setSelectedStudent(row);
          }}
        >
          Review
        </Button>
      ),
    },
  ];

  const profileLookupByUid = useMemo(() => {
    const map = new Map<string, StudentProfile>();
    for (const item of profiles) {
      map.set(item.uid, item);
    }
    return map;
  }, [profiles]);

  const auditColumns: Array<DataColumn<AuditLogRecord>> = [
    {
      key: 'timestamp',
      header: 'Timestamp',
      render: (row) => (
        <span className="text-xs text-[#64748B] whitespace-nowrap">
          {formatTeacherDateTime(row.timestamp)}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Event',
      render: (row) => (
        <span className="text-xs font-semibold text-[#172033]">
          {formatAuditActionLabel(row.action)}
        </span>
      ),
    },
    {
      key: 'actor',
      header: 'Actor',
      render: (row) => (
        <span className="text-xs text-[#64748B]">{row.actorEmail}</span>
      ),
    },
    {
      key: 'target',
      header: 'Details',
      render: (row) => (
        <p className="min-w-[200px] text-xs text-[#172033]">
          {describeAuditTarget(row, profileLookupByUid)}
        </p>
      ),
    },
  ];

  const isConfirmAction =
    pendingAction === 'APPROVE' || pendingAction === 'RESTORE';
  const isReasonAction =
    pendingAction === 'REJECT' ||
    pendingAction === 'REVERSE_REJECTION' ||
    pendingAction === 'SUSPEND';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedFilter
          ariaLabel="Participants view mode"
          value={viewMode}
          onChange={(val) => setViewMode(val as ViewMode)}
          options={[
            { value: 'participants', label: `Participants (${profiles.length})` },
            { value: 'audit', label: `Audit Trail (${auditLogs.length})` },
          ]}
        />

        <Button
          variant="outline"
          size="sm"
          onClick={() => void handleManualRefresh()}
          loading={loading || manualRefreshing}
        >
          {!(loading || manualRefreshing) ? (
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          ) : null}
          <span>
            {loading || manualRefreshing ? 'Refreshing...' : 'Refresh Records'}
          </span>
        </Button>
      </div>

      {loadError ? <AlertBanner tone="error" message={loadError} /> : null}

      <StatGrid columns={4}>
        <StatCard
          label="Total Applicants"
          value={stats.total}
          helper="Excludes teacher admin accounts"
          icon={<Users className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Awaiting Approval"
          value={stats.awaiting}
          helper="Verified email & ready for review"
          tone="primary"
          icon={<ClipboardList className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Approved Participants"
          value={stats.approved}
          helper="Active with WEBDEV Student ID"
          tone="success"
          icon={<UserCheck className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Rejected / Suspended"
          value={stats.flagged}
          helper="Blocked from student portal"
          tone="danger"
          icon={<UserX className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
      </StatGrid>

      {viewMode === 'participants' ? (
        <>
          <FilterBar>
            <div className="w-full sm:max-w-xs">
              <SearchInput
                value={searchTerm}
                onChange={(val) => {
                  setSearchTerm(val);
                  setCurrentPage(1);
                }}
                placeholder="Search name, email, ID, or programme..."
                label="Search student applications"
              />
            </div>

            <SegmentedFilter
              ariaLabel="Filter applicants by account status"
              value={statusFilter}
              onChange={(val) => {
                setStatusFilter(val as StatusFilterValue);
                setCurrentPage(1);
              }}
              options={[
                { value: 'ALL', label: 'All' },
                { value: 'AWAITING_APPROVAL', label: 'Awaiting Approval' },
                { value: 'EMAIL_VERIFICATION_PENDING', label: 'Unverified' },
                { value: 'APPROVED', label: 'Approved' },
                { value: 'REJECTED', label: 'Rejected' },
                { value: 'SUSPENDED', label: 'Suspended' },
              ]}
            />
          </FilterBar>

          <DataTable
            columns={participantColumns}
            data={paginatedProfiles}
            rowKey={(row) => row.uid}
            loading={loading}
            onRowClick={(row) => setSelectedStudent(row)}
            caption="Student participants and registration applications"
            emptyState={
              <EmptyState
                icon={<Users className="h-5 w-5" aria-hidden="true" />}
                title="No matching student records"
                description={
                  profiles.length === 0
                    ? 'Student applications will appear here as applicants register.'
                    : 'Adjust your search or status filter.'
                }
              />
            }
          />

          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            totalItems={filteredProfiles.length}
            onPageChange={setCurrentPage}
          />
        </>
      ) : (
        <DataTable
          columns={auditColumns}
          data={auditLogs}
          rowKey={(row) => row.id}
          loading={loading}
          caption="Activity history"
          emptyState={
            <EmptyState
              icon={<ClipboardList className="h-5 w-5" aria-hidden="true" />}
              title="No activity recorded yet"
              description="Application reviews and setting updates will appear here."
            />
          }
        />
      )}

      {/* Student Detail & Decision Modal */}
      <Modal
        open={Boolean(activeSelectedStudent)}
        onClose={() => {
          if (!submittingAction && !deletingStudent) setSelectedStudent(null);
        }}
        title={activeSelectedStudent?.fullName ?? 'Application Details'}
        description="Review student registration details and manage approval status."
        size="lg"
        footer={
          activeSelectedStudent ? (
            <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-2">
                {activeSelectedStudent.accountStatus === 'AWAITING_APPROVAL' ? (
                  <>
                    <Button
                      onClick={() => openActionPrompt('APPROVE')}
                      disabled={submittingAction || deletingStudent}
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>Approve & Issue Student ID</span>
                    </Button>
                    <Button
                      variant="danger"
                      onClick={() => openActionPrompt('REJECT')}
                      disabled={submittingAction || deletingStudent}
                    >
                      <UserX className="h-4 w-4" aria-hidden="true" />
                      <span>Reject Application</span>
                    </Button>
                  </>
                ) : null}

                {activeSelectedStudent.accountStatus === 'REJECTED' ? (
                  <Button
                    variant="secondary"
                    onClick={() => openActionPrompt('REVERSE_REJECTION')}
                    disabled={submittingAction || deletingStudent}
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    <span>Reverse Rejection</span>
                  </Button>
                ) : null}

                {activeSelectedStudent.accountStatus === 'APPROVED' ? (
                  <Button
                    variant="danger"
                    onClick={() => openActionPrompt('SUSPEND')}
                    disabled={submittingAction || deletingStudent}
                  >
                    <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                    <span>Suspend Account</span>
                  </Button>
                ) : null}

                {activeSelectedStudent.accountStatus === 'SUSPENDED' ? (
                  <Button
                    onClick={() => openActionPrompt('RESTORE')}
                    disabled={submittingAction || deletingStudent}
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    <span>Restore Account</span>
                  </Button>
                ) : null}

                <Button
                  variant="outline"
                  onClick={() => openDeletePrompt(activeSelectedStudent)}
                  disabled={submittingAction || deletingStudent}
                  className="border-red-200 text-[#DC2626] hover:bg-red-50 hover:border-red-300"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>Delete Account</span>
                </Button>
              </div>

              <Button
                variant="outline"
                onClick={() => setSelectedStudent(null)}
                disabled={submittingAction || deletingStudent}
              >
                Close
              </Button>
            </div>
          ) : undefined
        }
      >
        {activeSelectedStudent ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4">
              <div>
                <p className="text-xs text-[#64748B]">Account Status</p>
                <div className="mt-1.5">
                  <StatusBadge
                    label={
                      getStatusBadgeMeta(activeSelectedStudent.accountStatus)
                        .label
                    }
                    tone={
                      getStatusBadgeMeta(activeSelectedStudent.accountStatus).tone
                    }
                  />
                </div>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-xs text-[#64748B]">Assigned Student ID</p>
                <p className="font-mono mt-1 text-base font-bold text-[#102A43] tabular-nums">
                  {activeSelectedStudent.studentId || 'Issued upon approval'}
                </p>
              </div>
            </div>

            {activeSelectedStudent.accountStatus ===
            'EMAIL_VERIFICATION_PENDING' ? (
              <AlertBanner
                tone="warning"
                title="Awaiting Student Email Verification"
                message="This student has not verified their email address yet. Once verified, their status will transition to Awaiting Approval for instructor review."
              />
            ) : null}

            {activeSelectedStudent.statusReason ? (
              <AlertBanner
                tone={
                  activeSelectedStudent.accountStatus === 'REJECTED' ||
                  activeSelectedStudent.accountStatus === 'SUSPENDED'
                    ? 'error'
                    : 'info'
                }
                title="Recorded Administrative Reason"
                message={activeSelectedStudent.statusReason}
              />
            ) : null}

            {activeSelectedStudent.academic?.placementMetadata?.placementNote ? (
              <AlertBanner
                tone="info"
                title="Catalogue Placement Metadata"
                message={
                  activeSelectedStudent.academic.placementMetadata.placementNote
                }
              />
            ) : null}

            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-[#64748B]">First Name</dt>
                <dd className="mt-0.5 font-medium text-[#172033]">
                  {activeSelectedStudent.firstName}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Middle Name</dt>
                <dd className="mt-0.5 font-medium text-[#172033]">
                  {activeSelectedStudent.middleName || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Surname</dt>
                <dd className="mt-0.5 font-medium text-[#172033]">
                  {activeSelectedStudent.surname}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">WhatsApp Phone</dt>
                <dd className="mt-0.5 font-medium text-[#172033] tabular-nums">
                  {activeSelectedStudent.whatsappNumber}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-[#64748B]">Email Address</dt>
                <dd className="mt-0.5 font-medium text-[#172033] break-all">
                  {activeSelectedStudent.email}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-[#64748B]">College</dt>
                <dd className="mt-0.5 font-medium text-[#172033]">
                  {activeSelectedStudent.academic?.collegeName ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Department</dt>
                <dd className="mt-0.5 font-medium text-[#172033]">
                  {activeSelectedStudent.academic?.departmentName ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Programme</dt>
                <dd className="mt-0.5 font-medium text-[#172033]">
                  {activeSelectedStudent.academic?.programmeName ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Submitted At</dt>
                <dd className="mt-0.5 text-xs text-[#172033]">
                  {formatTeacherDateTime(activeSelectedStudent.createdAt)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Last Reviewed</dt>
                <dd className="mt-0.5 text-xs text-[#172033]">
                  {formatTeacherDateTime(activeSelectedStudent.reviewedAt)}
                </dd>
              </div>
            </dl>
          </div>
        ) : null}
      </Modal>

      {/* Confirmation Dialog for Approve / Restore */}
      <ConfirmDialog
        open={Boolean(activeSelectedStudent && isConfirmAction)}
        onClose={closeActionPrompt}
        onConfirm={() => void executeDecision()}
        title={
          pendingAction === 'APPROVE'
            ? 'Approve Student Application'
            : 'Restore Student Account'
        }
        message={
          pendingAction === 'APPROVE'
            ? `Approve ${activeSelectedStudent?.fullName ?? 'this applicant'}? A permanent WEBDEV Student ID will be issued and Student Dashboard access will open.`
            : `Restore ${activeSelectedStudent?.fullName ?? 'this student'} (${activeSelectedStudent?.studentId ?? ''}) to Approved status?`
        }
        confirmLabel={
          pendingAction === 'APPROVE' ? 'Approve & Issue ID' : 'Restore Access'
        }
        loading={submittingAction}
      />

      {/* Reason Input Modal for Reject / Reverse Rejection / Suspend */}
      <Modal
        open={Boolean(activeSelectedStudent && isReasonAction)}
        onClose={closeActionPrompt}
        title={
          pendingAction === 'REJECT'
            ? 'Reject Application'
            : pendingAction === 'REVERSE_REJECTION'
              ? 'Reverse Rejection'
              : 'Suspend Account'
        }
        description={
          pendingAction === 'REJECT'
            ? `Reject ${activeSelectedStudent?.fullName ?? 'this application'}.`
            : pendingAction === 'REVERSE_REJECTION'
              ? `Return ${activeSelectedStudent?.fullName ?? 'this application'} to Awaiting Approval.`
              : `Temporarily suspend ${activeSelectedStudent?.fullName ?? 'this student'}.`
        }
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              onClick={closeActionPrompt}
              disabled={submittingAction}
            >
              Cancel
            </Button>
            <Button
              variant={
                pendingAction === 'REVERSE_REJECTION' ? 'primary' : 'danger'
              }
              onClick={() => void executeDecision()}
              loading={submittingAction}
            >
              {submittingAction
                ? 'Saving...'
                : pendingAction === 'REJECT'
                  ? 'Confirm Rejection'
                  : pendingAction === 'REVERSE_REJECTION'
                    ? 'Confirm Reversal'
                    : 'Confirm Suspension'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label
              htmlFor="decision-reason"
              className="block text-sm font-medium text-[#172033]"
            >
              Administrative Reason (Required for Audit Log)
            </label>
            <textarea
              id="decision-reason"
              rows={3}
              value={actionReason}
              onChange={(e) => {
                setActionReason(e.target.value);
                if (actionError) setActionError(null);
              }}
              placeholder="Enter clear details for the audit trail..."
              className="mt-1.5 block w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#172033] placeholder:text-[#64748B]/70 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
            />
          </div>
          {actionError ? (
            <AlertBanner tone="error" message={actionError} />
          ) : null}
        </div>
      </Modal>

      {/* Authorized Student Deletion Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={closeDeletePrompt}
        title="Delete Student Account"
        description={
          deleteTarget
            ? `Permanently remove ${deleteTarget.fullName} (${deleteTarget.email}).`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              onClick={closeDeletePrompt}
              disabled={deletingStudent}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => void handleConfirmDeleteStudent()}
              loading={deletingStudent}
            >
              Permanently Delete
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <AlertBanner
            tone="error"
            title="Permanent Removal"
            message="This removes the student's login access, profile, and application record. The deletion is recorded in the protected audit trail."
          />

          <div>
            <label
              htmlFor="delete-student-reason"
              className="block text-sm font-medium text-[#172033]"
            >
              Administrative Reason (Required)
            </label>
            <textarea
              id="delete-student-reason"
              rows={2}
              value={deleteReason}
              onChange={(e) => {
                setDeleteReason(e.target.value);
                if (deleteError) setDeleteError(null);
              }}
              placeholder="Reason for deleting this student account..."
              className="mt-1.5 block w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#172033] placeholder:text-[#64748B]/70 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
            />
          </div>

          <FormInput
            label="Type DELETE to confirm"
            value={deletePhrase}
            onChange={(e) => {
              setDeletePhrase(e.target.value);
              if (deleteError) setDeleteError(null);
            }}
            placeholder="DELETE"
          />

          {deleteError ? (
            <AlertBanner tone="error" message={deleteError} />
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
