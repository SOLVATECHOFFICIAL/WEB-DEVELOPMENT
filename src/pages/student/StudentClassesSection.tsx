import { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  KeyRound,
  MapPin,
  MessageSquare,
  Navigation,
} from 'lucide-react';
import {
  deduplicateAttendanceRecords,
  getAttendanceWindowState,
} from '../../../shared/attendance';
import {
  DEFAULT_ATTENDANCE_RADIUS_METERS,
  PROGRAMME_TIMEZONE_LABEL,
  buildGoogleMapsDirectionsUrl,
  formatLagosDateDisplay,
  resolveEffectiveClassStatus,
  sanitizeSafeHttpUrl,
  type EffectiveClassStatus,
} from '../../../shared/classSchedule';
import {
  StudentCheckInModal,
  type StudentCheckInMode,
} from '../../components/attendance/StudentCheckInModal';
import { OpenStreetMapPreview } from '../../components/maps/OpenStreetMapPreview';
import {
  AlertBanner,
  Button,
  Card,
  EmptyState,
  FilterBar,
  Modal,
  SegmentedFilter,
  StatusBadge,
  type StatusTone,
} from '../../components/ui';
import { useTrustedNow } from '../../hooks/useTrustedNow';
import { classifyClasses } from '../../services/studentService';
import type { AttendanceRecord, ClassRecord } from '../../types/programme';

type ClassesTab = 'upcoming' | 'past';

function getEffectiveStatusMeta(status: EffectiveClassStatus): {
  label: string;
  tone: StatusTone;
} {
  switch (status) {
    case 'in_progress':
      return { label: 'In Progress', tone: 'success' };
    case 'rescheduled':
      return { label: 'Rescheduled', tone: 'warning' };
    case 'completed':
      return { label: 'Completed', tone: 'neutral' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'danger' };
    default:
      return { label: 'Upcoming', tone: 'info' };
  }
}

