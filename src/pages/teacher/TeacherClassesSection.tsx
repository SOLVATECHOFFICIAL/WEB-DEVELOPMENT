import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  CalendarClock,
  CheckSquare,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  KeyRound,
  MapPin,
  MessageSquare,
  Plus,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import {
  ALLOWED_ATTENDANCE_RADII,
  DEFAULT_ATTENDANCE_RADIUS_METERS,
  PROGRAMME_TIMEZONE_LABEL,
  formatLagosDateDisplay,
  getLagosNow,
  minutesToTime,
  resolveEffectiveClassStatus,
  sanitizeSafeHttpUrl,
  suggestAttendanceWindow,
  validateClassSchedule,
  type EffectiveClassStatus,
} from '../../../shared/classSchedule';
import { OnlineAttendanceCodesModal } from '../../components/attendance/OnlineAttendanceCodesModal';
import { OpenStreetMapPreview } from '../../components/maps/OpenStreetMapPreview';
import {
  PhysicalLocationPicker,
  type ConfirmedClassroomCoordinates,
} from '../../components/maps/PhysicalLocationPicker';
import {
  AlertBanner,
  Button,
  DataTable,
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
  type DataColumn,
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
} from '../../types/programme';
import { getReadableAuthError } from '../../utils/firebaseErrors';

interface TeacherClassesSectionProps {
  classes: ClassRecord[];
  attendance: AttendanceRecord[];
  attendanceCodes?: OnlineAttendanceCodeRecord[];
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
      return { label: 'Completed', tone: 'neutral' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'danger' };
    default:
      return { label: 'Upcoming', tone: 'info' };
  }
}

function computeDefaultTimes(nowMs: number): {
  date: string;
  startTime: string;
  endTime: string;
  attendanceOpensAt: string;
  attendanceClosesAt: string;
} {
  const lagosNow = getLagosNow(nowMs);
  // Pick next whole hour at least 30 minutes ahead so default class today is valid
  const nextStartMin = Math.ceil((lagosNow.minutesOfDay + 30) / 30) * 30;
  if (nextStartMin <= 21 * 60) {
    const startTime = minutesToTime(nextStartMin);
    const endTime = minutesToTime(Math.min(23 * 60 + 30, nextStartMin + 120));
    const win = suggestAttendanceWindow(startTime, endTime);
    return {
      date: lagosNow.date,
      startTime,
      endTime,
      ...win,
    };
  }
  const win = suggestAttendanceWindow('10:00', '12:00');
  return {
    date: lagosNow.date,
    startTime: '10:00',
    endTime: '12:00',
    ...win,
  };
}

