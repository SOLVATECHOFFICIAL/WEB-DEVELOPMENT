import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Bell, CheckCheck } from 'lucide-react';
import { PushNotificationSettingsCard } from '../../components/notifications/PushNotificationSettingsCard';
import { AppearanceSettingsCard } from '../../components/theme/ThemeControls';
import {
  AlertBanner,
  Button,
  Card,
  EmptyState,
  SearchInput,
  SegmentedFilter,
  SelectFilter,
  StatusBadge,
} from '../../components/ui';
import { useToast } from '../../context/toastContext';
import {
  formatUnreadCount,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  resolveSafeNotificationRoute,
} from '../../services/notificationService';
import type { NotificationRecord } from '../../types/programme';
import { getReadableAuthError } from '../../utils/firebaseErrors';

function formatTimestamp(iso?: string): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type ReadFilter = 'ALL' | 'UNREAD' | 'READ';
type CategoryFilter =
  | 'all'
  | 'class'
  | 'announcement'
  | 'attendance'
  | 'application'
  | 'system';

const CATEGORY_DISPLAY: Record<string, string> = {
  class: 'Classes',
  announcement: 'Announcements',
  attendance: 'Attendance',
  application: 'Account & Application',
  system: 'Programme Update',
};

export function StudentNotificationsSection({
  notifications,
}: {
  notifications: NotificationRecord[];
}) {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'inbox' | 'preferences'>('inbox');
  const [readFilter, setReadFilter] = useState<ReadFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unreadIds = useMemo(
    () => notifications.filter((n) => !n.read).map((n) => n.id),
    [notifications]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((note) => {
      if (readFilter === 'UNREAD' && note.read) return false;
      if (readFilter === 'READ' && !note.read) return false;
      if (categoryFilter !== 'all' && note.category !== categoryFilter) {
        return false;
      }
      if (q) {
        const text = `${note.title} ${note.body}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [notifications, readFilter, categoryFilter, searchQuery]);

  const handleMarkRead = async (id: string) => {
    setError(null);
    setBusyId(id);
    try {
      await markNotificationAsRead(id);
    } catch (err) {
      setError(getReadableAuthError(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenNotification = (note: NotificationRecord) => {
    const safeRoute = resolveSafeNotificationRoute('STUDENT', note.actionRoute);
    if (!note.read) {
      void markNotificationAsRead(note.id).catch(() => undefined);
    }
    if (safeRoute) {
      navigate(safeRoute);
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadIds.length === 0) return;
    setError(null);
    setMarkingAll(true);
    try {
      await markAllNotificationsAsRead(unreadIds);
      showToast({
        tone: 'success',
        title: 'All notifications marked read',
      });
    } catch (err) {
      setError(getReadableAuthError(err));
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedFilter
          ariaLabel="Student notification centre views"
          value={tab}
          onChange={(val) => setTab(val as 'inbox' | 'preferences')}
          options={[
            {
              value: 'inbox',
              label:
                unreadIds.length > 0
                  ? `Notifications (${formatUnreadCount(unreadIds.length)} unread)`
                  : 'Notifications',
            },
            { value: 'preferences', label: 'Preferences & Push Alerts' },
          ]}
        />

        {tab === 'inbox' && unreadIds.length > 0 ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleMarkAllRead()}
            loading={markingAll}
          >
            {!markingAll ? (
              <CheckCheck className="h-4 w-4" aria-hidden="true" />
            ) : null}
            <span>{markingAll ? 'Updating...' : 'Mark All as Read'}</span>
          </Button>
        ) : null}
      </div>

      {tab === 'preferences' ? (
        <div className="space-y-6">
          <PushNotificationSettingsCard roleLabel="WEBDEV student" />
          <AppearanceSettingsCard />
        </div>
      ) : (
        <>
          <PushNotificationSettingsCard roleLabel="WEBDEV student" compact />

          <div className="flex flex-col gap-3 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <SegmentedFilter
                ariaLabel="Filter notifications by read state"
                value={readFilter}
                onChange={(val) => setReadFilter(val as ReadFilter)}
                options={[
                  { value: 'ALL', label: `All (${notifications.length})` },
                  {
                    value: 'UNREAD',
                    label: `Unread (${formatUnreadCount(unreadIds.length)})`,
                  },
                  {
                    value: 'READ',
                    label: `History (${Math.max(0, notifications.length - unreadIds.length)})`,
                  },
                ]}
              />

              <div className="w-44">
                <SelectFilter
                  label="Filter notifications by category"
                  value={categoryFilter}
                  onChange={(value) => setCategoryFilter(value as CategoryFilter)}
                  options={[
                    { value: 'all', label: 'All Categories' },
                    { value: 'announcement', label: 'Announcements' },
                    { value: 'class', label: 'Classes' },
                    { value: 'attendance', label: 'Attendance' },
                    { value: 'application', label: 'Account Status' },
                    { value: 'system', label: 'Programme Updates' },
                  ]}
                />
              </div>
            </div>

            <div className="w-full sm:w-64">
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Search notifications..."
                label="Search student notifications"
              />
            </div>
          </div>

          {error ? <AlertBanner tone="error" message={error} /> : null}

          {filtered.length === 0 ? (
            <EmptyState
              icon={<Bell className="h-5 w-5" aria-hidden="true" />}
              title={
                notifications.length === 0
                  ? 'No notifications yet'
                  : 'No matching notifications'
              }
              description={
                notifications.length === 0
                  ? 'Alerts for classes, announcements, and attendance will appear here.'
                  : 'Try adjusting your search or filter to view notification history.'
              }
            />
          ) : (
            <div className="space-y-3">
              {filtered.map((note) => {
                const safeRoute = resolveSafeNotificationRoute(
                  'STUDENT',
                  note.actionRoute
                );
                return (
                  <Card
                    key={note.id}
                    padding="md"
                    className={
                      note.read ? '' : 'border-blue-200 bg-[#EFF6FF]/35'
                    }
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-sm font-semibold text-[#172033]">
                            {note.title}
                          </h2>
                          {!note.read ? (
                            <StatusBadge
                              label="Unread"
                              tone="info"
                              withIcon={false}
                            />
                          ) : null}
                        </div>
                        <p className="text-sm leading-relaxed text-[#64748B]">
                          {note.body}
                        </p>
                        <p className="text-xs text-[#64748B]">
                          {CATEGORY_DISPLAY[note.category] || 'Programme'} ·{' '}
                          {formatTimestamp(note.createdAt)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {safeRoute ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenNotification(note)}
                          >
                            <span>Open</span>
                            <ArrowUpRight
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          </Button>
                        ) : null}
                        {!note.read ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleMarkRead(note.id)}
                            loading={busyId === note.id}
                          >
                            {busyId === note.id ? 'Saving...' : 'Mark as Read'}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
