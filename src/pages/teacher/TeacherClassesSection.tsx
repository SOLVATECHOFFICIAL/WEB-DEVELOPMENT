import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  CalendarClock,
  CheckSquare,
  Edit3,
  Plus,
  XCircle,
} from 'lucide-react';
import {
  AlertBanner,
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  FilterBar,
  FormInput,
  FormSelect,
  Modal,
  SearchInput,
  SegmentedFilter,
  StatusBadge,
  type DataColumn,
  type StatusTone,
} from '../../components/ui';
import { PROGRAMME_TRACKS } from '../../constants/academicCatalogue';
import { useToast } from '../../context/toastContext';
import { classifyClasses } from '../../services/studentService';
import { mutateTeacherClass } from '../../services/teacherService';
import type {
  ApplicationSettings,
  AttendanceRecord,
  ClassRecord,
  ClassSessionStatus,
} from '../../types/programme';
import { getReadableAuthError } from '../../utils/firebaseErrors';

interface TeacherClassesSectionProps {
  classes: ClassRecord[];
  attendance: AttendanceRecord[];
  settings: ApplicationSettings | null;
  loading: boolean;
}

type ClassViewFilter = 'upcoming' | 'past' | 'all';

function getClassStatusMeta(status: ClassSessionStatus): {
  label: string;
  tone: StatusTone;
} {
  switch (status) {
    case 'live':
      return { label: 'Live', tone: 'success' };
    case 'scheduled':
      return { label: 'Scheduled', tone: 'info' };
    case 'rescheduled':
      return { label: 'Rescheduled', tone: 'warning' };
    case 'completed':
      return { label: 'Completed', tone: 'neutral' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'danger' };
    default:
      return { label: status, tone: 'neutral' };
  }
}

