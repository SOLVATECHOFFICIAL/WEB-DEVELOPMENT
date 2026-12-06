import { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Eye,
  KeyRound,
  MapPin,
  MessageSquare,
  Navigation,
  RefreshCw,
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
  getLagosNow,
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
  EmptyState,
  FilterBar,
  Modal,
  SegmentedFilter,
  StatusBadge,
  type StatusTone,
} from '../../components/ui';
import { useToast } from '../../context/toastContext';
import {
  ensureFreshStudentGps,
  getClassZoneStatus,
  useStudentLiveGps,
} from '../../hooks/useStudentLiveGps';
import { useTrustedNow } from '../../hooks/useTrustedNow';
import { submitPhysicalAttendance } from '../../services/attendanceService';
import { classifyClasses } from '../../services/studentService';
import type { AttendanceRecord, ClassRecord } from '../../types/programme';
import { getClassCardVisualTheme } from '../../utils/classCardTheme';
import { AuthDomainError, getReadableAuthError } from '../../utils/firebaseErrors';

type ClassesTab = 'upcoming' | 'past';

interface PastDayGroup {
  date: string;
  relativeLabel?: string;
  classes: ClassRecord[];
  presentCount: number;
  absentCount: number;
  cancelledCount: number;
}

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
      return { label: 'Finished', tone: 'neutral' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'danger' };
    default:
      return { label: 'Upcoming', tone: 'info' };
  }
}

