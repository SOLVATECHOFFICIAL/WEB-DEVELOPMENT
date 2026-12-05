import { useMemo, useState, type FormEvent } from 'react';
import {
  Calendar,
  CalendarClock,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  KeyRound,
  MapPin,
  MessageSquare,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import {
  ALLOWED_ATTENDANCE_RADII,
  DEFAULT_ATTENDANCE_RADIUS_METERS,
  PROGRAMME_TIMEZONE_LABEL,
  formatLagosDateDisplay,
  getClassLifecyclePermissions,
  getLagosNow,
  minutesToTime,
  sanitizeSafeHttpUrl,
  suggestAttendanceWindow,
  validateClassSchedule,
  type EffectiveClassStatus,
} from '../../../shared/classSchedule';
import { ClassAttendanceQuickModal } from '../../components/attendance/ClassAttendanceQuickModal';
import { OnlineAttendanceCodesModal } from '../../components/attendance/OnlineAttendanceCodesModal';
import { OpenStreetMapPreview } from '../../components/maps/OpenStreetMapPreview';
import {
  PhysicalLocationPicker,
  type ConfirmedClassroomCoordinates,
} from '../../components/maps/PhysicalLocationPicker';
import {
  AlertBanner,
  Button,
  EmptyState,
  FilterBar,
  FormInput,
  FormSelect,
  Modal,
  SearchInput,
  SegmentedFilter,
  StatCard,
  StatGrid,
  StatusBadge,
  type StatusTone,
} from '../../components/ui';
import { PROGRAMME_TRACKS } from '../../constants/academicCatalogue';
import { useToast } from '../../context/toastContext';
import { useTrustedNow } from '../../hooks/useTrustedNow';
import { classifyClasses } from '../../services/studentService';
import { mutateTeacherClass } from '../../services/teacherService';
import type {
  ApplicationSettings,
  AttendanceRecord,
  ClassRecord,
  OnlineAttendanceCodeRecord,
  StudentProfile,
} from '../../types/programme';
import { getClassCardVisualTheme } from '../../utils/classCardTheme';
import { getReadableAuthError } from '../../utils/firebaseErrors';

interface TeacherClassesSectionProps {
  classes: ClassRecord[];
  attendance: AttendanceRecord[];
  attendanceCodes?: OnlineAttendanceCodeRecord[];
  profiles?: StudentProfile[];
  settings: ApplicationSettings | null;
  loading: boolean;
}

type ClassViewFilter = 'upcoming' | 'past' | 'cancelled' | 'all';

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

function buildPastDayGroups(
  sourceClasses: ClassRecord[],
  attendanceCountsByClass: Map<string, { present: number; absent: number }>,
  lagosYesterday: string
) {
  const grouped = new Map<string, ClassRecord[]>();
  for (const item of sourceClasses) {
    const list = grouped.get(item.scheduledDate) ?? [];
    list.push(item);
    grouped.set(item.scheduledDate, list);
  }
  return Array.from(grouped.entries()).map(([date, dayClasses], index) => {
    let present = 0;
    let absent = 0;
    for (const cls of dayClasses) {
      const counts = attendanceCountsByClass.get(cls.id);
      if (counts) {
        present += counts.present;
        absent += counts.absent;
      }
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
      present,
      absent,
    };
  });
}

const SUB_NAME_PRESETS = [
  'Real Class',
  'Tutorial',
  'Revision',
  'Practical Lab',
  'Workshop',
] as const;

function computeDefaultTimes(nowMs: number): {
  date: string;
  startTime: string;
  endTime: string;
  attendanceOpensAt: string;
  attendanceClosesAt: string;
} {
  const lagosNow = getLagosNow(nowMs);
  // Pick next interval strictly ahead of the current WAT time
  const nextStartMin = Math.ceil((lagosNow.minutesOfDay + 20) / 15) * 15;
  if (nextStartMin <= 22 * 60 + 30) {
    const startTime = minutesToTime(nextStartMin);
    const endTime = minutesToTime(Math.min(23 * 60 + 55, nextStartMin + 120));
    const win = suggestAttendanceWindow(startTime, endTime);
    return {
      date: lagosNow.date,
      startTime,
      endTime,
      ...win,
    };
  }
  const tomorrow = getLagosNow(nowMs + 86_400_000);
  const win = suggestAttendanceWindow('10:00', '12:00');
  return {
    date: tomorrow.date,
    startTime: '10:00',
    endTime: '12:00',
    ...win,
  };
}

export function TeacherClassesSection({
  classes,
  attendance,
  attendanceCodes = [],
  profiles = [],
  settings,
  loading,
}: TeacherClassesSectionProps) {
  const { showToast } = useToast();
  const trustedNowMs = useTrustedNow();

  const [filter, setFilter] = useState<ClassViewFilter>('upcoming');
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedPastDays, setExpandedPastDays] = useState<Set<string>>(
    () => new Set()
  );

  // Class details, quick attendance & online code modals
  const [detailsClass, setDetailsClass] = useState<ClassRecord | null>(null);
  const [attendanceModalClass, setAttendanceModalClass] =
    useState<ClassRecord | null>(null);
  const [codesModalClass, setCodesModalClass] = useState<ClassRecord | null>(
    null
  );

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassRecord | null>(null);
  const [title, setTitle] = useState('');
  const [subName, setSubName] = useState('Real Class');
  const [description, setDescription] = useState('');
  const [trackId, setTrackId] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('12:00');
  const [attendanceOpensAt, setAttendanceOpensAt] = useState('10:00');
  const [attendanceClosesAt, setAttendanceClosesAt] = useState('10:30');
  const [windowCustomized, setWindowCustomized] = useState(false);
  const [attendanceType, setAttendanceType] = useState<'physical' | 'online'>('physical');
  const [attendanceRadiusMeters, setAttendanceRadiusMeters] = useState<string>(
    String(DEFAULT_ATTENDANCE_RADIUS_METERS)
  );
  const [location, setLocation] = useState('');
  const [locationAddress, setLocationAddress] = useState('');
  const [pinnedCoords, setPinnedCoords] =
    useState<ConfirmedClassroomCoordinates | null>(null);
  const [editingLocation, setEditingLocation] = useState(false);
  const [showOptionalDetails, setShowOptionalDetails] = useState(false);
  const [saveAsDefaultLocation, setSaveAsDefaultLocation] = useState(true);
  const [meetingLink, setMeetingLink] = useState('');
  const [whatsappInstructions, setWhatsappInstructions] = useState('');
  const [notifyParticipants, setNotifyParticipants] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);

  // Reschedule modal state
  const [rescheduleTarget, setRescheduleTarget] = useState<ClassRecord | null>(null);
  const [newDate, setNewDate] = useState('');
  const [newStartTime, setNewStartTime] = useState('');
  const [newEndTime, setNewEndTime] = useState('');
  const [newOpensAt, setNewOpensAt] = useState('');
  const [newClosesAt, setNewClosesAt] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  const [savingReschedule, setSavingReschedule] = useState(false);

  // Cancel modal state
  const [cancelTarget, setCancelTarget] = useState<ClassRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const { upcoming, pastHeld, cancelled, todayClasses } = useMemo(
    () => classifyClasses(classes, trustedNowMs),
    [classes, trustedNowMs]
  );

  const cancelledClassIds = useMemo(
    () =>
      new Set(classes.filter((c) => c.status === 'cancelled').map((c) => c.id)),
    [classes]
  );

  const attendanceCountsByClass = useMemo(() => {
    const map = new Map<string, { present: number; absent: number }>();
    for (const record of attendance) {
      if (cancelledClassIds.has(record.classId)) continue;
      const current = map.get(record.classId) ?? { present: 0, absent: 0 };
      if (record.status === 'present') current.present += 1;
      else if (record.status === 'absent') current.absent += 1;
      map.set(record.classId, current);
    }
    return map;
  }, [attendance, cancelledClassIds]);

  const matchesClassSearch = (item: ClassRecord, query: string) => {
    if (!query) return true;
    return [
      item.title,
      item.subName ?? '',
      item.description ?? '',
      item.instructorName,
      item.location ?? '',
      item.locationAddress ?? '',
      item.scheduledDate,
    ]
      .join(' ')
      .toLowerCase()
      .includes(query);
  };

  const allClassesNewestFirst = useMemo(
    () =>
      [...classes].sort((a, b) =>
        `${b.scheduledDate}T${b.startTime}|${b.createdAt || ''}`.localeCompare(
          `${a.scheduledDate}T${a.startTime}|${a.createdAt || ''}`
        )
      ),
    [classes]
  );

  const visibleClasses = useMemo(() => {
    const base =
      filter === 'upcoming'
        ? upcoming
        : filter === 'past'
          ? pastHeld
          : filter === 'cancelled'
            ? cancelled
            : allClassesNewestFirst;
    const query = searchTerm.trim().toLowerCase();
    if (!query) return base;
    return base.filter((item) => matchesClassSearch(item, query));
  }, [filter, upcoming, pastHeld, cancelled, allClassesNewestFirst, searchTerm]);

  const lagosYesterday = useMemo(
    () => getLagosNow(trustedNowMs - 86_400_000).date,
    [trustedNowMs]
  );

  const allPastDayGroups = useMemo(
    () => buildPastDayGroups(pastHeld, attendanceCountsByClass, lagosYesterday),
    [pastHeld, attendanceCountsByClass, lagosYesterday]
  );

  const visiblePastDayGroups = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    const filtered = query
      ? pastHeld.filter((item) => matchesClassSearch(item, query))
      : pastHeld;
    return buildPastDayGroups(filtered, attendanceCountsByClass, lagosYesterday);
  }, [pastHeld, searchTerm, attendanceCountsByClass, lagosYesterday]);

  const togglePastDay = (key: string) => {
    setExpandedPastDays((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const hasSavedSettingsLocation = Boolean(
    settings?.physicalLocationName ||
      (typeof settings?.physicalLatitude === 'number' &&
        typeof settings?.physicalLongitude === 'number')
  );

  const applySavedDefaultLocation = () => {
    setLocation(settings?.physicalLocationName ?? '');
    setLocationAddress(settings?.physicalLocationAddress ?? '');
    setAttendanceRadiusMeters(
      String(
        settings?.defaultAttendanceRadiusMeters || DEFAULT_ATTENDANCE_RADIUS_METERS
      )
    );
    if (
      typeof settings?.physicalLatitude === 'number' &&
      typeof settings?.physicalLongitude === 'number'
    ) {
      setPinnedCoords({
        latitude: settings.physicalLatitude,
        longitude: settings.physicalLongitude,
        accuracyMeters: settings.physicalLocationAccuracyMeters ?? 25,
        confirmedAt:
          settings.physicalLocationConfirmedAt || new Date().toISOString(),
      });
    } else {
      setPinnedCoords(null);
    }
  };

  const openCreateModal = () => {
    const defaults = computeDefaultTimes(trustedNowMs);
    const defaultType =
      settings?.defaultAttendanceType === 'online' ? 'online' : 'physical';
    const windowMins = settings?.defaultAttendanceWindowMinutes || 30;
    const win = suggestAttendanceWindow(
      defaults.startTime,
      defaults.endTime,
      windowMins
    );

    setEditingClass(null);
    setTitle('');
    setSubName('Real Class');
    setDescription('');
    setTrackId('');
    setScheduledDate(defaults.date);
    setStartTime(defaults.startTime);
    setEndTime(defaults.endTime);
    setAttendanceOpensAt(win.attendanceOpensAt);
    setAttendanceClosesAt(win.attendanceClosesAt);
    setWindowCustomized(false);
    setAttendanceType(defaultType);
    applySavedDefaultLocation();
    setEditingLocation(!hasSavedSettingsLocation);
    setShowOptionalDetails(false);
    setSaveAsDefaultLocation(true);
    setMeetingLink('');
    setWhatsappInstructions('');
    setNotifyParticipants(true);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (item: ClassRecord) => {
    const perms = getClassLifecyclePermissions(item, trustedNowMs);
    if (!perms.canEdit) {
      showToast({
        tone: 'warning',
        title: perms.isFinished
          ? 'Class is finished'
          : perms.isInProgress
            ? 'Class already started'
            : 'Class is cancelled',
        description: perms.isFinished
          ? 'Finished classes cannot be edited. You can view attendance records or excuse absent students.'
          : perms.isInProgress
            ? 'Classes cannot be edited once they have started.'
            : 'Cancelled classes cannot be edited.',
      });
      return;
    }

    const isOnline =
      item.attendanceType === 'online' || item.deliveryMode === 'virtual';
    const fallbackWin = suggestAttendanceWindow(item.startTime, item.endTime);
    const resolvedLocation =
      item.location ?? settings?.physicalLocationName ?? '';

    setEditingClass(item);
    setTitle(item.title);
    setSubName(item.subName ?? '');
    setDescription(item.description ?? '');
    setTrackId(item.trackId ?? '');
    setScheduledDate(item.scheduledDate);
    setStartTime(item.startTime);
    setEndTime(item.endTime);
    setAttendanceOpensAt(item.attendanceOpensAt || fallbackWin.attendanceOpensAt);
    setAttendanceClosesAt(
      item.attendanceClosesAt || fallbackWin.attendanceClosesAt
    );
    setWindowCustomized(true);
    setAttendanceType(isOnline ? 'online' : 'physical');
    setAttendanceRadiusMeters(
      String(
        item.attendanceRadiusMeters ||
          settings?.defaultAttendanceRadiusMeters ||
          DEFAULT_ATTENDANCE_RADIUS_METERS
      )
    );
    setLocation(resolvedLocation);
    setLocationAddress(
      item.locationAddress ?? settings?.physicalLocationAddress ?? ''
    );
    if (typeof item.latitude === 'number' && typeof item.longitude === 'number') {
      setPinnedCoords({
        latitude: item.latitude,
        longitude: item.longitude,
        accuracyMeters: item.locationAccuracyMeters ?? 25,
        confirmedAt: item.locationConfirmedAt || item.updatedAt,
      });
    } else if (
      !isOnline &&
      typeof settings?.physicalLatitude === 'number' &&
      typeof settings?.physicalLongitude === 'number'
    ) {
      setPinnedCoords({
        latitude: settings.physicalLatitude,
        longitude: settings.physicalLongitude,
        accuracyMeters: settings.physicalLocationAccuracyMeters ?? 25,
        confirmedAt:
          settings.physicalLocationConfirmedAt || new Date().toISOString(),
      });
    } else {
      setPinnedCoords(null);
    }
    setEditingLocation(!resolvedLocation);
    setShowOptionalDetails(Boolean(item.trackId || item.description));
    setSaveAsDefaultLocation(false);
    setMeetingLink(item.meetingLink ?? '');
    setWhatsappInstructions(item.whatsappInstructions ?? '');
    setNotifyParticipants(true);
    setFormError(null);
    setFormOpen(true);
  };

  const openRescheduleModal = (item: ClassRecord) => {
    const perms = getClassLifecyclePermissions(item, trustedNowMs);
    if (!perms.canReschedule) {
      showToast({
        tone: 'warning',
        title: perms.isFinished
          ? 'Class is finished'
          : perms.isInProgress
            ? 'Class already started'
            : 'Class is cancelled',
        description: perms.isFinished
          ? 'Finished classes cannot be rescheduled.'
          : perms.isInProgress
            ? 'Classes cannot be rescheduled once they have started.'
            : 'Cancelled classes cannot be rescheduled.',
      });
      return;
    }

    const fallbackWin = suggestAttendanceWindow(item.startTime, item.endTime);
    setRescheduleTarget(item);
    setNewDate(item.scheduledDate);
    setNewStartTime(item.startTime);
    setNewEndTime(item.endTime);
    setNewOpensAt(
      item.attendanceOpensAt && item.attendanceOpensAt >= item.startTime
        ? item.attendanceOpensAt
        : fallbackWin.attendanceOpensAt
    );
    setNewClosesAt(item.attendanceClosesAt || fallbackWin.attendanceClosesAt);
    setRescheduleReason('');
    setRescheduleError(null);
  };

  const handleScheduleTimeChange = (nextStart: string, nextEnd: string) => {
    setStartTime(nextStart);
    setEndTime(nextEnd);
    if (nextStart && nextEnd && nextEnd > nextStart) {
      if (!windowCustomized) {
        const win = suggestAttendanceWindow(
          nextStart,
          nextEnd,
          settings?.defaultAttendanceWindowMinutes || 30
        );
        setAttendanceOpensAt(win.attendanceOpensAt);
        setAttendanceClosesAt(win.attendanceClosesAt);
      } else if (attendanceOpensAt < nextStart) {
        setAttendanceOpensAt(nextStart);
        if (attendanceClosesAt <= nextStart) {
          const win = suggestAttendanceWindow(
            nextStart,
            nextEnd,
            settings?.defaultAttendanceWindowMinutes || 30
          );
          setAttendanceClosesAt(win.attendanceClosesAt);
        }
      }
    }
  };

  const handleSaveClass = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (!title.trim()) {
      setFormError('Enter the name of the class.');
      return;
    }

    if (!subName.trim()) {
      setFormError('Select or enter a sub-name (e.g. Real Class, Tutorial, Revision).');
      return;
    }

    const scheduleChanged =
      !editingClass ||
      scheduledDate !== editingClass.scheduledDate ||
      startTime !== editingClass.startTime ||
      endTime !== editingClass.endTime;

    const scheduleError = validateClassSchedule({
      scheduledDate,
      startTime,
      endTime,
      attendanceOpensAt,
      attendanceClosesAt,
      allowPastDate: Boolean(editingClass && !scheduleChanged),
      nowMs: trustedNowMs,
    });
    if (scheduleError) {
      setFormError(scheduleError);
      return;
    }

    if (attendanceType === 'physical') {
      if (!location.trim()) {
        setEditingLocation(true);
        setFormError('Enter the physical classroom location name.');
        return;
      }
    } else {
      const safeLink = sanitizeSafeHttpUrl(meetingLink);
      if (!safeLink) {
        setFormError(
          'Provide a valid WhatsApp meeting or joining link (https://...).'
        );
        return;
      }
    }

    setSavingForm(true);
    try {
      const res = await mutateTeacherClass({
        action: editingClass ? 'EDIT' : 'CREATE',
        classId: editingClass?.id,
        title: title.trim(),
        subName: subName.trim(),
        description: description.trim(),
        trackId: trackId || undefined,
        scheduledDate,
        startTime,
        endTime,
        attendanceOpensAt,
        attendanceClosesAt,
        attendanceType,
        attendanceRadiusMeters:
          Number(attendanceRadiusMeters) || DEFAULT_ATTENDANCE_RADIUS_METERS,
        location: location.trim(),
        locationAddress: locationAddress.trim(),
        ...(pinnedCoords
          ? {
              latitude: pinnedCoords.latitude,
              longitude: pinnedCoords.longitude,
              locationAccuracyMeters: pinnedCoords.accuracyMeters,
              locationConfirmedAt: pinnedCoords.confirmedAt,
            }
          : {}),
        saveAsDefaultLocation:
          attendanceType === 'physical' ? saveAsDefaultLocation : false,
        meetingPlatform: attendanceType === 'online' ? 'whatsapp' : undefined,
        meetingLink: meetingLink.trim(),
        whatsappInstructions: whatsappInstructions.trim(),
        notifyParticipants,
      });

      showToast({
        tone: 'success',
        title: editingClass ? 'Class updated' : 'Class scheduled',
        description:
          res.notificationsQueued && res.notificationsQueued > 0
            ? `${title.trim()} saved and ${res.notificationsQueued} student alert${res.notificationsQueued === 1 ? '' : 's'} queued.`
            : `${title.trim()} saved for ${scheduledDate} · ${startTime}–${endTime} WAT.`,
      });
      setFormOpen(false);
    } catch (error) {
      setFormError(getReadableAuthError(error));
    } finally {
      setSavingForm(false);
    }
  };

  const handleConfirmReschedule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!rescheduleTarget) return;
    setRescheduleError(null);

    const scheduleError = validateClassSchedule({
      scheduledDate: newDate,
      startTime: newStartTime,
      endTime: newEndTime,
      attendanceOpensAt: newOpensAt,
      attendanceClosesAt: newClosesAt,
      allowPastDate: false,
      nowMs: trustedNowMs,
    });
    if (scheduleError) {
      setRescheduleError(scheduleError);
      return;
    }

    setSavingReschedule(true);
    try {
      const res = await mutateTeacherClass({
        action: 'RESCHEDULE',
        classId: rescheduleTarget.id,
        scheduledDate: newDate,
        startTime: newStartTime,
        endTime: newEndTime,
        attendanceOpensAt: newOpensAt,
        attendanceClosesAt: newClosesAt,
        reason: rescheduleReason.trim() || undefined,
      });

      showToast({
        tone: 'success',
        title: 'Class rescheduled',
        description:
          res.notificationsQueued && res.notificationsQueued > 0
            ? `${rescheduleTarget.title} moved to ${newDate} · ${newStartTime}–${newEndTime} WAT (${res.notificationsQueued} student alerts queued).`
            : `${rescheduleTarget.title} moved to ${newDate} · ${newStartTime}–${newEndTime} WAT.`,
      });
      setRescheduleTarget(null);
      setDetailsClass(null);
    } catch (error) {
      setRescheduleError(getReadableAuthError(error));
    } finally {
      setSavingReschedule(false);
    }
  };

  const handleConfirmCancel = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      const res = await mutateTeacherClass({
        action: 'CANCEL',
        classId: cancelTarget.id,
        reason: cancelReason.trim() || undefined,
      });
      showToast({
        tone: 'warning',
        title: 'Class cancelled',
        description:
          res.notificationsQueued && res.notificationsQueued > 0
            ? `${cancelTarget.title} marked as Cancelled (${res.notificationsQueued} student alerts queued).`
            : `${cancelTarget.title} has been marked as Cancelled.`,
      });
      setCancelTarget(null);
      setCancelReason('');
      setDetailsClass(null);
    } catch (error) {
      showToast({
        tone: 'error',
        title: 'Unable to cancel class',
        description: getReadableAuthError(error),
      });
    } finally {
      setCancelling(false);
    }
  };

  const renderTeacherClassCard = (row: ClassRecord) => {
    const perms = getClassLifecyclePermissions(row, trustedNowMs);
    const isOnline =
      row.attendanceType === 'online' || row.deliveryMode === 'virtual';
    const theme = getClassCardVisualTheme(row, undefined, trustedNowMs);
    const counts = attendanceCountsByClass.get(row.id);

    return (
      <div
        key={row.id}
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
                onClick={() => setDetailsClass(row)}
                className="text-left font-display text-base font-bold text-white drop-shadow-xs transition-colors hover:underline cursor-pointer"
              >
                {row.title}
              </button>
              <p className={`text-xs font-semibold ${theme.accentTextClassName}`}>
                {row.subName ? `${row.subName} · ` : ''}
                {isOnline ? 'Online Session' : 'Physical Session'}
              </p>
              {row.description ? (
                <p className="text-sm leading-relaxed text-white/90">
                  {row.description}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="inline-flex items-center rounded-md bg-white/95 px-2.5 py-1 text-xs font-bold text-[#102A43] shadow-xs">
                {theme.statusLabel}
              </span>
            </div>
          </div>

          {perms.effectiveStatus === 'cancelled' && row.cancelledReason ? (
            <p className="mt-3 rounded-lg border border-white/30 bg-black/25 px-3 py-2 text-xs text-rose-100">
              <span className="font-semibold text-white">Cancelled:</span>{' '}
              {row.cancelledReason}
            </p>
          ) : null}

          <dl className="mt-4 grid gap-3 border-t border-white/25 pt-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className={theme.accentTextClassName}>Date</dt>
              <dd className="mt-1 flex items-center gap-1.5 font-semibold text-white">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{formatLagosDateDisplay(row.scheduledDate)}</span>
              </dd>
            </div>

            <div>
              <dt className={theme.accentTextClassName}>Class Time</dt>
              <dd className="mt-1 flex items-center gap-1.5 font-semibold text-white tabular-nums">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {row.startTime} – {row.endTime} WAT
                </span>
              </dd>
            </div>

            <div>
              <dt className={theme.accentTextClassName}>Attendance Window</dt>
              <dd className="mt-1 font-semibold text-white tabular-nums">
                {row.attendanceOpensAt || row.attendanceClosesAt
                  ? `${row.attendanceOpensAt || '—'} – ${
                      row.attendanceClosesAt || '—'
                    } WAT`
                  : 'Set on class'}
              </dd>
            </div>

            <div>
              <dt className={theme.accentTextClassName}>Attendance</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-2 font-semibold text-white tabular-nums">
                <span>
                  {counts
                    ? `${counts.present} present · ${counts.absent} absent`
                    : 'No records'}
                </span>
                <button
                  type="button"
                  onClick={() => setAttendanceModalClass(row)}
                  className="inline-flex items-center gap-1 rounded bg-white/20 px-1.5 py-0.5 text-[11px] font-semibold text-white hover:bg-white/30 cursor-pointer"
                >
                  <CheckSquare className="h-3 w-3" aria-hidden="true" />
                  <span>View</span>
                </button>
              </dd>
            </div>
          </dl>

          <div
            className={`mt-3 flex flex-col gap-3 rounded-lg px-3.5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between ${theme.innerPanelClassName}`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {isOnline ? (
                <MessageSquare
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white"
                  aria-hidden="true"
                />
              ) : (
                <MapPin
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white"
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0 space-y-0.5">
                <p className="font-semibold text-white">
                  {isOnline
                    ? 'WhatsApp Online Class'
                    : row.location || row.locationOrLink || 'Physical Classroom'}
                </p>
                {!isOnline && row.locationAddress ? (
                  <p className="text-white/85">{row.locationAddress}</p>
                ) : null}
                <p className="text-white/85 tabular-nums">
                  {isOnline
                    ? row.whatsappInstructions ||
                      'Generate 12-character attendance codes when the check-in window opens.'
                    : `Permitted radius: ${
                        row.attendanceRadiusMeters ||
                        DEFAULT_ATTENDANCE_RADIUS_METERS
                      } metres`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {isOnline && perms.canManageAttendanceCodes ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setCodesModalClass(row)}
                  className="border-white/50 bg-white/95 text-[#102A43] hover:bg-white shadow-xs"
                >
                  <KeyRound className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
                  <span>Codes</span>
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDetailsClass(row)}
                className="border-white/50 bg-white/95 text-[#102A43] hover:bg-white shadow-xs"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Details</span>
              </Button>
              {perms.canEdit ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openEditModal(row)}
                  className="border-white/50 bg-white/95 text-[#102A43] hover:bg-white shadow-xs"
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Edit</span>
                </Button>
              ) : null}
              {perms.canReschedule ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openRescheduleModal(row)}
                  className="border-white/50 bg-white/95 text-[#102A43] hover:bg-white shadow-xs"
                >
                  <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reschedule</span>
                </Button>
              ) : null}
              {perms.canCancel ? (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    setCancelReason('');
                    setCancelTarget(row);
                  }}
                  className="ring-1 ring-white/60 shadow-xs"
                >
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cancel</span>
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="text-sm text-[#64748B]">
            Create and schedule physical and online WEBDEV class sessions.
          </p>
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#102A43]">
            <Clock className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
            <span>Programme Timezone: {PROGRAMME_TIMEZONE_LABEL}</span>
          </p>
        </div>

        <Button onClick={openCreateModal} className="shrink-0">
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Create Class</span>
        </Button>
      </div>

      <FilterBar>
        <div className="w-full sm:max-w-xs">
          <SearchInput
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search title, date, or venue..."
            label="Search classes"
          />
        </div>

        <SegmentedFilter
          ariaLabel="Filter classes"
          value={filter}
          onChange={(val) => setFilter(val as ClassViewFilter)}
          options={[
            { value: 'upcoming', label: `Upcoming (${upcoming.length})` },
            { value: 'past', label: `Past (${pastHeld.length})` },
            { value: 'cancelled', label: `Cancelled (${cancelled.length})` },
            { value: 'all', label: `All (${classes.length})` },
          ]}
        />
      </FilterBar>

      {filter === 'past' ? (
        loading ? (
          <div className="space-y-3">
            <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
            <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
          </div>
        ) : visiblePastDayGroups.length === 0 ? (
          <EmptyState
            icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
            title={
              classes.length === 0
                ? 'No classes created yet'
                : 'No matching past classes'
            }
            description={
              classes.length === 0
                ? 'Schedule your first physical or online class session.'
                : 'Adjust your search term or switch tabs to view other classes.'
            }
          />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[#64748B]">
                Newest day shown first. Tap any day thumbnail to expand its classes and actions.
              </p>
              {visiblePastDayGroups.length > 1 && !searchTerm.trim() ? (
                <div className="flex items-center gap-3 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedPastDays(
                        new Set(visiblePastDayGroups.map((g) => `past:${g.date}`))
                      )
                    }
                    className="text-[#2563EB] hover:underline cursor-pointer"
                  >
                    Expand All
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpandedPastDays(new Set())}
                    className="text-[#64748B] hover:text-[#102A43] hover:underline cursor-pointer"
                  >
                    Shrink All
                  </button>
                </div>
              ) : null}
            </div>

            {visiblePastDayGroups.map((group) => {
              const expandKey = `past:${group.date}`;
              const isExpanded =
                Boolean(searchTerm.trim()) || expandedPastDays.has(expandKey);
              const titlePreview = group.classes.map((c) => c.title).join(' · ');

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
                    onClick={() => togglePastDay(expandKey)}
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
                        <p className="truncate text-xs text-[#64748B]">
                          {titlePreview}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end shrink-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        {group.present > 0 || group.absent > 0 ? (
                          <>
                            <StatusBadge
                              label={`${group.present} Present`}
                              tone="success"
                            />
                            <StatusBadge
                              label={`${group.absent} Absent`}
                              tone={group.absent > 0 ? 'danger' : 'neutral'}
                            />
                          </>
                        ) : (
                          <StatusBadge label="No records" tone="neutral" />
                        )}
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-xs font-semibold text-[#102A43]">
                        <span>{isExpanded ? 'Shrink' : 'Expand'}</span>
                        {isExpanded ? (
                          <ChevronUp
                            className="h-3.5 w-3.5 text-[#2563EB]"
                            aria-hidden="true"
                          />
                        ) : (
                          <ChevronDown
                            className="h-3.5 w-3.5 text-[#2563EB]"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                    </div>
                  </button>

                  {isExpanded ? (
                    <div className="space-y-3 border-t border-[#E2E8F0] bg-[#F8FAFC] p-3.5 sm:p-4">
                      {group.classes.map((item) => renderTeacherClassCard(item))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="space-y-6">
          {loading ? (
            <div className="space-y-3">
              <div className="h-36 animate-pulse rounded-xl bg-slate-100" />
              <div className="h-36 animate-pulse rounded-xl bg-slate-100" />
            </div>
          ) : visibleClasses.length === 0 ? (
            <EmptyState
              icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
              title={
                classes.length === 0
                  ? 'No classes created yet'
                  : 'No matching classes'
              }
              description={
                classes.length === 0
                  ? 'Schedule your first physical or online class session.'
                  : 'Adjust your filter or search term.'
              }
              action={
                classes.length === 0 ? (
                  <Button onClick={openCreateModal}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Create Class</span>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="grid gap-4">
              {visibleClasses.map((item) => renderTeacherClassCard(item))}
            </div>
          )}

          {filter === 'upcoming' &&
          !searchTerm.trim() &&
          allPastDayGroups.length > 0 ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#102A43]">
                    {allPastDayGroups[0].relativeLabel === 'Yesterday'
                      ? "Yesterday's Classes"
                      : "Last Day's Classes"}
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Tap to expand and inspect attendance records, codes, or class details.
                  </p>
                </div>
                {allPastDayGroups.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => setFilter('past')}
                    className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                  >
                    View all {allPastDayGroups.length} past days
                  </button>
                ) : null}
              </div>

              {(() => {
                const latestGroup = allPastDayGroups[0];
                const expandKey = `recent:${latestGroup.date}`;
                const isExpanded = expandedPastDays.has(expandKey);
                const titlePreview = latestGroup.classes
                  .map((c) => c.title)
                  .join(' · ');

                return (
                  <div className="overflow-hidden rounded-xl border border-[#BFDBFE] bg-white shadow-xs">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => togglePastDay(expandKey)}
                      className="flex w-full cursor-pointer flex-col gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#F8FAFC] sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] text-[#2563EB]">
                          <Calendar className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-display text-sm font-bold text-[#102A43]">
                              {formatLagosDateDisplay(latestGroup.date)}
                            </span>
                            {latestGroup.relativeLabel ? (
                              <span className="inline-flex items-center rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D4ED8]">
                                {latestGroup.relativeLabel}
                              </span>
                            ) : null}
                            <span className="text-xs font-medium text-[#64748B] tabular-nums">
                              {latestGroup.classes.length}{' '}
                              {latestGroup.classes.length === 1
                                ? 'class'
                                : 'classes'}
                            </span>
                          </div>
                          <p className="truncate text-xs text-[#64748B]">
                            {titlePreview}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end shrink-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          {latestGroup.present > 0 || latestGroup.absent > 0 ? (
                            <>
                              <StatusBadge
                                label={`${latestGroup.present} Present`}
                                tone="success"
                              />
                              <StatusBadge
                                label={`${latestGroup.absent} Absent`}
                                tone={
                                  latestGroup.absent > 0 ? 'danger' : 'neutral'
                                }
                              />
                            </>
                          ) : (
                            <StatusBadge label="No records" tone="neutral" />
                          )}
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-xs font-semibold text-[#102A43]">
                          <span>{isExpanded ? 'Shrink' : 'Expand'}</span>
                          {isExpanded ? (
                            <ChevronUp
                              className="h-3.5 w-3.5 text-[#2563EB]"
                              aria-hidden="true"
                            />
                          ) : (
                            <ChevronDown
                              className="h-3.5 w-3.5 text-[#2563EB]"
                              aria-hidden="true"
                            />
                          )}
                        </span>
                      </div>
                    </button>

                    {isExpanded ? (
                      <div className="space-y-3 border-t border-[#E2E8F0] bg-[#F8FAFC] p-3.5 sm:p-4">
                        {latestGroup.classes.map((item) =>
                          renderTeacherClassCard(item)
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })()}
            </div>
          ) : null}
        </div>
      )}

      <StatGrid columns={4}>
        <StatCard
          label="Upcoming Classes"
          value={upcoming.length}
          helper="Scheduled, live & rescheduled"
          tone="primary"
          icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Today's Sessions"
          value={todayClasses.length}
          helper={formatLagosDateDisplay(getLagosNow(trustedNowMs).date)}
          tone="success"
          icon={<Clock className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Past Classes"
          value={pastHeld.length}
          helper="Finished programme sessions"
          icon={<CheckSquare className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
        <StatCard
          label="Cancelled"
          value={cancelled.length}
          helper="Excluded from attendance %"
          tone={cancelled.length > 0 ? 'danger' : 'default'}
          icon={<XCircle className="h-5 w-5" aria-hidden="true" />}
          loading={loading}
        />
      </StatGrid>

      {/* Class Details Modal */}
      {detailsClass ? (
        <Modal
          open={Boolean(detailsClass)}
          onClose={() => setDetailsClass(null)}
          title={detailsClass.title}
          description={`${formatLagosDateDisplay(detailsClass.scheduledDate)} · ${detailsClass.startTime}–${detailsClass.endTime} WAT`}
          size="md"
          footer={(() => {
            const detailsPerms = getClassLifecyclePermissions(
              detailsClass,
              trustedNowMs
            );
            return (
              <div className="flex w-full flex-wrap items-center justify-between gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const target = detailsClass;
                    setDetailsClass(null);
                    setAttendanceModalClass(target);
                  }}
                >
                  <CheckSquare className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                  <span>Attendance Records</span>
                </Button>
                <div className="flex flex-wrap items-center gap-2">
                  {(detailsClass.attendanceType === 'online' ||
                    detailsClass.deliveryMode === 'virtual') &&
                  detailsPerms.canManageAttendanceCodes ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const target = detailsClass;
                        setDetailsClass(null);
                        setCodesModalClass(target);
                      }}
                    >
                      <KeyRound className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
                      <span>Attendance Codes</span>
                    </Button>
                  ) : null}
                  {detailsPerms.canEdit ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const target = detailsClass;
                        setDetailsClass(null);
                        openEditModal(target);
                      }}
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => setDetailsClass(null)}
                  >
                    Close
                  </Button>
                </div>
              </div>
            );
          })()}
        >
          {(() => {
            const perms = getClassLifecyclePermissions(
              detailsClass,
              trustedNowMs
            );
            const effective = perms.effectiveStatus;
            const meta = getEffectiveStatusMeta(effective);
            const isOnline =
              detailsClass.attendanceType === 'online' ||
              detailsClass.deliveryMode === 'virtual';
            const joinUrl = isOnline
              ? sanitizeSafeHttpUrl(
                  detailsClass.meetingLink || detailsClass.locationOrLink
                )
              : null;

            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge label={meta.label} tone={meta.tone} />
                  {detailsClass.subName ? (
                    <StatusBadge
                      label={detailsClass.subName}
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

                {detailsClass.description ? (
                  <p className="text-sm leading-relaxed text-[#475569]">
                    {detailsClass.description}
                  </p>
                ) : null}

                {detailsClass.status === 'cancelled' &&
                detailsClass.cancelledReason ? (
                  <AlertBanner
                    tone="error"
                    title="Cancellation Note"
                    message={detailsClass.cancelledReason}
                  />
                ) : null}

                {detailsClass.status === 'rescheduled' &&
                detailsClass.rescheduleReason ? (
                  <AlertBanner
                    tone="warning"
                    title="Reschedule Note"
                    message={detailsClass.rescheduleReason}
                  />
                ) : null}

                {perms.isFinished ? (
                  <AlertBanner
                    tone="info"
                    title="Class Finished"
                    message="This class has finished and is permanently locked. You can view who is present or absent, and excuse absent students from Attendance Records."
                  />
                ) : perms.isInProgress ? (
                  <AlertBanner
                    tone="warning"
                    title="Class In Progress"
                    message="Schedule and class details are permanent once a class starts. If you cancel while it is going on, all recorded attendance for this session will be removed from every student."
                  />
                ) : null}

                <dl className="grid gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-[#64748B]">Date (Africa/Lagos)</dt>
                    <dd className="mt-1 font-semibold text-[#172033]">
                      {formatLagosDateDisplay(detailsClass.scheduledDate)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">Class Time</dt>
                    <dd className="mt-1 font-semibold text-[#172033] tabular-nums">
                      {detailsClass.startTime} – {detailsClass.endTime} WAT
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">Attendance Window</dt>
                    <dd className="mt-1 font-semibold text-[#172033] tabular-nums">
                      {detailsClass.attendanceOpensAt || '—'} –{' '}
                      {detailsClass.attendanceClosesAt || '—'} WAT
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">Instructor</dt>
                    <dd className="mt-1 font-semibold text-[#172033]">
                      {detailsClass.instructorName}
                    </dd>
                  </div>
                </dl>

                {!isOnline ? (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 text-xs">
                      <p className="flex items-center gap-1.5 font-semibold text-[#102A43]">
                        <MapPin className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                        <span>
                          {detailsClass.location ||
                            detailsClass.locationOrLink ||
                            'Physical Classroom'}
                        </span>
                      </p>
                      {detailsClass.locationAddress ? (
                        <p className="mt-1 text-[#64748B]">
                          {detailsClass.locationAddress}
                        </p>
                      ) : null}
                      <p className="mt-1.5 font-medium text-[#172033]">
                        Permitted Attendance Radius:{' '}
                        {detailsClass.attendanceRadiusMeters ||
                          DEFAULT_ATTENDANCE_RADIUS_METERS}{' '}
                        metres
                      </p>
                    </div>

                    {typeof detailsClass.latitude === 'number' &&
                    typeof detailsClass.longitude === 'number' ? (
                      <OpenStreetMapPreview
                        latitude={detailsClass.latitude}
                        longitude={detailsClass.longitude}
                        radiusMeters={
                          detailsClass.attendanceRadiusMeters ||
                          DEFAULT_ATTENDANCE_RADIUS_METERS
                        }
                        label={detailsClass.location || 'Classroom Location'}
                        address={detailsClass.locationAddress}
                        accuracyMeters={detailsClass.locationAccuracyMeters}
                        heightClassName="h-44 sm:h-52"
                      />
                    ) : (
                      <AlertBanner
                        tone="info"
                        message={
                          perms.canEdit
                            ? 'No GPS coordinates pinned for this class yet. Edit the class to pin and confirm classroom coordinates on OpenStreetMap.'
                            : 'No GPS coordinates were pinned for this class.'
                        }
                      />
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 rounded-xl border border-blue-200 bg-[#EFF6FF] p-4 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-semibold text-[#102A43]">
                        <MessageSquare className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                        <span>Online Meeting Platform: WhatsApp</span>
                      </span>
                      {joinUrl ? (
                        <a
                          href={joinUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[#2563EB] hover:underline"
                        >
                          <span>Open Link</span>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      ) : null}
                    </div>
                    {detailsClass.whatsappInstructions ? (
                      <p className="text-[#1E40AF]">
                        {detailsClass.whatsappInstructions}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <p className="text-[11px] text-[#475569]">
                        {perms.canManageAttendanceCodes
                          ? 'Generate 12-character check-in codes with limited or unlimited submissions while attendance is open.'
                          : 'Attendance code management is closed for this class.'}
                      </p>
                      {perms.canManageAttendanceCodes ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          onClick={() => {
                            const target = detailsClass;
                            setDetailsClass(null);
                            setCodesModalClass(target);
                          }}
                        >
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Generate Attendance Code</span>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </Modal>
      ) : null}

      {/* Create / Edit Class Modal */}
      <Modal
        open={formOpen}
        onClose={() => {
          if (!savingForm) setFormOpen(false);
        }}
        title={editingClass ? 'Edit Class' : 'Create Class'}
        description={
          editingClass
            ? 'Update class details. Enrolled students are notified automatically if schedule or venue details change.'
            : `Schedule a new WEBDEV class in ${PROGRAMME_TIMEZONE_LABEL}. Multiple classes per day are supported.`
        }
        size="lg"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setFormOpen(false)}
              disabled={savingForm}
            >
              Cancel
            </Button>
            <Button type="submit" form="teacher-class-form" loading={savingForm}>
              {editingClass ? 'Save Changes' : 'Schedule Class'}
            </Button>
          </>
        }
      >
        <form
          id="teacher-class-form"
          onSubmit={(e) => void handleSaveClass(e)}
          className="space-y-4"
        >
          {formError ? <AlertBanner tone="error" message={formError} /> : null}

          {/* 1. Class Name */}
          <FormInput
            label="Class Name"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Responsive CSS & Tailwind Layout"
            required
          />

          {/* 2. Session Type (Sub-name: Real Class, Tutorial, Revision, etc.) */}
          <div className="space-y-1.5">
            <FormInput
              label="Session Type"
              value={subName}
              onChange={(e) => setSubName(e.target.value)}
              placeholder="e.g. Real Class, Tutorial, Revision"
              required
            />
            <div className="flex flex-wrap gap-1.5">
              {SUB_NAME_PRESETS.map((preset) => {
                const active =
                  subName.trim().toLowerCase() === preset.toLowerCase();
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setSubName(preset)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8]'
                        : 'border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Schedule & Check-in Times */}
          {(() => {
            const lagosNow = getLagosNow(trustedNowMs);
            const isTodaySelected = scheduledDate === lagosNow.date;
            const minFutureTime = minutesToTime(lagosNow.minutesOfDay + 1);
            const scheduleEditable =
              !editingClass ||
              scheduledDate !== editingClass.scheduledDate ||
              startTime !== editingClass.startTime ||
              endTime !== editingClass.endTime;

            return (
              <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#102A43]">
                    Time &amp; Check-in Window (WAT)
                  </p>
                  <span className="font-mono text-[11px] font-medium text-[#2563EB] tabular-nums">
                    Current time: {lagosNow.time} WAT
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <FormInput
                    label="Class Date"
                    type="date"
                    value={scheduledDate}
                    min={scheduleEditable ? lagosNow.date : undefined}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    required
                  />
                  <FormInput
                    label="Start Time"
                    type="time"
                    value={startTime}
                    min={
                      scheduleEditable && isTodaySelected
                        ? minFutureTime
                        : undefined
                    }
                    onChange={(e) =>
                      handleScheduleTimeChange(e.target.value, endTime)
                    }
                    hint={
                      isTodaySelected
                        ? `Must be after ${lagosNow.time}`
                        : undefined
                    }
                    required
                  />
                  <FormInput
                    label="End Time"
                    type="time"
                    value={endTime}
                    min={startTime || undefined}
                    onChange={(e) =>
                      handleScheduleTimeChange(startTime, e.target.value)
                    }
                    required
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <FormInput
                    label="Attendance Opening Time"
                    type="time"
                    value={attendanceOpensAt}
                    min={startTime || undefined}
                    max={endTime || undefined}
                    onChange={(e) => {
                      setWindowCustomized(true);
                      setAttendanceOpensAt(e.target.value);
                    }}
                    hint={`Same as or after Start Time (${startTime || '—'})`}
                    required
                  />
                  <FormInput
                    label="Attendance Closing Time"
                    type="time"
                    value={attendanceClosesAt}
                    min={attendanceOpensAt || startTime || undefined}
                    onChange={(e) => {
                      setWindowCustomized(true);
                      setAttendanceClosesAt(e.target.value);
                    }}
                    hint="When check-in closes"
                    required
                  />
                </div>
              </div>
            );
          })()}

          {/* 4. Class Mode */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setAttendanceType('physical')}
              className={`flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                attendanceType === 'physical'
                  ? 'border-[#2563EB] bg-[#EFF6FF] text-[#102A43]'
                  : 'border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]'
              }`}
            >
              <MapPin className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
              <span>Physical Class</span>
            </button>
            <button
              type="button"
              onClick={() => setAttendanceType('online')}
              className={`flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                attendanceType === 'online'
                  ? 'border-[#2563EB] bg-[#EFF6FF] text-[#102A43]'
                  : 'border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]'
              }`}
            >
              <MessageSquare
                className="h-4 w-4 text-[#2563EB]"
                aria-hidden="true"
              />
              <span>Online Class</span>
            </button>
          </div>

          {/* 5. Physical Default Location (from Settings) + Change Location OR Online WhatsApp */}
          {attendanceType === 'physical' ? (
            <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-[#102A43]">
                    {editingLocation
                      ? 'Classroom Location & Radius'
                      : 'Default Location (From Settings)'}
                  </p>
                  {!editingLocation && location ? (
                    <p className="mt-0.5 text-xs text-[#64748B]">
                      {location}
                      {locationAddress ? ` · ${locationAddress}` : ''} ·{' '}
                      <span className="font-semibold text-[#1D4ED8]">
                        {attendanceRadiusMeters} m circle
                      </span>
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {editingLocation && hasSavedSettingsLocation ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        applySavedDefaultLocation();
                        setEditingLocation(false);
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Use Settings Default</span>
                    </Button>
                  ) : null}
                  {!editingLocation ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setEditingLocation(true)}
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Change Location</span>
                    </Button>
                  ) : null}
                </div>
              </div>

              {editingLocation ? (
                <div className="space-y-3 border-t border-[#E2E8F0] pt-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormInput
                      label="Classroom Location Name"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder="e.g. WEBDEV Training Lab"
                      required
                    />
                    <FormSelect
                      label="Permitted Attendance Radius"
                      value={attendanceRadiusMeters}
                      onChange={(e) => setAttendanceRadiusMeters(e.target.value)}
                      options={ALLOWED_ATTENDANCE_RADII.map((radius) => ({
                        value: String(radius),
                        label:
                          radius === 30
                            ? '30 metres (Strict)'
                            : radius === 50
                              ? '50 metres (Recommended)'
                              : `${radius} metres`,
                      }))}
                    />
                  </div>

                  <FormInput
                    label="Address or Campus Directions (Optional)"
                    value={locationAddress}
                    onChange={(e) => setLocationAddress(e.target.value)}
                    placeholder="Building, floor, or campus landmark"
                  />

                  <label className="flex items-start gap-2 text-xs text-[#172033] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveAsDefaultLocation}
                      onChange={(e) => setSaveAsDefaultLocation(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
                    />
                    <span>
                      Save this location and radius as the new Settings default.
                    </span>
                  </label>
                </div>
              ) : null}

              <PhysicalLocationPicker
                savedCoordinates={
                  pinnedCoords
                    ? {
                        latitude: pinnedCoords.latitude,
                        longitude: pinnedCoords.longitude,
                        accuracyMeters: pinnedCoords.accuracyMeters,
                        confirmedAt: pinnedCoords.confirmedAt,
                        name: location || 'Classroom Location',
                        address: locationAddress,
                      }
                    : typeof settings?.physicalLatitude === 'number' &&
                        typeof settings?.physicalLongitude === 'number'
                      ? {
                          latitude: settings.physicalLatitude,
                          longitude: settings.physicalLongitude,
                          accuracyMeters: settings.physicalLocationAccuracyMeters,
                          confirmedAt: settings.physicalLocationConfirmedAt,
                          name:
                            settings.physicalLocationName ||
                            'Previously Saved Classroom',
                          address: settings.physicalLocationAddress,
                        }
                      : null
                }
                radiusMeters={
                  Number(attendanceRadiusMeters) ||
                  DEFAULT_ATTENDANCE_RADIUS_METERS
                }
                onConfirmLocation={(coords) => setPinnedCoords(coords)}
              />
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-3.5">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-[#102A43]">
                  Online Class Setup (WhatsApp)
                </p>
                <span className="text-[11px] font-medium text-[#64748B]">
                  Codes generated when live
                </span>
              </div>

              <FormInput
                label="WhatsApp Meeting or Joining Link"
                type="url"
                value={meetingLink}
                onChange={(e) => setMeetingLink(e.target.value)}
                placeholder="https://chat.whatsapp.com/... or https://call.whatsapp.com/..."
                required
              />

              <FormInput
                label="Participant Instructions (Optional)"
                value={whatsappInstructions}
                onChange={(e) => setWhatsappInstructions(e.target.value)}
                placeholder="e.g. Join the WhatsApp session 5 minutes early"
              />
            </div>
          )}

          {/* 6. Optional Track, Description & Notification Toggle */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => setShowOptionalDetails((prev) => !prev)}
              className="flex w-full items-center justify-between text-xs font-semibold text-[#102A43] cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal
                  className="h-3.5 w-3.5 text-[#2563EB]"
                  aria-hidden="true"
                />
                <span>More Options (Track, Notes &amp; Student Alert)</span>
              </span>
              <span className="text-[#2563EB]">
                {showOptionalDetails ? 'Hide' : 'Show'}
              </span>
            </button>

            {showOptionalDetails ? (
              <div className="mt-3 space-y-3 border-t border-[#E2E8F0] pt-3">
                <FormSelect
                  label="Track (Optional)"
                  value={trackId}
                  onChange={(e) => setTrackId(e.target.value)}
                  placeholder="All Tracks"
                  options={PROGRAMME_TRACKS.map((track) => ({
                    value: track.id,
                    label: track.title,
                  }))}
                />

                <div className="space-y-1.5">
                  <label
                    htmlFor="class-description"
                    className="block text-sm font-medium text-[#172033]"
                  >
                    Short Class Description (Optional)
                  </label>
                  <textarea
                    id="class-description"
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Brief overview of topics covered in this session..."
                    className="block w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm text-[#172033] placeholder:text-[#64748B]/70 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                  />
                </div>

                {!editingClass ? (
                  <label className="flex items-start gap-2.5 text-xs text-[#172033] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifyParticipants}
                      onChange={(e) => setNotifyParticipants(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
                    />
                    <span>
                      Notify approved students when this class is scheduled.
                    </span>
                  </label>
                ) : null}
              </div>
            ) : null}
          </div>
        </form>
      </Modal>

      {/* Reschedule Modal */}
      <Modal
        open={Boolean(rescheduleTarget)}
        onClose={() => {
          if (!savingReschedule) setRescheduleTarget(null);
        }}
        title="Reschedule Class"
        description={
          rescheduleTarget
            ? `${rescheduleTarget.title} · ${PROGRAMME_TIMEZONE_LABEL}`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setRescheduleTarget(null)}
              disabled={savingReschedule}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="teacher-reschedule-form"
              loading={savingReschedule}
            >
              Save New Schedule
            </Button>
          </>
        }
      >
        <form
          id="teacher-reschedule-form"
          onSubmit={(e) => void handleConfirmReschedule(e)}
          className="space-y-4"
        >
          {rescheduleError ? (
            <AlertBanner tone="error" message={rescheduleError} />
          ) : null}

          {(() => {
            const lagosNow = getLagosNow(trustedNowMs);
            const isToday = newDate === lagosNow.date;
            return (
              <>
                <FormInput
                  label="New Date"
                  type="date"
                  value={newDate}
                  min={lagosNow.date}
                  onChange={(e) => setNewDate(e.target.value)}
                  required
                />
                <div className="grid grid-cols-2 gap-3">
                  <FormInput
                    label="Start Time"
                    type="time"
                    value={newStartTime}
                    min={
                      isToday
                        ? minutesToTime(lagosNow.minutesOfDay + 1)
                        : undefined
                    }
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setNewStartTime(nextStart);
                      if (nextStart && newEndTime && newEndTime > nextStart) {
                        const win = suggestAttendanceWindow(
                          nextStart,
                          newEndTime
                        );
                        setNewOpensAt(win.attendanceOpensAt);
                        setNewClosesAt(win.attendanceClosesAt);
                      }
                    }}
                    required
                  />
                  <FormInput
                    label="End Time"
                    type="time"
                    value={newEndTime}
                    min={newStartTime || undefined}
                    onChange={(e) => {
                      const nextEnd = e.target.value;
                      setNewEndTime(nextEnd);
                      if (newStartTime && nextEnd && nextEnd > newStartTime) {
                        const win = suggestAttendanceWindow(
                          newStartTime,
                          nextEnd
                        );
                        setNewOpensAt(win.attendanceOpensAt);
                        setNewClosesAt(win.attendanceClosesAt);
                      }
                    }}
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <FormInput
                    label="Attendance Opens"
                    type="time"
                    value={newOpensAt}
                    min={newStartTime || undefined}
                    max={newEndTime || undefined}
                    onChange={(e) => setNewOpensAt(e.target.value)}
                    required
                  />
                  <FormInput
                    label="Attendance Closes"
                    type="time"
                    value={newClosesAt}
                    min={newOpensAt || newStartTime || undefined}
                    onChange={(e) => setNewClosesAt(e.target.value)}
                    required
                  />
                </div>
              </>
            );
          })()}
          <FormInput
            label="Reason (Optional)"
            value={rescheduleReason}
            onChange={(e) => setRescheduleReason(e.target.value)}
            placeholder="Shared with students in the class alert"
          />
        </form>
      </Modal>

      {/* Cancel Class Confirmation Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => {
          if (!cancelling) setCancelTarget(null);
        }}
        title="Cancel Class?"
        description={
          cancelTarget
            ? `${cancelTarget.title} (${formatLagosDateDisplay(cancelTarget.scheduledDate)} · ${cancelTarget.startTime}–${cancelTarget.endTime} WAT)`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setCancelTarget(null)}
              disabled={cancelling}
            >
              Keep Class
            </Button>
            <Button
              type="submit"
              form="teacher-cancel-class-form"
              variant="danger"
              loading={cancelling}
            >
              Confirm Cancel Class
            </Button>
          </>
        }
      >
        <form
          id="teacher-cancel-class-form"
          onSubmit={(e) => void handleConfirmCancel(e)}
          className="space-y-4"
        >
          <AlertBanner
            tone={
              cancelTarget &&
              getClassLifecyclePermissions(cancelTarget, trustedNowMs)
                .isInProgress
                ? 'error'
                : 'warning'
            }
            message={
              cancelTarget &&
              getClassLifecyclePermissions(cancelTarget, trustedNowMs)
                .isInProgress
                ? 'This class is currently in progress. Cancelling it now will permanently remove and subtract all recorded Present, Absent, and Excused attendance for every student in this session, exclude it from percentages, and notify approved students.'
                : 'This marks the class as Cancelled, removes any recorded attendance for it, excludes it from attendance percentages, and notifies approved students.'
            }
          />
          <FormInput
            label="Cancellation Reason (Optional)"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Brief note for students and audit history"
          />
        </form>
      </Modal>

      <OnlineAttendanceCodesModal
        open={Boolean(codesModalClass)}
        onClose={() => setCodesModalClass(null)}
        classItem={codesModalClass}
        codes={attendanceCodes}
      />

      <ClassAttendanceQuickModal
        open={Boolean(attendanceModalClass)}
        classItem={attendanceModalClass}
        attendance={attendance}
        profiles={profiles}
        onClose={() => setAttendanceModalClass(null)}
      />
    </div>
  );
}
