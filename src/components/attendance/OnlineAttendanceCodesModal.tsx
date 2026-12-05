import { useMemo, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  KeyRound,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { getAttendanceWindowState } from '../../../shared/attendance';
import {
  PROGRAMME_TIMEZONE,
  formatLagosDateDisplay,
  getClassLifecyclePermissions,
} from '../../../shared/classSchedule';
import { useToast } from '../../context/toastContext';
import { useTrustedNow } from '../../hooks/useTrustedNow';
import {
  generateOnlineAttendanceCode,
  revokeOnlineAttendanceCode,
} from '../../services/attendanceService';
import type {
  ClassRecord,
  OnlineAttendanceCodeRecord,
} from '../../types/programme';
import { getReadableAuthError } from '../../utils/firebaseErrors';
import {
  AlertBanner,
  Button,
  ConfirmDialog,
  EmptyState,
  FormInput,
  Modal,
  SegmentedFilter,
  StatusBadge,
} from '../ui';

interface OnlineAttendanceCodesModalProps {
  open: boolean;
  onClose: () => void;
  classItem: ClassRecord | null;
  codes: OnlineAttendanceCodeRecord[];
}

function formatLagosTimeShort(iso?: string): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleTimeString('en-NG', {
    timeZone: PROGRAMME_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function OnlineAttendanceCodesModal({
  open,
  onClose,
  classItem,
  codes,
}: OnlineAttendanceCodesModalProps) {
  const { showToast } = useToast();
  const trustedNowMs = useTrustedNow();

  const [limitMode, setLimitMode] = useState<'limited' | 'unlimited'>('limited');
  const [maxUsesInput, setMaxUsesInput] = useState('10');
  const [generating, setGenerating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [latestGeneratedCode, setLatestGeneratedCode] = useState<string | null>(
    null
  );
  const [copiedCode, setCopiedCode] = useState(false);

  const [revokeTarget, setRevokeTarget] =
    useState<OnlineAttendanceCodeRecord | null>(null);
  const [revoking, setRevoking] = useState(false);

  const classCodes = useMemo(() => {
    if (!classItem) return [];
    return codes.filter((c) => c.classId === classItem.id);
  }, [codes, classItem]);

  if (!classItem) return null;

  const windowInfo = getAttendanceWindowState(classItem, trustedNowMs);
  const lifecyclePerms = getClassLifecyclePermissions(classItem, trustedNowMs);
  const canGenerate =
    lifecyclePerms.canManageAttendanceCodes && windowInfo.state !== 'closed';

  const handleGenerate = async () => {
    setFormError(null);
    const isUnlimited = limitMode === 'unlimited';
    let parsedMax: number | undefined;
    if (!isUnlimited) {
      parsedMax = Number(maxUsesInput);
      if (
        !Number.isInteger(parsedMax) ||
        parsedMax < 1 ||
        parsedMax > 10000
      ) {
        setFormError(
          'Enter a valid number of permitted submissions between 1 and 10,000.'
        );
        return;
      }
    }

    setGenerating(true);
    try {
      const result = await generateOnlineAttendanceCode({
        classId: classItem.id,
        isUnlimited,
        maxUses: parsedMax,
      });
      setLatestGeneratedCode(result.code);
      setCopiedCode(false);
      showToast({
        tone: 'success',
        title: 'Attendance code generated',
        description: isUnlimited
          ? '12-character code created with unlimited submissions.'
          : `12-character code created for up to ${parsedMax} submissions.`,
      });
    } catch (error) {
      setFormError(getReadableAuthError(error));
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyCode = async (codeText: string) => {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopiedCode(true);
      showToast({
        tone: 'success',
        title: 'Code copied',
        description: 'Share the 12-character code in your WhatsApp class group.',
      });
      window.setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      showToast({
        tone: 'warning',
        title: 'Copy manually',
        description: 'Select the 12-character code and copy it directly.',
      });
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await revokeOnlineAttendanceCode({ codeId: revokeTarget.id });
      showToast({
        tone: 'info',
        title: 'Attendance code revoked',
        description: `${revokeTarget.codeMask} can no longer be used.`,
      });
      setRevokeTarget(null);
    } catch (error) {
      showToast({
        tone: 'error',
        title: 'Unable to revoke code',
        description: getReadableAuthError(error),
      });
    } finally {
      setRevoking(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={() => {
          if (!generating && !revoking) {
            setLatestGeneratedCode(null);
            setFormError(null);
            onClose();
          }
        }}
        title="Online Attendance Codes"
        description={`${classItem.title} · ${formatLagosDateDisplay(classItem.scheduledDate)} · ${classItem.attendanceOpensAt || classItem.startTime}–${classItem.attendanceClosesAt || classItem.endTime} WAT`}
        size="md"
        footer={
          <Button
            variant="primary"
            onClick={() => {
              setLatestGeneratedCode(null);
              setFormError(null);
              onClose();
            }}
            disabled={generating || revoking}
          >
            Done
          </Button>
        }
      >
        <div className="space-y-5">
          {lifecyclePerms.isFinished ? (
            <AlertBanner
              tone="info"
              title="Class Finished"
              message="This class has finished. Attendance codes can no longer be generated or modified."
            />
          ) : windowInfo.state === 'closed' ? (
            <AlertBanner
              tone="warning"
              title="Attendance Window Closed"
              message="Attendance has closed for this session. New codes cannot be generated."
            />
          ) : windowInfo.state === 'before_open' ? (
            <AlertBanner
              tone="info"
              title="Attendance Opens Soon"
              message={`Students can submit codes once attendance opens at ${classItem.attendanceOpensAt || classItem.startTime} WAT.`}
            />
          ) : windowInfo.state === 'cancelled' ? (
            <AlertBanner
              tone="error"
              title="Class Cancelled"
              message="Attendance codes are disabled for cancelled classes."
            />
          ) : null}

          {latestGeneratedCode ? (
            <div className="rounded-xl border border-blue-200 bg-[#EFF6FF] p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#102A43]">
                    New 12-Character Code Ready
                  </p>
                  <p className="mt-0.5 text-xs text-[#1E40AF]">
                    Copy and share this code in the WhatsApp class group. For security, it is masked after you close this view.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={() => void handleCopyCode(latestGeneratedCode)}
                >
                  {copiedCode ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy Code</span>
                    </>
                  )}
                </Button>
              </div>
              <div className="mt-3 rounded-lg border border-blue-200 bg-white px-3 py-3 text-center">
                <span className="break-all font-mono text-base font-bold tracking-[0.12em] text-[#102A43] select-all sm:text-xl sm:tracking-[0.2em]">
                  {latestGeneratedCode}
                </span>
              </div>
            </div>
          ) : null}

          {canGenerate ? (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[#102A43]">
                    Generate Attendance Code
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Set the number of submissions permitted for this code.
                  </p>
                </div>
                <SegmentedFilter
                  ariaLabel="Permitted submissions mode"
                  value={limitMode}
                  onChange={(val) => {
                    setLimitMode(val as 'limited' | 'unlimited');
                    setFormError(null);
                  }}
                  options={[
                    { value: 'limited', label: 'Limited' },
                    { value: 'unlimited', label: 'Unlimited' },
                  ]}
                />
              </div>

              {formError ? (
                <AlertBanner tone="error" message={formError} />
              ) : null}

              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                {limitMode === 'limited' ? (
                  <div className="w-full sm:max-w-[220px]">
                    <FormInput
                      id="online-code-max-uses"
                      label="Permitted Submissions"
                      type="number"
                      min={1}
                      max={10000}
                      step={1}
                      value={maxUsesInput}
                      onChange={(e) => {
                        setMaxUsesInput(e.target.value);
                        if (formError) setFormError(null);
                      }}
                    />
                  </div>
                ) : (
                  <p className="flex-1 text-xs leading-relaxed text-[#475569]">
                    Any eligible approved student can submit this code once while the attendance window remains open and the code is active.
                  </p>
                )}

                <Button
                  type="button"
                  onClick={() => void handleGenerate()}
                  loading={generating}
                  className="sm:shrink-0"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Generate Attendance Code</span>
                </Button>
              </div>
            </div>
          ) : null}

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#102A43]">
                Codes for This Class ({classCodes.length})
              </h3>
              <span className="inline-flex items-center gap-1 text-xs text-[#64748B]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
                <span>Shared across instructors</span>
              </span>
            </div>

            {classCodes.length === 0 ? (
              <EmptyState
                icon={<KeyRound className="h-5 w-5" aria-hidden="true" />}
                title="No attendance codes generated yet"
                description="Generate a 12-character code above when ready to collect online attendance."
              />
            ) : (
              <div className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-white">
                {classCodes.map((codeItem) => {
                  const isExpired =
                    !codeItem.revoked &&
                    codeItem.status === 'active' &&
                    trustedNowMs > codeItem.expiresAtMs;
                  const remaining =
                    !codeItem.isUnlimited && typeof codeItem.maxUses === 'number'
                      ? Math.max(0, codeItem.maxUses - codeItem.usedCount)
                      : null;
                  const statusLabel = codeItem.revoked
                    ? 'Revoked'
                    : codeItem.status === 'exhausted' || remaining === 0
                      ? 'Limit Reached'
                      : isExpired
                        ? 'Expired'
                        : 'Active';
                  const statusTone = codeItem.revoked
                    ? 'danger'
                    : codeItem.status === 'exhausted' ||
                        remaining === 0 ||
                        isExpired
                      ? 'neutral'
                      : 'success';

                  return (
                    <div
                      key={codeItem.id}
                      className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-[#102A43]">
                            {codeItem.codeMask}
                          </span>
                          <StatusBadge label={statusLabel} tone={statusTone} />
                        </div>
                        <p className="text-xs text-[#64748B] tabular-nums">
                          {codeItem.isUnlimited
                            ? `${codeItem.usedCount} used · Unlimited submissions`
                            : `${codeItem.usedCount} / ${codeItem.maxUses} used · ${remaining} remaining`}
                          {' · '}
                          By {codeItem.createdByName} at{' '}
                          {formatLagosTimeShort(codeItem.createdAt)}
                        </p>
                      </div>

                      {lifecyclePerms.canManageAttendanceCodes &&
                      !codeItem.revoked &&
                      codeItem.status === 'active' &&
                      !isExpired ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setRevokeTarget(codeItem)}
                        >
                          <Ban className="h-3.5 w-3.5 text-[#DC2626]" aria-hidden="true" />
                          <span>Revoke</span>
                        </Button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => {
          if (!revoking) setRevokeTarget(null);
        }}
        onConfirm={() => void handleConfirmRevoke()}
        title="Revoke Attendance Code"
        message={
          revokeTarget
            ? `Revoking ${revokeTarget.codeMask} prevents any further attendance submissions using this code. Already recorded Present entries remain valid.`
            : ''
        }
        confirmLabel="Revoke Code"
        tone="danger"
        loading={revoking}
      />
    </>
  );
}
