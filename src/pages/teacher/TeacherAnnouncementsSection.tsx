import { useMemo, useState, type FormEvent } from 'react';
import {
  Edit3,
  Globe,
  Megaphone,
  Pin,
  PinOff,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  AlertBanner,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  FormInput,
  FormSelect,
  Modal,
  SegmentedFilter,
  StatusBadge,
} from '../../components/ui';
import { PROGRAMME_TRACKS } from '../../constants/academicCatalogue';
import { useToast } from '../../context/toastContext';
import { mutateTeacherAnnouncement } from '../../services/teacherService';
import type {
  AnnouncementCategory,
  AnnouncementRecord,
} from '../../types/programme';
import { formatTeacherDateTime } from '../../utils/auditFormatting';
import { getReadableAuthError } from '../../utils/firebaseErrors';

interface TeacherAnnouncementsSectionProps {
  announcements: AnnouncementRecord[];
  loading: boolean;
}

type AnnouncementFilter = 'ALL' | 'published' | 'draft' | 'pinned';

const CATEGORY_LABELS: Record<AnnouncementCategory, string> = {
  general: 'General',
  schedule: 'Class Schedule',
  attendance: 'Attendance',
  programme: 'Programme',
};

export function TeacherAnnouncementsSection({
  announcements,
  loading,
}: TeacherAnnouncementsSectionProps) {
  const { showToast } = useToast();

  const [filter, setFilter] = useState<AnnouncementFilter>('ALL');

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<AnnouncementRecord | null>(
    null
  );
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<AnnouncementCategory>('general');
  const [audience, setAudience] = useState<
    'all' | 'approved_students' | 'track'
  >('all');
  const [trackId, setTrackId] = useState('');
  const [priority, setPriority] = useState<'normal' | 'important'>('normal');
  const [pinned, setPinned] = useState(false);
  const [publishNow, setPublishNow] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Publish / Pin / Delete states
  const [publishTarget, setPublishTarget] = useState<AnnouncementRecord | null>(
    null
  );
  const [updatingPublish, setUpdatingPublish] = useState(false);
  const [pinBusyId, setPinBusyId] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<AnnouncementRecord | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);

  const filtered = useMemo(() => {
    if (filter === 'published') return announcements.filter((a) => a.published);
    if (filter === 'draft') return announcements.filter((a) => !a.published);
    if (filter === 'pinned') return announcements.filter((a) => a.pinned);
    return announcements;
  }, [announcements, filter]);

  const openCreateModal = () => {
    setEditingItem(null);
    setTitle('');
    setBody('');
    setCategory('general');
    setAudience('all');
    setTrackId('');
    setPriority('normal');
    setPinned(false);
    setPublishNow(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (item: AnnouncementRecord) => {
    setEditingItem(item);
    setTitle(item.title);
    setBody(item.body);
    setCategory(item.category || 'general');
    setAudience(item.audience || 'all');
    setTrackId(item.trackId || '');
    setPriority(item.priority === 'important' ? 'important' : 'normal');
    setPinned(Boolean(item.pinned));
    setPublishNow(Boolean(item.published));
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveAnnouncement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setFormError(null);

    if (!title.trim() || !body.trim()) {
      setFormError('Enter both a title and announcement message.');
      return;
    }

    if (audience === 'track' && !trackId) {
      setFormError('Select a programme track for track-specific notices.');
      return;
    }

    setSaving(true);
    try {
      await mutateTeacherAnnouncement({
        action: editingItem ? 'UPDATE' : 'CREATE',
        announcementId: editingItem?.id,
        title: title.trim(),
        body: body.trim(),
        category,
        audience,
        trackId: audience === 'track' ? trackId : undefined,
        priority,
        pinned,
        publishNow,
      });

      showToast({
        tone: 'success',
        title: editingItem
          ? 'Announcement updated'
          : publishNow
            ? 'Announcement published'
            : 'Draft saved',
        description: title.trim(),
      });
      setModalOpen(false);
    } catch (error) {
      setFormError(getReadableAuthError(error));
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (item: AnnouncementRecord) => {
    setPinBusyId(item.id);
    const nextAction = item.pinned ? 'UNPIN' : 'PIN';
    try {
      await mutateTeacherAnnouncement({
        action: nextAction,
        announcementId: item.id,
      });
      showToast({
        tone: 'success',
        title:
          nextAction === 'PIN' ? 'Announcement pinned' : 'Announcement unpinned',
        description: item.title,
      });
    } catch (error) {
      showToast({
        tone: 'error',
        title: 'Unable to update pin status',
        description: getReadableAuthError(error),
      });
    } finally {
      setPinBusyId(null);
    }
  };

  const handleConfirmPublishToggle = async () => {
    if (!publishTarget) return;
    const nextAction = publishTarget.published ? 'UNPUBLISH' : 'PUBLISH';
    setUpdatingPublish(true);
    try {
      await mutateTeacherAnnouncement({
        action: nextAction,
        announcementId: publishTarget.id,
      });
      showToast({
        tone: 'success',
        title:
          nextAction === 'PUBLISH'
            ? 'Announcement published'
            : 'Moved back to drafts',
        description: publishTarget.title,
      });
      setPublishTarget(null);
    } catch (error) {
      showToast({
        tone: 'error',
        title: 'Unable to update announcement',
        description: getReadableAuthError(error),
      });
    } finally {
      setUpdatingPublish(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await mutateTeacherAnnouncement({
        action: 'DELETE',
        announcementId: deleteTarget.id,
      });
      showToast({
        tone: 'warning',
        title: 'Announcement deleted',
        description: deleteTarget.title,
      });
      setDeleteTarget(null);
    } catch (error) {
      showToast({
        tone: 'error',
        title: 'Unable to delete announcement',
        description: getReadableAuthError(error),
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedFilter
          ariaLabel="Filter announcements"
          value={filter}
          onChange={(val) => setFilter(val as AnnouncementFilter)}
          options={[
            { value: 'ALL', label: `All (${announcements.length})` },
            {
              value: 'published',
              label: `Published (${announcements.filter((a) => a.published).length})`,
            },
            {
              value: 'draft',
              label: `Drafts (${announcements.filter((a) => !a.published).length})`,
            },
            {
              value: 'pinned',
              label: `Pinned (${announcements.filter((a) => a.pinned).length})`,
            },
          ]}
        />

        <Button onClick={openCreateModal} className="shrink-0">
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>New Announcement</span>
        </Button>
      </div>

      {loading ? (
        <div className="space-y-3">
          <div className="h-28 animate-pulse rounded-xl border border-[#E2E8F0] bg-white" />
          <div className="h-28 animate-pulse rounded-xl border border-[#E2E8F0] bg-white" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Megaphone className="h-5 w-5" aria-hidden="true" />}
          title={
            announcements.length === 0
              ? 'No announcements yet'
              : 'No matching announcements'
          }
          description="Create and publish programme notices for WEBDEV participants."
          action={
            announcements.length === 0 ? (
              <Button onClick={openCreateModal}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>New Announcement</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const categoryLabel =
              CATEGORY_LABELS[item.category || 'general'] || 'General';
            return (
              <Card
                key={item.id}
                padding="md"
                className={item.pinned ? 'border-blue-200 bg-[#EFF6FF]/25' : ''}
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.pinned ? (
                        <Pin
                          className="h-3.5 w-3.5 text-[#2563EB] shrink-0"
                          aria-label="Pinned announcement"
                        />
                      ) : null}
                      <h3 className="font-display text-base font-semibold text-[#102A43]">
                        {item.title}
                      </h3>
                      <StatusBadge
                        label={item.published ? 'Published' : 'Draft'}
                        tone={item.published ? 'success' : 'neutral'}
                      />
                      {item.pinned ? (
                        <StatusBadge label="Pinned" tone="info" withIcon={false} />
                      ) : null}
                      {item.priority === 'important' ? (
                        <StatusBadge label="Important" tone="warning" />
                      ) : null}
                    </div>
                    <p className="text-sm leading-relaxed text-[#172033] whitespace-pre-line">
                      {item.body}
                    </p>
                    <p className="text-xs text-[#64748B] tabular-nums">
                      {categoryLabel} · By {item.authorName} ·{' '}
                      {item.published
                        ? `Published ${formatTeacherDateTime(item.publishedAt || item.updatedAt)}`
                        : `Saved ${formatTeacherDateTime(item.updatedAt || item.createdAt)}`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleTogglePin(item)}
                      loading={pinBusyId === item.id}
                    >
                      {item.pinned ? (
                        <>
                          <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Unpin</span>
                        </>
                      ) : (
                        <>
                          <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Pin</span>
                        </>
                      )}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openEditModal(item)}
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </Button>
                    <Button
                      size="sm"
                      variant={item.published ? 'outline' : 'primary'}
                      onClick={() => setPublishTarget(item)}
                    >
                      <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{item.published ? 'Unpublish' : 'Publish'}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setDeleteTarget(item)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Delete</span>
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={editingItem ? 'Edit Announcement' : 'New Announcement'}
        description="Publish official announcements for programme participants."
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setModalOpen(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="teacher-announcement-form"
              loading={saving}
            >
              {publishNow
                ? editingItem
                  ? 'Save & Publish'
                  : 'Publish Announcement'
                : 'Save as Draft'}
            </Button>
          </>
        }
      >
        <form
          id="teacher-announcement-form"
          onSubmit={(e) => void handleSaveAnnouncement(e)}
          className="space-y-4"
        >
          {formError ? <AlertBanner tone="error" message={formError} /> : null}

          <FormInput
            label="Announcement Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Week 3 Project Review Schedule"
            required
          />

          <div className="grid gap-4 sm:grid-cols-3">
            <FormSelect
              label="Category"
              value={category}
              onChange={(e) =>
                setCategory(e.target.value as AnnouncementCategory)
              }
              options={[
                { value: 'general', label: 'General' },
                { value: 'schedule', label: 'Class Schedule' },
                { value: 'attendance', label: 'Attendance' },
                { value: 'programme', label: 'Programme' },
              ]}
            />
            <FormSelect
              label="Audience"
              value={audience}
              onChange={(e) =>
                setAudience(
                  e.target.value as 'all' | 'approved_students' | 'track'
                )
              }
              options={[
                { value: 'all', label: 'All Programme Students' },
                { value: 'approved_students', label: 'Approved Students Only' },
                { value: 'track', label: 'Specific Track' },
              ]}
            />
            <FormSelect
              label="Priority"
              value={priority}
              onChange={(e) =>
                setPriority(
                  e.target.value === 'important' ? 'important' : 'normal'
                )
              }
              options={[
                { value: 'normal', label: 'Normal' },
                { value: 'important', label: 'Important' },
              ]}
            />
          </div>

          {audience === 'track' ? (
            <FormSelect
              label="Select Track"
              value={trackId}
              onChange={(e) => setTrackId(e.target.value)}
              placeholder="Choose track"
              options={PROGRAMME_TRACKS.map((track) => ({
                value: track.id,
                label: track.title,
              }))}
            />
          ) : null}

          <div className="space-y-1.5">
            <label
              htmlFor="announcement-body"
              className="block text-sm font-medium text-[#172033]"
            >
              Message
            </label>
            <textarea
              id="announcement-body"
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write a clear announcement for students..."
              required
              className="block w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#172033] placeholder:text-[#64748B]/70 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
            />
          </div>

          <div className="space-y-2.5 pt-1">
            <label className="flex items-center gap-2.5 text-sm text-[#172033] cursor-pointer">
              <input
                type="checkbox"
                checked={publishNow}
                onChange={(e) => setPublishNow(e.target.checked)}
                className="h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
              />
              <span>Publish immediately and notify students</span>
            </label>

            <label className="flex items-center gap-2.5 text-sm text-[#172033] cursor-pointer">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
                className="h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
              />
              <span>Pin this announcement at the top</span>
            </label>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(publishTarget)}
        onClose={() => {
          if (!updatingPublish) setPublishTarget(null);
        }}
        onConfirm={() => void handleConfirmPublishToggle()}
        title={
          publishTarget?.published
            ? 'Move Announcement to Drafts?'
            : 'Publish Announcement?'
        }
        message={
          publishTarget?.published
            ? `Unpublishing "${publishTarget.title}" will hide it from students until published again.`
            : `Publish "${publishTarget?.title ?? ''}" so approved students can view and receive notifications for it?`
        }
        confirmLabel={publishTarget?.published ? 'Unpublish' : 'Publish'}
        loading={updatingPublish}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
        tone="danger"
        title="Delete Announcement?"
        message={`Permanently delete "${deleteTarget?.title ?? ''}"?`}
        confirmLabel="Delete"
        loading={deleting}
      />
    </div>
  );
}