export function StudentClassesSection({
  classes,
  attendance = [],
}: {
  classes: ClassRecord[];
  attendance?: AttendanceRecord[];
}) {
  const trustedNowMs = useTrustedNow();
  const [tab, setTab] = useState<ClassesTab>('upcoming');
  const [selectedClass, setSelectedClass] = useState<ClassRecord | null>(null);
  const [checkInState, setCheckInState] = useState<{
    item: ClassRecord;
    mode: StudentCheckInMode;
  } | null>(null);

  const { upcoming, previous } = useMemo(
    () => classifyClasses(classes, trustedNowMs),
    [classes, trustedNowMs]
  );

  const attendanceByClassId = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const record of deduplicateAttendanceRecords(attendance)) {
      map.set(record.classId, record);
    }
    return map;
  }, [attendance]);

  const displayedClasses = tab === 'upcoming' ? upcoming : previous;

  const renderAttendanceAction = (item: ClassRecord) => {
    const record = attendanceByClassId.get(item.id);
    if (record) {
      const isPresent = record.status === 'present';
      return (
        <div className="inline-flex items-center gap-1.5">
          <StatusBadge
            label={isPresent ? 'Present' : 'Absent'}
            tone={isPresent ? 'success' : 'danger'}
          />
          {isPresent && record.excusedCorrection ? (
            <span className="inline-flex items-center rounded border border-[#DBEAFE] bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-medium text-[#2563EB]">
              Excused
            </span>
          ) : null}
        </div>
      );
    }

    const windowInfo = getAttendanceWindowState(item, trustedNowMs);
    if (windowInfo.state === 'cancelled') return null;

    const isOnline =
      item.attendanceType === 'online' || item.deliveryMode === 'virtual';

    if (windowInfo.state === 'open') {
      return (
        <Button
          type="button"
          size="sm"
          variant="primary"
          onClick={() => setCheckInState({ item, mode: 'auto' })}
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
      );
    }

    return (
      <span className="text-xs font-medium text-[#64748B]">
        {windowInfo.state === 'before_open'
          ? `Check-in opens at ${item.attendanceOpensAt || item.startTime} WAT`
          : 'Attendance window closed'}
      </span>
    );
  };

  const renderPreviewLocationButton = (item: ClassRecord) => {
    const isOnline =
      item.attendanceType === 'online' || item.deliveryMode === 'virtual';
    const hasCoordinates =
      !isOnline &&
      typeof item.latitude === 'number' &&
      typeof item.longitude === 'number';
    if (!hasCoordinates || item.status === 'cancelled') return null;

    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => setCheckInState({ item, mode: 'preview' })}
      >
        <Navigation className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
        <span>Preview Location</span>
      </Button>
    );
  };

  return (
    <div className="space-y-6">
      <FilterBar>
        <SegmentedFilter
          ariaLabel="Filter classes by timeline"
          value={tab}
          onChange={(val) => setTab(val as ClassesTab)}
          options={[
            { value: 'upcoming', label: `Upcoming Classes (${upcoming.length})` },
            { value: 'past', label: `Past Classes (${previous.length})` },
          ]}
        />
        <p className="inline-flex items-center gap-1.5 text-xs text-[#64748B]">
          <Clock className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
          <span>Times shown in {PROGRAMME_TIMEZONE_LABEL}</span>
        </p>
      </FilterBar>

      {displayedClasses.length === 0 ? (
        <EmptyState
          icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
          title={
            tab === 'upcoming' ? 'No upcoming classes' : 'No past classes'
          }
          description={
            tab === 'upcoming'
              ? 'Scheduled, in-progress, and rescheduled classes will appear here.'
              : 'Completed and cancelled classes will appear here.'
          }
        />
      ) : (
        <div className="grid gap-4">
          {displayedClasses.map((item) => {
            const effectiveStatus = resolveEffectiveClassStatus(
              item,
              trustedNowMs
            );
            const statusMeta = getEffectiveStatusMeta(effectiveStatus);
            const isOnline =
              item.attendanceType === 'online' ||
              item.deliveryMode === 'virtual';
            const physicalLocation = item.location || item.locationOrLink;
            const hasCoordinates =
              !isOnline &&
              typeof item.latitude === 'number' &&
              typeof item.longitude === 'number';
            const directionsUrl = hasCoordinates
              ? buildGoogleMapsDirectionsUrl(item.latitude!, item.longitude!)
              : null;
            const joinUrl = isOnline
              ? sanitizeSafeHttpUrl(item.meetingLink || item.locationOrLink)
              : null;

            return (
              <Card key={item.id} padding="md" interactive>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <button
                      type="button"
                      onClick={() => setSelectedClass(item)}
                      className="text-left font-display text-base font-bold text-[#102A43] transition-colors hover:text-[#2563EB] hover:underline cursor-pointer"
                    >
                      {item.title}
                    </button>
                    <p className="text-xs font-semibold text-[#2563EB]">
                      {item.subName ? `${item.subName} · ` : ''}
                      {isOnline ? 'Online Session' : 'Physical Session'}
                    </p>
                    {item.description ? (
                      <p className="text-sm leading-relaxed text-[#475569]">
                        {item.description}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <StatusBadge
                      label={statusMeta.label}
                      tone={statusMeta.tone}
                    />
                  </div>
                </div>

                {effectiveStatus === 'cancelled' && item.cancelledReason ? (
                  <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                    <span className="font-semibold">Cancelled:</span>{' '}
                    {item.cancelledReason}
                  </p>
                ) : null}

                <dl className="mt-4 grid gap-3 border-t border-[#E2E8F0] pt-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <dt className="text-[#64748B]">Date</dt>
                    <dd className="mt-1 flex items-center gap-1.5 font-medium text-[#172033]">
                      <Calendar
                        className="h-3.5 w-3.5 text-[#64748B]"
                        aria-hidden="true"
                      />
                      <span>{formatLagosDateDisplay(item.scheduledDate)}</span>
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[#64748B]">Class Time</dt>
                    <dd className="mt-1 flex items-center gap-1.5 font-medium text-[#172033] tabular-nums">
                      <Clock
                        className="h-3.5 w-3.5 text-[#64748B]"
                        aria-hidden="true"
                      />
                      <span>
                        {item.startTime} – {item.endTime} WAT
                      </span>
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[#64748B]">Attendance Window</dt>
                    <dd className="mt-1 font-medium text-[#172033] tabular-nums">
                      {item.attendanceOpensAt || item.attendanceClosesAt
                        ? `${item.attendanceOpensAt || '—'} – ${
                            item.attendanceClosesAt || '—'
                          } WAT`
                        : 'Set by instructor'}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[#64748B]">Instructor</dt>
                    <dd className="mt-1 font-medium text-[#172033]">
                      {item.instructorName || 'WEBDEV Instructor'}
                    </dd>
                  </div>
                </dl>

                {!isOnline ? (
                  <div className="mt-3 flex flex-col gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-3 text-xs text-[#172033] sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-2 min-w-0">
                      <MapPin
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2563EB]"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-semibold text-[#102A43]">
                          {physicalLocation || 'Physical Classroom'}
                        </p>
                        {item.locationAddress ? (
                          <p className="text-[#64748B]">{item.locationAddress}</p>
                        ) : null}
                        <p className="text-[#64748B] tabular-nums">
                          Permitted radius:{' '}
                          {item.attendanceRadiusMeters ||
                            DEFAULT_ATTENDANCE_RADIUS_METERS}{' '}
                          metres
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {renderAttendanceAction(item)}
                      {renderPreviewLocationButton(item)}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setSelectedClass(item)}
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Class Details</span>
                      </Button>

                      {directionsUrl && effectiveStatus !== 'cancelled' ? (
                        <a
                          href={directionsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] px-3 py-1.5 text-xs font-medium text-[#1D4ED8] hover:bg-blue-100"
                        >
                          <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Go to Classroom</span>
                        </a>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 flex flex-col gap-3 rounded-lg border border-blue-200 bg-[#EFF6FF] px-3.5 py-3 text-xs text-[#1E40AF] sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-2 min-w-0">
                      <MessageSquare
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2563EB]"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-semibold text-[#102A43]">
                          WhatsApp Online Class
                        </p>
                        <p>
                          {item.whatsappInstructions ||
                            'Join using the official WhatsApp class link when the session opens.'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {renderAttendanceAction(item)}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setSelectedClass(item)}
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Details</span>
                      </Button>
                      {joinUrl && effectiveStatus !== 'cancelled' ? (
                        <a
                          href={joinUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-[#DBEAFE] bg-white px-3 py-1.5 text-xs font-medium text-[#1D4ED8] hover:bg-blue-50"
                        >
                          <span>Join on WhatsApp</span>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      ) : null}
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Student Class Details Modal */}
      {selectedClass ? (
        <Modal
          open={Boolean(selectedClass)}
          onClose={() => setSelectedClass(null)}
          title={selectedClass.title}
          description={`${formatLagosDateDisplay(selectedClass.scheduledDate)} · ${selectedClass.startTime}–${selectedClass.endTime} WAT`}
          size="md"
          footer={
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {renderAttendanceAction(selectedClass)}
                {renderPreviewLocationButton(selectedClass)}
              </div>
              <Button variant="outline" onClick={() => setSelectedClass(null)}>
                Close
              </Button>
            </div>
          }
        >
          {(() => {
            const effectiveStatus = resolveEffectiveClassStatus(
              selectedClass,
              trustedNowMs
            );
            const statusMeta = getEffectiveStatusMeta(effectiveStatus);
            const isOnline =
              selectedClass.attendanceType === 'online' ||
              selectedClass.deliveryMode === 'virtual';
            const joinUrl = isOnline
              ? sanitizeSafeHttpUrl(
                  selectedClass.meetingLink || selectedClass.locationOrLink
                )
              : null;
            const hasCoordinates =
              !isOnline &&
              typeof selectedClass.latitude === 'number' &&
              typeof selectedClass.longitude === 'number';

            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge
                    label={statusMeta.label}
                    tone={statusMeta.tone}
                  />
                  {selectedClass.subName ? (
                    <StatusBadge
                      label={selectedClass.subName}
                      tone="info"
                      withIcon={false}
                    />
                  ) : null}
                  <StatusBadge
                    label={isOnline ? 'Online (WhatsApp)' : 'Physical'}
                    tone={isOnline ? 'info' : 'neutral'}
                    withIcon={false}
                  />
                </div>

                {selectedClass.description ? (
                  <p className="text-sm leading-relaxed text-[#475569]">
                    {selectedClass.description}
                  </p>
                ) : null}

                {effectiveStatus === 'cancelled' ? (
                  <AlertBanner
                    tone="error"
                    title="Class Cancelled"
                    message={
                      selectedClass.cancelledReason ||
                      'This class was cancelled and is not counted toward attendance.'
                    }
                  />
                ) : null}

                {effectiveStatus === 'rescheduled' &&
                selectedClass.rescheduleReason ? (
                  <AlertBanner
                    tone="warning"
                    title="Schedule Updated"
                    message={selectedClass.rescheduleReason}
                  />
                ) : null}

                <dl className="grid gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-[#64748B]">Date</dt>
                    <dd className="mt-1 font-semibold text-[#172033]">
                      {formatLagosDateDisplay(selectedClass.scheduledDate)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">Class Time</dt>
                    <dd className="mt-1 font-semibold text-[#172033] tabular-nums">
                      {selectedClass.startTime} – {selectedClass.endTime} WAT
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">Attendance Window</dt>
                    <dd className="mt-1 font-semibold text-[#172033] tabular-nums">
                      {selectedClass.attendanceOpensAt || '—'} –{' '}
                      {selectedClass.attendanceClosesAt || '—'} WAT
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">Instructor</dt>
                    <dd className="mt-1 font-semibold text-[#172033]">
                      {selectedClass.instructorName || 'WEBDEV Instructor'}
                    </dd>
                  </div>
                </dl>

                {!isOnline ? (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 text-xs">
                      <p className="flex items-center gap-1.5 font-semibold text-[#102A43]">
                        <MapPin
                          className="h-4 w-4 text-[#2563EB]"
                          aria-hidden="true"
                        />
                        <span>
                          {selectedClass.location ||
                            selectedClass.locationOrLink ||
                            'Physical Classroom'}
                        </span>
                      </p>
                      {selectedClass.locationAddress ? (
                        <p className="mt-1 text-[#64748B]">
                          {selectedClass.locationAddress}
                        </p>
                      ) : null}
                      <p className="mt-1.5 text-[#64748B]">
                        Permitted check-in radius:{' '}
                        <span className="font-semibold text-[#172033]">
                          {selectedClass.attendanceRadiusMeters ||
                            DEFAULT_ATTENDANCE_RADIUS_METERS}{' '}
                          metres
                        </span>
                      </p>
                    </div>

                    {hasCoordinates ? (
                      <>
                        <OpenStreetMapPreview
                          latitude={selectedClass.latitude!}
                          longitude={selectedClass.longitude!}
                          radiusMeters={
                            selectedClass.attendanceRadiusMeters ||
                            DEFAULT_ATTENDANCE_RADIUS_METERS
                          }
                          label={selectedClass.location || 'Classroom Location'}
                          address={selectedClass.locationAddress}
                          heightClassName="h-48 sm:h-56"
                          showGoToClassroom={effectiveStatus !== 'cancelled'}
                        />
                        <p className="text-[11px] leading-relaxed text-[#64748B]">
                          Tapping &ldquo;Go to Classroom&rdquo; opens Google Maps navigation in your app or browser. Opening navigation does not mark attendance—tap &ldquo;Mark Attendance&rdquo; once you arrive during the attendance window.
                        </p>
                      </>
                    ) : (
                      <AlertBanner
                        tone="info"
                        message="Classroom map coordinates have not been pinned yet. Follow the venue instructions above."
                      />
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 rounded-xl border border-blue-200 bg-[#EFF6FF] p-4 text-xs">
                    <p className="flex items-center gap-1.5 font-semibold text-[#102A43]">
                      <MessageSquare
                        className="h-4 w-4 text-[#2563EB]"
                        aria-hidden="true"
                      />
                      <span>Online Platform: WhatsApp</span>
                    </p>
                    <p className="text-[#1E40AF]">
                      {selectedClass.whatsappInstructions ||
                        'Use the WhatsApp joining link below when the session begins.'}
                    </p>
                    {joinUrl && effectiveStatus !== 'cancelled' ? (
                      <a
                        href={joinUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8]"
                      >
                        <span>Join Class on WhatsApp</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>
                )}
              </div>
            );
          })()}
        </Modal>
      ) : null}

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