export function TeacherClassesSection({
  classes,
  attendance,
  settings,
  loading,
}: TeacherClassesSectionProps) {
  const { showToast } = useToast();

  const [filter, setFilter] = useState<ClassViewFilter>('upcoming');
  const [searchTerm, setSearchTerm] = useState('');

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassRecord | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [trackId, setTrackId] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('12:00');
  const [attendanceType, setAttendanceType] = useState<'physical' | 'online'>('physical');
  const [location, setLocation] = useState('');
  const [meetingLink, setMeetingLink] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);

  // Reschedule modal state
  const [rescheduleTarget, setRescheduleTarget] = useState<ClassRecord | null>(null);
  const [newDate, setNewDate] = useState('');
  const [newStartTime, setNewStartTime] = useState('');
  const [newEndTime, setNewEndTime] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  const [savingReschedule, setSavingReschedule] = useState(false);

  // Cancel dialog state
  const [cancelTarget, setCancelTarget] = useState<ClassRecord | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const { upcoming, previous } = useMemo(() => classifyClasses(classes), [classes]);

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
          ? previous
          : [...upcoming, ...previous];
    const query = searchTerm.trim().toLowerCase();
    if (!query) return base;
    return base.filter((item) =>
      [
        item.title,
        item.instructorName,
        item.location ?? '',
        item.scheduledDate,
      ]
        .join(' ')
        .toLowerCase()
        .includes(query)
    );
  }, [filter, upcoming, previous, searchTerm]);

  const openCreateModal = () => {
    const defaultType =
      settings?.defaultAttendanceType === 'online' ? 'online' : 'physical';
    const defaultVenue = [
      settings?.physicalLocationName,
      settings?.physicalLocationAddress,
    ]
      .filter(Boolean)
      .join(' — ');

    setEditingClass(null);
    setTitle('');
    setDescription('');
    setTrackId('');
    setScheduledDate('');
    setStartTime('10:00');
    setEndTime('12:00');
    setAttendanceType(defaultType);
    setLocation(defaultVenue);
    setMeetingLink('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (item: ClassRecord) => {
    setEditingClass(item);
    setTitle(item.title);
    setDescription(item.description ?? '');
    setTrackId(item.trackId ?? '');
    setScheduledDate(item.scheduledDate);
    setStartTime(item.startTime);
    setEndTime(item.endTime);
    setAttendanceType(
      item.attendanceType === 'online' || item.deliveryMode === 'virtual'
        ? 'online'
        : 'physical'
    );
    setLocation(item.location ?? '');
    setMeetingLink(item.meetingLink ?? '');
    setFormError(null);
    setFormOpen(true);
  };

  const openRescheduleModal = (item: ClassRecord) => {
    setRescheduleTarget(item);
    setNewDate(item.scheduledDate);
    setNewStartTime(item.startTime);
    setNewEndTime(item.endTime);
    setRescheduleReason('');
    setRescheduleError(null);
  };

  const handleSaveClass = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (!title.trim()) {
      setFormError('Enter a class title.');
      return;
    }

    if (!editingClass && (!scheduledDate || !startTime || !endTime)) {
      setFormError('Select the date, start time, and end time.');
      return;
    }

    if (!editingClass && endTime <= startTime) {
      setFormError('End time must be later than start time.');
      return;
    }

    setSavingForm(true);
    try {
      await mutateTeacherClass({
        action: editingClass ? 'EDIT' : 'CREATE',
        classId: editingClass?.id,
        title: title.trim(),
        description: description.trim(),
        trackId: trackId || undefined,
        scheduledDate,
        startTime,
        endTime,
        attendanceType,
        location: location.trim(),
        meetingLink: meetingLink.trim(),
      });

      showToast({
        tone: 'success',
        title: editingClass ? 'Class details updated' : 'Class created',
        description: `${title.trim()} saved for ${scheduledDate || editingClass?.scheduledDate}.`,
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

    if (!newDate || !newStartTime || !newEndTime) {
      setRescheduleError('Select the updated date, start time, and end time.');
      return;
    }

    if (newEndTime <= newStartTime) {
      setRescheduleError('End time must be later than start time.');
      return;
    }

    setSavingReschedule(true);
    try {
      await mutateTeacherClass({
        action: 'RESCHEDULE',
        classId: rescheduleTarget.id,
        scheduledDate: newDate,
        startTime: newStartTime,
        endTime: newEndTime,
        reason: rescheduleReason.trim() || undefined,
      });

      showToast({
        tone: 'success',
        title: 'Class rescheduled',
        description: `${rescheduleTarget.title} moved to ${newDate} · ${newStartTime}–${newEndTime}.`,
      });
      setRescheduleTarget(null);
    } catch (error) {
      setRescheduleError(getReadableAuthError(error));
    } finally {
      setSavingReschedule(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await mutateTeacherClass({
        action: 'CANCEL',
        classId: cancelTarget.id,
      });
      showToast({
        tone: 'warning',
        title: 'Class cancelled',
        description: `${cancelTarget.title} has been marked as cancelled.`,
      });
      setCancelTarget(null);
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
      render: (row) => (
        <div className="min-w-[180px]">
          <p className="font-medium text-[#172033]">{row.title}</p>
          <p className="mt-0.5 text-xs text-[#64748B]">
            {row.attendanceType === 'online' || row.deliveryMode === 'virtual'
              ? 'Online session'
              : 'Physical session'}
            {row.location ? ` · ${row.location}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'schedule',
      header: 'Schedule',
      render: (row) => (
        <div className="whitespace-nowrap text-xs">
          <p className="font-medium text-[#172033]">{row.scheduledDate}</p>
          <p className="text-[#64748B]">
            {row.startTime}–{row.endTime}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => {
        const meta = getClassStatusMeta(row.status);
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
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            size="sm"
            variant="outline"
            onClick={() => openEditModal(row)}
          >
            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Edit</span>
          </Button>
          {row.status !== 'cancelled' && row.status !== 'completed' ? (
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
                onClick={() => setCancelTarget(row)}
              >
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cancel</span>
              </Button>
            </>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-[#64748B]">
          Create and manage shared WEBDEV programme classes.
        </p>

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
            placeholder="Search classes..."
            label="Search classes"
          />
        </div>

        <SegmentedFilter
          ariaLabel="Filter classes"
          value={filter}
          onChange={(val) => setFilter(val as ClassViewFilter)}
          options={[
            { value: 'upcoming', label: `Upcoming (${upcoming.length})` },
            { value: 'past', label: `Past (${previous.length})` },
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
                ? 'Create your first class schedule for programme participants.'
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

      {/* Create / Edit Class Modal */}
      <Modal
        open={formOpen}
        onClose={() => {
          if (!savingForm) setFormOpen(false);
        }}
        title={editingClass ? 'Edit Class Information' : 'Create Class'}
        description={
          editingClass
            ? 'Update class title, mode, or venue details.'
            : 'Schedule a class session for approved participants.'
        }
        size="md"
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
              {editingClass ? 'Save Changes' : 'Create Class'}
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

          <FormInput
            label="Class Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Responsive CSS & Tailwind Workshop"
            required
          />

          {!editingClass ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <FormInput
                label="Date"
                type="date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                required
              />
              <FormInput
                label="Start Time"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                required
              />
              <FormInput
                label="End Time"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                required
              />
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormSelect
              label="Attendance Type"
              value={attendanceType}
              onChange={(e) =>
                setAttendanceType(
                  e.target.value === 'online' ? 'online' : 'physical'
                )
              }
              options={[
                { value: 'physical', label: 'Physical (In-Person)' },
                { value: 'online', label: 'Online (Virtual)' },
              ]}
            />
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

          {attendanceType === 'physical' ? (
            <FormInput
              label="Class Location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Hall, building, or room details"
            />
          ) : (
            <FormInput
              label="Meeting Link (Optional)"
              type="url"
              value={meetingLink}
              onChange={(e) => setMeetingLink(e.target.value)}
              placeholder="https://..."
            />
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="class-description"
              className="block text-sm font-medium text-[#172033]"
            >
              Notes (Optional)
            </label>
            <textarea
              id="class-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Key topics or preparation notes..."
              className="block w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#172033] placeholder:text-[#64748B]/70 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
            />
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
        description={rescheduleTarget?.title}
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
              Save New Time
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
              onChange={(e) => setNewStartTime(e.target.value)}
              required
            />
            <FormInput
              label="End Time"
              type="time"
              value={newEndTime}
              onChange={(e) => setNewEndTime(e.target.value)}
              required
            />
          </div>
          <FormInput
            label="Reason (Optional)"
            value={rescheduleReason}
            onChange={(e) => setRescheduleReason(e.target.value)}
            placeholder="Brief note for the activity log"
          />
        </form>
      </Modal>

      {/* Cancel Confirmation */}
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onClose={() => {
          if (!cancelling) setCancelTarget(null);
        }}
        onConfirm={() => void handleConfirmCancel()}
        tone="danger"
        title="Cancel Class?"
        message={`Cancel ${cancelTarget?.title ?? 'this class'}? Students will see it marked as Cancelled.`}
        confirmLabel="Cancel Class"
        loading={cancelling}
      />
    </div>
  );
}