export function StudentClassesSection({
  classes,
  attendance = [],
  loading = false,
}: {
  classes: ClassRecord[];
  attendance?: AttendanceRecord[];
  loading?: boolean;
}) {
  const trustedNowMs = useTrustedNow();
  const { showToast } = useToast();
  const { liveGps, refreshing: refreshingGps, refresh: refreshGps } =
    useStudentLiveGps(true);
  const [tab, setTab] = useState<ClassesTab>('upcoming');
  const [expandedDays, setExpandedDays] = useState<Set<string>>(() => new Set());
  const [selectedClass, setSelectedClass] = useState<ClassRecord | null>(null);
  const [submittingClassId, setSubmittingClassId] = useState<string | null>(
    null
  );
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

  const lagosYesterday = useMemo(
    () => getLagosNow(trustedNowMs - 86_400_000).date,
    [trustedNowMs]
  );

  // Group past classes by date (preserving newest-first order) so each day shrinks into a compact thumbnail.
  const pastDayGroups = useMemo<PastDayGroup[]>(() => {
    const grouped = new Map<string, ClassRecord[]>();
    for (const item of previous) {
      const list = grouped.get(item.scheduledDate) ?? [];
      list.push(item);
      grouped.set(item.scheduledDate, list);
    }

    return Array.from(grouped.entries()).map(([date, dayClasses], index) => {
      let presentCount = 0;
      let absentCount = 0;
      let cancelledCount = 0;
      for (const cls of dayClasses) {
        if (cls.status === 'cancelled') {
          cancelledCount += 1;
          continue;
        }
        const rec = attendanceByClassId.get(cls.id);
        if (rec?.status === 'present') presentCount += 1;
        else if (rec?.status === 'absent') absentCount += 1;
      }

      const relativeLabel =
        date === lagosYesterday
          ? 'Yesterday'
          : index === 0
            ? 'Last Class Day'
            : undefined;

      return {
        date,
        relativeLabel,
        classes: dayClasses,
        presentCount,
        absentCount,
        cancelledCount,
      };
    });
  }, [previous, attendanceByClassId, lagosYesterday]);

  const toggleDayExpanded = (key: string) => {
    setExpandedDays((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const expandAllPastDays = () => {
    setExpandedDays(new Set(pastDayGroups.map((group) => `past:${group.date}`)));
  };

  const collapseAllPastDays = () => {
    setExpandedDays((prev) => {
      const next = new Set(prev);
      for (const group of pastDayGroups) {
        next.delete(`past:${group.date}`);
      }
      return next;
    });
  };

  const hasUpcomingPhysicalWithMap = useMemo(
    () =>
      upcoming.some(
        (item) =>
          item.attendanceType !== 'online' &&
          item.deliveryMode !== 'virtual' &&
          item.status !== 'cancelled' &&
          typeof item.latitude === 'number' &&
          typeof item.longitude === 'number'
      ),
    [upcoming]
  );

  const handleRefreshGps = async () => {
    const sample = await refreshGps();
    if (!sample) {
      showToast({
        tone: 'warning',
        title: 'Location not refreshed',
        description:
          'Turn on precise GPS / Location Services or open Preview Location.',
      });
    }
  };

  const handlePhysicalMarkClick = async (item: ClassRecord) => {
    if (submittingClassId) return;
    const zone = getClassZoneStatus(item, liveGps);
    if (!zone.isInside) {
      setCheckInState({ item, mode: 'preview' });
      return;
    }

    setSubmittingClassId(item.id);
    try {
      const freshGps = await ensureFreshStudentGps();
      const freshZone = getClassZoneStatus(item, freshGps);
      if (!freshGps || !freshZone.isInside) {
        showToast({
          tone: 'warning',
          title: !freshZone.hasGps
            ? 'GPS signal needed'
            : `${freshZone.metersOutside} m outside circle`,
          description: 'Check your live position in Preview and tap Refresh.',
        });
        setCheckInState({ item, mode: 'preview' });
        return;
      }

      await submitPhysicalAttendance({
        classId: item.id,
        latitude: freshGps.latitude,
        longitude: freshGps.longitude,
        accuracyMeters: freshGps.accuracy,
        sampledAtMs: freshGps.timestamp,
        sampleCount: freshGps.sampleCount,
      });

      showToast({
        tone: 'success',
        title: 'Attendance recorded',
        description: `${item.title} marked Present.`,
      });
    } catch (error) {
      if (
        error instanceof AuthDomainError &&
        (error.code === 'OUTSIDE_CLASSROOM_RADIUS' ||
          error.code === 'STALE_GPS_READING')
      ) {
        showToast({
          tone: 'warning',
          title: 'Move inside the green circle',
          description: getReadableAuthError(error),
        });
        void refreshGps();
        setCheckInState({ item, mode: 'preview' });
      } else {
        showToast({
          tone: 'error',
          title: 'Unable to mark attendance',
          description: getReadableAuthError(error),
        });
      }
    } finally {
      setSubmittingClassId(null);
    }
  };

  const renderAttendanceAction = (item: ClassRecord, onColoredBox = false) => {
    const record = attendanceByClassId.get(item.id);
    if (record) {
      const isPresent = record.status === 'present';
      if (onColoredBox) {
        return (
          <div className="inline-flex items-center gap-1.5">
            <span
              className={`inline-flex items-center rounded-md px-3 py-1.5 text-xs font-bold shadow-xs ${
                isPresent
                  ? 'bg-white text-[#15803D]'
                  : 'bg-white text-[#DC2626]'
              }`}
            >
              {isPresent ? 'Present' : 'Absent'}
            </span>
            {isPresent && record.excusedCorrection ? (
              <span className="inline-flex items-center rounded border border-white/40 bg-black/25 px-2 py-1 text-[11px] font-semibold text-white">
                Excused
              </span>
            ) : null}
          </div>
        );
      }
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
      if (isOnline) {
        return (
          <Button
            type="button"
            size="sm"
            variant={onColoredBox ? 'outline' : 'primary'}
            onClick={() => setCheckInState({ item, mode: 'auto' })}
          >
            <KeyRound
              className={`h-3.5 w-3.5 ${onColoredBox ? 'text-[#2563EB]' : ''}`}
              aria-hidden="true"
            />
            <span>Mark Online Attendance</span>
          </Button>
        );
      }

      const zone = getClassZoneStatus(item, liveGps);
      const isSubmitting = submittingClassId === item.id;

      return (
        <div className="inline-flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={zone.isInside ? 'success' : 'muted'}
            className={
              zone.isInside && onColoredBox
                ? 'ring-2 ring-white shadow-md'
                : ''
            }
            loading={isSubmitting}
            disabled={Boolean(submittingClassId) && !isSubmitting}
            onClick={() => void handlePhysicalMarkClick(item)}
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Mark Attendance</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            loading={refreshingGps}
            disabled={Boolean(submittingClassId)}
            onClick={() => void handleRefreshGps()}
            aria-label={`Refresh location for ${item.title}`}
            title="Refresh my GPS location"
          >
            {!refreshingGps ? (
              <RefreshCw className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
            ) : null}
            <span>Refresh</span>
          </Button>
        </div>
      );
    }

    return (
      <span
        className={
          onColoredBox
            ? 'inline-flex items-center rounded-md border border-white/30 bg-black/25 px-2.5 py-1 text-xs font-semibold text-white'
            : 'text-xs font-medium text-[#64748B]'
        }
      >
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

  const renderClassCard = (item: ClassRecord) => {
    const record = attendanceByClassId.get(item.id);
    const theme = getClassCardVisualTheme(item, record, trustedNowMs);
    const effectiveStatus = theme.effectiveStatus;
    const isOnline =
      item.attendanceType === 'online' || item.deliveryMode === 'virtual';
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
      <div
        key={item.id}
        className={`flex min-w-0 max-w-full overflow-hidden rounded-xl transition-all duration-200 hover:shadow-md ${theme.cardClassName}`}
      >
        <div
          className={`w-2 shrink-0 ${theme.sidebarClassName}`}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1">
              <button
                type="button"
                onClick={() => setSelectedClass(item)}
                className="text-left font-display text-base font-bold text-white drop-shadow-xs transition-colors hover:underline cursor-pointer"
              >
                {item.title}
              </button>
              <p className={`text-xs font-semibold ${theme.accentTextClassName}`}>
                {item.subName ? `${item.subName} · ` : ''}
                {isOnline ? 'Online Session' : 'Physical Session'}
              </p>
              {item.description ? (
                <p className="text-sm leading-relaxed text-white/90">
                  {item.description}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="inline-flex items-center rounded-md bg-white/95 px-2.5 py-1 text-xs font-bold text-[#102A43] shadow-xs">
                {theme.statusLabel}
              </span>
            </div>
          </div>

          {effectiveStatus === 'cancelled' && item.cancelledReason ? (
            <p className="mt-3 rounded-lg border border-white/30 bg-black/25 px-3 py-2 text-xs text-rose-100">
              <span className="font-semibold text-white">Cancelled:</span>{' '}
              {item.cancelledReason}
            </p>
          ) : null}

          <dl className="mt-4 grid gap-3 border-t border-white/25 pt-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className={theme.accentTextClassName}>Date</dt>
              <dd className="mt-1 flex items-center gap-1.5 font-semibold text-white">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{formatLagosDateDisplay(item.scheduledDate)}</span>
              </dd>
            </div>

            <div>
              <dt className={theme.accentTextClassName}>Class Time</dt>
              <dd className="mt-1 flex items-center gap-1.5 font-semibold text-white tabular-nums">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {item.startTime} – {item.endTime} WAT
                </span>
              </dd>
            </div>

            <div>
              <dt className={theme.accentTextClassName}>Attendance Window</dt>
              <dd className="mt-1 font-semibold text-white tabular-nums">
                {item.attendanceOpensAt || item.attendanceClosesAt
                  ? `${item.attendanceOpensAt || '—'} – ${
                      item.attendanceClosesAt || '—'
                    } WAT`
                  : 'Set by instructor'}
              </dd>
            </div>

            <div>
              <dt className={theme.accentTextClassName}>Instructor</dt>
              <dd className="mt-1 font-semibold text-white">
                {item.instructorName || 'WEBDEV Instructor'}
              </dd>
            </div>
          </dl>

          {!isOnline ? (
            <div
              className={`mt-3 flex flex-col gap-3 rounded-lg px-3.5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between ${theme.innerPanelClassName}`}
            >
              <div className="flex items-start gap-2 min-w-0">
                <MapPin
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white"
                  aria-hidden="true"
                />
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold text-white">
                    {physicalLocation || 'Physical Classroom'}
                  </p>
                  {item.locationAddress ? (
                    <p className="text-white/85">{item.locationAddress}</p>
                  ) : null}
                  <p className="text-white/85 tabular-nums">
                    Permitted radius:{' '}
                    {item.attendanceRadiusMeters ||
                      DEFAULT_ATTENDANCE_RADIUS_METERS}{' '}
                    metres
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {renderAttendanceAction(item, true)}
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
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-white/90"
                  >
                    <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Go to Classroom</span>
                  </a>
                ) : null}
              </div>
            </div>
          ) : (
            <div
              className={`mt-3 flex flex-col gap-3 rounded-lg px-3.5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between ${theme.innerPanelClassName}`}
            >
              <div className="flex items-start gap-2 min-w-0">
                <MessageSquare
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white"
                  aria-hidden="true"
                />
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold text-white">
                    WhatsApp Online Class
                  </p>
                  <p className="text-white/90">
                    {item.whatsappInstructions ||
                      'Join using the official WhatsApp class link when the session opens.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {renderAttendanceAction(item, true)}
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
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-white/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-white/90"
                  >
                    <span>Join on WhatsApp</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderDayThumbnail = (group: PastDayGroup, keyPrefix: string) => {
    const expandKey = `${keyPrefix}:${group.date}`;
    const isExpanded = expandedDays.has(expandKey);
    const titlePreview = group.classes.map((cls) => cls.title).join(' · ');

    return (
      <div
        key={expandKey}
        className={`overflow-hidden rounded-xl border transition-all ${
          group.relativeLabel
            ? 'border-[#BFDBFE] bg-white shadow-xs'
            : 'border-[#E2E8F0] bg-white'
        }`}
      >
        <button
          type="button"
          aria-expanded={isExpanded}
          onClick={() => toggleDayExpanded(expandKey)}
          className="flex w-full cursor-pointer flex-col gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#F8FAFC] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] text-[#2563EB]">
              <Calendar className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display text-sm font-bold text-[#102A43]">
                  {formatLagosDateDisplay(group.date)}
                </span>
                {group.relativeLabel ? (
                  <span className="inline-flex items-center rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D4ED8]">
                    {group.relativeLabel}
                  </span>
                ) : null}
                <span className="text-xs font-medium text-[#64748B] tabular-nums">
                  {group.classes.length}{' '}
                  {group.classes.length === 1 ? 'class' : 'classes'}
                </span>
              </div>
              <p className="truncate text-xs text-[#64748B]">{titlePreview}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end shrink-0">
            <div className="flex flex-wrap items-center gap-1.5">
              {group.presentCount > 0 ? (
                <StatusBadge
                  label={`${group.presentCount} Present`}
                  tone="success"
                />
              ) : null}
              {group.absentCount > 0 ? (
                <StatusBadge
                  label={`${group.absentCount} Absent`}
                  tone="danger"
                />
              ) : null}
              {group.cancelledCount > 0 ? (
                <StatusBadge
                  label={`${group.cancelledCount} Cancelled`}
                  tone="neutral"
                />
              ) : null}
            </div>
            <span className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-xs font-semibold text-[#102A43]">
              <span>{isExpanded ? 'Shrink' : 'Expand'}</span>
              {isExpanded ? (
                <ChevronUp className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
              )}
            </span>
          </div>
        </button>

        {isExpanded ? (
          <div className="space-y-3 border-t border-[#E2E8F0] bg-[#F8FAFC] p-3.5 sm:p-4">
            {group.classes.map((item) => renderClassCard(item))}
          </div>
        ) : null}
      </div>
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

      {tab === 'upcoming' ? (
        <div className="space-y-6">
          {hasUpcomingPhysicalWithMap ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] px-4 py-3 text-xs leading-relaxed text-[#1E40AF]">
              <Navigation
                className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]"
                aria-hidden="true"
              />
              <p>
                <span className="font-semibold text-[#102A43]">
                  How check-in works:
                </span>{' '}
                <span className="font-semibold">Mark Attendance</span> stays gray until you are inside the green circle. Tap{' '}
                <span className="font-semibold">Preview Location</span> or{' '}
                <span className="font-semibold">Refresh</span> as you get closer—once you are inside, the button turns green and marks Present in one tap.
              </p>
            </div>
          ) : null}

          {loading && classes.length === 0 ? (
            <div className="space-y-3">
              <div className="h-36 animate-pulse rounded-xl bg-slate-100" />
              <div className="h-36 animate-pulse rounded-xl bg-slate-100" />
            </div>
          ) : upcoming.length === 0 ? (
            <EmptyState
              icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
              title="No upcoming classes"
              description="Scheduled, in-progress, and rescheduled classes will appear here."
            />
          ) : (
            <div className="grid gap-4">
              {upcoming.map((item) => renderClassCard(item))}
            </div>
          )}

          {pastDayGroups.length > 0 ? (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#102A43]">
                    {pastDayGroups[0].relativeLabel === 'Yesterday'
                      ? "Yesterday's Classes"
                      : "Last Day's Classes"}
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Tap to expand and view links, details, or your attendance status.
                  </p>
                </div>
                {pastDayGroups.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => setTab('past')}
                    className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                  >
                    View all {pastDayGroups.length} past days
                  </button>
                ) : null}
              </div>
              {renderDayThumbnail(pastDayGroups[0], 'recent')}
            </div>
          ) : null}
        </div>
      ) : loading && classes.length === 0 ? (
        <div className="space-y-3">
          <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
          <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
        </div>
      ) : pastDayGroups.length === 0 ? (
        <EmptyState
          icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
          title="No past classes"
          description="Finished and cancelled classes will appear here grouped by day."
        />
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[#64748B]">
              Newest day shown first. Tap any day thumbnail to expand its classes.
            </p>
            {pastDayGroups.length > 1 ? (
              <div className="flex items-center gap-3 text-xs font-semibold">
                <button
                  type="button"
                  onClick={expandAllPastDays}
                  className="text-[#2563EB] hover:underline cursor-pointer"
                >
                  Expand All
                </button>
                <button
                  type="button"
                  onClick={collapseAllPastDays}
                  className="text-[#64748B] hover:text-[#102A43] hover:underline cursor-pointer"
                >
                  Shrink All
                </button>
              </div>
            ) : null}
          </div>

          <div className="space-y-3">
            {pastDayGroups.map((group) => renderDayThumbnail(group, 'past'))}
          </div>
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