export function TeacherClassesSection({
  classes,
  attendance,
  attendanceCodes = [],
  settings,
  loading,
}: TeacherClassesSectionProps) {
  const { showToast } = useToast();
  const trustedNowMs = useTrustedNow();

  const [filter, setFilter] = useState<ClassViewFilter>('upcoming');
  const [searchTerm, setSearchTerm] = useState('');

  // Class details & online code modals
  const [detailsClass, setDetailsClass] = useState<ClassRecord | null>(null);
  const [codesModalClass, setCodesModalClass] = useState<ClassRecord | null>(
    null
  );

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassRecord | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [trackId, setTrackId] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('12:00');
  const [attendanceOpensAt, setAttendanceOpensAt] = useState('09:45');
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

  const attendanceCountsByClass = useMemo(() => {
    const map = new Map<string, { present: number; absent: number }>();
    for (const record of attendance) {
      const current = map.get(record.classId) ?? { present: 0, absent: 0 };
      if (record.status === 'present') current.present += 1;
      else if (record.status === 'absent') current.absent += 1;
      map.set(record.classId, current);
    }
    return map;
  }, [attendance]);

  const visibleClasses = useMemo(() => {
    const base =
      filter === 'upcoming'
        ? upcoming
        : filter === 'past'
          ? pastHeld
          : filter === 'cancelled'
            ? cancelled
            : [...upcoming, ...pastHeld, ...cancelled];
    const query = searchTerm.trim().toLowerCase();
    if (!query) return base;
    return base.filter((item) =>
      [
        item.title,
        item.description ?? '',
        item.instructorName,
        item.location ?? '',
        item.locationAddress ?? '',
        item.scheduledDate,
      ]
        .join(' ')
        .toLowerCase()
        .includes(query)
    );
  }, [filter, upcoming, pastHeld, cancelled, searchTerm]);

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
    setSaveAsDefaultLocation(true);
    setMeetingLink('');
    setWhatsappInstructions('');
    setNotifyParticipants(true);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (item: ClassRecord) => {
    const isOnline =
      item.attendanceType === 'online' || item.deliveryMode === 'virtual';
    const fallbackWin = suggestAttendanceWindow(item.startTime, item.endTime);

    setEditingClass(item);
    setTitle(item.title);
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
    setLocation(item.location ?? settings?.physicalLocationName ?? '');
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
    setSaveAsDefaultLocation(false);
    setMeetingLink(item.meetingLink ?? '');
    setWhatsappInstructions(item.whatsappInstructions ?? '');
    setNotifyParticipants(true);
    setFormError(null);
    setFormOpen(true);
  };

  const openRescheduleModal = (item: ClassRecord) => {
    const fallbackWin = suggestAttendanceWindow(item.startTime, item.endTime);
    setRescheduleTarget(item);
    setNewDate(item.scheduledDate);
    setNewStartTime(item.startTime);
    setNewEndTime(item.endTime);
    setNewOpensAt(item.attendanceOpensAt || fallbackWin.attendanceOpensAt);
    setNewClosesAt(item.attendanceClosesAt || fallbackWin.attendanceClosesAt);
    setRescheduleReason('');
    setRescheduleError(null);
  };

  const handleScheduleTimeChange = (nextStart: string, nextEnd: string) => {
    setStartTime(nextStart);
    setEndTime(nextEnd);
    if (!windowCustomized && nextStart && nextEnd && nextEnd > nextStart) {
      const win = suggestAttendanceWindow(
        nextStart,
        nextEnd,
        settings?.defaultAttendanceWindowMinutes || 30
      );
      setAttendanceOpensAt(win.attendanceOpensAt);
      setAttendanceClosesAt(win.attendanceClosesAt);
    }
  };

  const handleSaveClass = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (!title.trim()) {
      setFormError('Enter a class title.');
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

  const columns: Array<DataColumn<ClassRecord>> = [
    {
      key: 'class',
      header: 'Class',
      render: (row) => {
        const isOnline =
          row.attendanceType === 'online' || row.deliveryMode === 'virtual';
        return (
          <div className="min-w-[190px]">
            <button
              type="button"
              onClick={() => setDetailsClass(row)}
              className="text-left font-medium text-[#172033] hover:text-[#2563EB] hover:underline cursor-pointer"
            >
              {row.title}
            </button>
            <p className="mt-0.5 text-xs text-[#64748B]">
              {isOnline ? 'Online (WhatsApp)' : 'Physical'}
              {!isOnline && row.location ? ` · ${row.location}` : ''}
              {!isOnline && row.attendanceRadiusMeters
                ? ` · ${row.attendanceRadiusMeters} m`
                : ''}
            </p>
          </div>
        );
      },
    },
    {
      key: 'schedule',
      header: 'Schedule (WAT)',
      render: (row) => (
        <div className="whitespace-nowrap text-xs">
          <p className="font-medium text-[#172033]">
            {formatLagosDateDisplay(row.scheduledDate)}
          </p>
          <p className="text-[#64748B] tabular-nums">
            {row.startTime}–{row.endTime}
            {row.attendanceOpensAt && row.attendanceClosesAt
              ? ` · Check-in ${row.attendanceOpensAt}–${row.attendanceClosesAt}`
              : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => {
        const effective = resolveEffectiveClassStatus(row, trustedNowMs);
        const meta = getEffectiveStatusMeta(effective);
        return <StatusBadge label={meta.label} tone={meta.tone} />;
      },
    },
    {
      key: 'attendance',
      header: 'Attendance',
      render: (row) => {
        const counts = attendanceCountsByClass.get(row.id);
        return (
          <div className="flex items-center gap-2 text-xs whitespace-nowrap">
            <span className="text-[#64748B]">
              {counts
                ? `${counts.present} present · ${counts.absent} absent`
                : 'No records'}
            </span>
            <Link
              to={`/teacher/attendance?classId=${encodeURIComponent(row.id)}`}
              className="inline-flex items-center gap-1 font-medium text-[#2563EB] hover:underline"
            >
              <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View</span>
            </Link>
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => {
        const effective = resolveEffectiveClassStatus(row, trustedNowMs);
        const isOnline =
          row.attendanceType === 'online' || row.deliveryMode === 'virtual';
        const canModifyTimeline =
          effective !== 'cancelled' && effective !== 'completed';
        return (
          <div className="flex items-center justify-end gap-1.5">
            {isOnline && effective !== 'cancelled' ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setCodesModalClass(row)}
              >
                <KeyRound className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
                <span>Codes</span>
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              onClick={() => setDetailsClass(row)}
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Details</span>
            </Button>
            {effective !== 'cancelled' ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => openEditModal(row)}
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Edit</span>
              </Button>
            ) : null}
            {canModifyTimeline ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openRescheduleModal(row)}
                >
                  <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reschedule</span>
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    setCancelReason('');
                    setCancelTarget(row);
                  }}
                >
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cancel</span>
                </Button>
              </>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="text-sm text-[#64748B]">
            Create and manage shared WEBDEV classes across all Teacher Admins.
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
          helper="Completed programme sessions"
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

      <DataTable
        columns={columns}
        data={visibleClasses}
        rowKey={(row) => row.id}
        loading={loading}
        caption="Programme classes"
        emptyState={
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
        }
      />

      {/* Class Details Modal */}
      {detailsClass ? (
        <Modal
          open={Boolean(detailsClass)}
          onClose={() => setDetailsClass(null)}
          title={detailsClass.title}
          description={`${formatLagosDateDisplay(detailsClass.scheduledDate)} · ${detailsClass.startTime}–${detailsClass.endTime} WAT`}
          size="md"
          footer={
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <Link
                to={`/teacher/attendance?classId=${encodeURIComponent(detailsClass.id)}`}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-medium text-[#172033] hover:bg-[#F8FAFC]"
              >
                <CheckSquare className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                <span>Attendance Records</span>
              </Link>
              <div className="flex flex-wrap items-center gap-2">
                {(detailsClass.attendanceType === 'online' ||
                  detailsClass.deliveryMode === 'virtual') &&
                detailsClass.status !== 'cancelled' ? (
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
                {detailsClass.status !== 'cancelled' ? (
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
          }
        >
          {(() => {
            const effective = resolveEffectiveClassStatus(
              detailsClass,
              trustedNowMs
            );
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
                        label={detailsClass.location || 'Classroom Location'}
                        address={detailsClass.locationAddress}
                        accuracyMeters={detailsClass.locationAccuracyMeters}
                        heightClassName="h-44 sm:h-52"
                      />
                    ) : (
                      <AlertBanner
                        tone="info"
                        message="No GPS coordinates pinned for this class yet. Edit the class to pin and confirm classroom coordinates on OpenStreetMap."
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
                        Generate 12-character check-in codes with limited or unlimited submissions while attendance is open.
                      </p>
                      {detailsClass.status !== 'cancelled' ? (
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
            ? 'Update shared class details. Students are notified automatically if schedule or venue details change.'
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
          className="space-y-5"
        >
          {formError ? <AlertBanner tone="error" message={formError} /> : null}

          <div className="grid gap-4 sm:grid-cols-12">
            <div className="sm:col-span-8">
              <FormInput
                label="Class Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Responsive CSS & Tailwind Workshop"
                required
              />
            </div>
            <div className="sm:col-span-4">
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
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="class-description"
              className="block text-sm font-medium text-[#172033]"
            >
              Short Class Description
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

          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#102A43]">
                Schedule & Attendance Window ({PROGRAMME_TIMEZONE_LABEL})
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <FormInput
                label="Class Date"
                type="date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                required
              />
              <FormInput
                label="Start Time"
                type="time"
                value={startTime}
                onChange={(e) =>
                  handleScheduleTimeChange(e.target.value, endTime)
                }
                required
              />
              <FormInput
                label="End Time"
                type="time"
                value={endTime}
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
                onChange={(e) => {
                  setWindowCustomized(true);
                  setAttendanceOpensAt(e.target.value);
                }}
                hint="When students can begin checking in"
                required
              />
              <FormInput
                label="Attendance Closing Time"
                type="time"
                value={attendanceClosesAt}
                onChange={(e) => {
                  setWindowCustomized(true);
                  setAttendanceClosesAt(e.target.value);
                }}
                hint="When check-in closes for this class"
                required
              />
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-sm font-medium text-[#172033]">
              Attendance Type
            </span>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setAttendanceType('physical')}
                className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium transition-colors cursor-pointer ${
                  attendanceType === 'physical'
                    ? 'border-[#2563EB] bg-[#EFF6FF] text-[#102A43]'
                    : 'border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]'
                }`}
              >
                <MapPin className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                <span>Physical</span>
              </button>
              <button
                type="button"
                onClick={() => setAttendanceType('online')}
                className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium transition-colors cursor-pointer ${
                  attendanceType === 'online'
                    ? 'border-[#2563EB] bg-[#EFF6FF] text-[#102A43]'
                    : 'border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]'
                }`}
              >
                <MessageSquare
                  className="h-4 w-4 text-[#2563EB]"
                  aria-hidden="true"
                />
                <span>Online</span>
              </button>
            </div>
          </div>

          {attendanceType === 'physical' ? (
            <div className="space-y-4 rounded-xl border border-[#E2E8F0] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#102A43]">
                  Physical Classroom Setup
                </p>
                {hasSavedSettingsLocation ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={applySavedDefaultLocation}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Use Saved Location</span>
                  </Button>
                ) : null}
              </div>

              {hasSavedSettingsLocation && settings?.physicalLocationName ? (
                <div className="rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] px-3.5 py-2.5 text-xs text-[#1E40AF]">
                  <span className="font-semibold">Previously Saved Classroom:</span>{' '}
                  {settings.physicalLocationName}
                  {settings.physicalLocationAddress
                    ? ` — ${settings.physicalLocationAddress}`
                    : ''}
                  {typeof settings.physicalLatitude === 'number' &&
                  typeof settings.physicalLongitude === 'number'
                    ? ` (${settings.physicalLatitude.toFixed(5)}, ${settings.physicalLongitude.toFixed(5)})`
                    : ''}
                </div>
              ) : null}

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
                onConfirmLocation={(coords) => setPinnedCoords(coords)}
              />

              <label className="flex items-start gap-2.5 text-xs text-[#172033] cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveAsDefaultLocation}
                  onChange={(e) => setSaveAsDefaultLocation(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
                />
                <span>
                  Save this location and radius for reuse in future physical classes.
                </span>
              </label>
            </div>
          ) : (
            <div className="space-y-4 rounded-xl border border-[#E2E8F0] bg-white p-4">
              <p className="text-sm font-semibold text-[#102A43]">
                Online Class Setup
              </p>

              <FormSelect
                label="Meeting Platform"
                value="whatsapp"
                onChange={() => undefined}
                options={[{ value: 'whatsapp', label: 'WhatsApp' }]}
              />

              <FormInput
                label="WhatsApp Meeting or Joining Link"
                type="url"
                value={meetingLink}
                onChange={(e) => setMeetingLink(e.target.value)}
                placeholder="https://chat.whatsapp.com/... or https://call.whatsapp.com/..."
                required
              />

              <div className="space-y-1.5">
                <label
                  htmlFor="whatsapp-instructions"
                  className="block text-sm font-medium text-[#172033]"
                >
                  Participant Instructions (Optional)
                </label>
                <textarea
                  id="whatsapp-instructions"
                  rows={2}
                  value={whatsappInstructions}
                  onChange={(e) => setWhatsappInstructions(e.target.value)}
                  placeholder="e.g. Join the WhatsApp session 5 minutes early with your code editor ready."
                  className="block w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm text-[#172033] placeholder:text-[#64748B]/70 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>

              <p className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#64748B]">
                Online attendance codes are generated separately during the live session in Attendance Management.
              </p>
            </div>
          )}

          {!editingClass ? (
            <label className="flex items-start gap-2.5 text-xs text-[#172033] cursor-pointer">
              <input
                type="checkbox"
                checked={notifyParticipants}
                onChange={(e) => setNotifyParticipants(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
              />
              <span>
                Queue an in-app notification for approved participants when this class is scheduled.
              </span>
            </label>
          ) : null}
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

          <FormInput
            label="New Date"
            type="date"
            value={newDate}
            onChange={(e) => setNewDate(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <FormInput
              label="Start Time"
              type="time"
              value={newStartTime}
              onChange={(e) => {
                const nextStart = e.target.value;
                setNewStartTime(nextStart);
                if (nextStart && newEndTime && newEndTime > nextStart) {
                  const win = suggestAttendanceWindow(nextStart, newEndTime);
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
              onChange={(e) => {
                const nextEnd = e.target.value;
                setNewEndTime(nextEnd);
                if (newStartTime && nextEnd && nextEnd > newStartTime) {
                  const win = suggestAttendanceWindow(newStartTime, nextEnd);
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
              onChange={(e) => setNewOpensAt(e.target.value)}
              required
            />
            <FormInput
              label="Attendance Closes"
              type="time"
              value={newClosesAt}
              onChange={(e) => setNewClosesAt(e.target.value)}
              required
            />
          </div>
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
            tone="warning"
            message="This marks the class as Cancelled while preserving its record. It will not count as a held class in attendance percentages, and approved students will be notified."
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
    </div>
  );
}
