import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Bell, CheckCheck } from 'lucide-react';
import { PushNotificationSettingsCard } from '../../components/notifications/PushNotificationSettingsCard';
import { AppearanceSettingsCard } from '../../components/theme/ThemeControls';
import {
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
import { formatTeacherDateTime } from '../../utils/auditFormatting';
import { getReadableAuthError } from '../../utils/firebaseErrors';

interface TeacherNotificationsSectionProps {
  notifications: NotificationRecord[];
  loading: boolean;
}

type ReadFilter = 'ALL' | 'UNREAD' | 'READ';
type CategoryFilter = 'all' | 'application' | 'class' | 'attendance' | 'announcement' | 'system';

const CATEGORY_DISPLAY: Record<string, string> = {
  application: 'Applications',
  class: 'Classes',
  attendance: 'Attendance',
  announcement: 'Announcements',
  system: 'Account & System',
};

export function TeacherNotificationsSection({
  notifications,
  loading,
}: TeacherNotificationsSectionProps) {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'inbox' | 'preferences'>('inbox');
  const [readFilter, setReadFilter] = useState<ReadFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const unreadIds = useMemo(
    () => notifications.filter((item) => !item.read).map((item) => item.id),
    [notifications]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((item) => {
      if (readFilter === 'UNREAD' && item.read) return false;
      if (readFilter === 'READ' && !item.read) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
      if (q) {
        const text = `${item.title} ${item.body}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [notifications, readFilter, categoryFilter, searchQuery]);

  const handleMarkRead = async (id: string) => {
    setUpdatingId(id);
    try {
      await markNotificationAsRead(id);
    } catch (error) {
      showToast({
        tone: 'error',
        title: 'Unable to update notification',
        description: getReadableAuthError(error),
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleOpenNotification = async (item: NotificationRecord) => {
    const safeRoute = resolveSafeNotificationRoute('TEACHER_ADMIN', item.actionRoute);
    if (!item.read) {
      void markNotificationAsRead(item.id).catch(() => undefined);
    }
    if (safeRoute) {
      navigate(safeRoute);
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadIds.length === 0) return;
    setMarkingAll(true);
    try {
      await markAllNotificationsAsRead(unreadIds);
      showToast({
        tone: 'success',
        title: 'All notifications marked read',
      });
    } catch (error) {
      showToast({
        tone: 'error',
        title: 'Unable to update notifications',
        description: getReadableAuthError(error),
      });
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedFilter
          ariaLabel="Notification centre views"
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
            <span>{markingAll ? 'Updating...' : 'Mark All Read'}</span>
          </Button>
        ) : null}
      </div>

      {tab === 'preferences' ? (
        <div className="space-y-6">
          <PushNotificationSettingsCard roleLabel="Teacher Admin" />
          <AppearanceSettingsCard />
        </div>
      ) : (
        <>
          <PushNotificationSettingsCard roleLabel="Teacher Admin" compact />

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
                  label="Filter by notification category"
                  value={categoryFilter}
                  onChange={(value) => setCategoryFilter(value as CategoryFilter)}
                  options={[
                    { value: 'all', label: 'All Categories' },
                    { value: 'application', label: 'Applications' },
                    { value: 'class', label: 'Classes' },
                    { value: 'attendance', label: 'Attendance' },
                    { value: 'announcement', label: 'Announcements' },
                    { value: 'system', label: 'Account & System' },
                  ]}
                />
              </div>
            </div>

            <div className="w-full sm:w-64">
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Search notifications..."
                label="Search teacher notifications"
              />
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              <div className="h-20 animate-pulse rounded-xl border border-[#E2E8F0] bg-white" />
              <div className="h-20 animate-pulse rounded-xl border border-[#E2E8F0] bg-white" />
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<Bell className="h-5 w-5" aria-hidden="true" />}
              title={
                notifications.length === 0
                  ? 'No notifications yet'
                  : 'No matching notifications'
              }
              description={
                notifications.length === 0
                  ? 'Student applications, schedule updates, and system alerts will appear here.'
                  : 'Try clearing your search or category filter to view earlier history.'
              }
            />
          ) : (
            <div className="space-y-3">
              {filtered.map((item) => {
                const safeRoute = resolveSafeNotificationRoute(
                  'TEACHER_ADMIN',
                  item.actionRoute
                );
                return (
                  <Card
                    key={item.id}
                    padding="md"
                    className={
                      item.read ? '' : 'border-blue-200 bg-[#EFF6FF]/35'
                    }
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-[#102A43]">
                            {item.title}
                          </p>
                          {!item.read ? (
                            <StatusBadge
                              label="Unread"
                              tone="info"
                              withIcon={false}
                            />
                          ) : null}
                        </div>
                        <p className="text-sm text-[#172033]">{item.body}</p>
                        <p className="text-xs text-[#64748B] tabular-nums">
                          {CATEGORY_DISPLAY[item.category] || 'Programme'} ·{' '}
                          {formatTeacherDateTime(item.createdAt)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {safeRoute ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleOpenNotification(item)}
                          >
                            <span>Open</span>
                            <ArrowUpRight
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          </Button>
                        ) : null}
                        {!item.read ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleMarkRead(item.id)}
                            loading={updatingId === item.id}
                          >
                            Mark Read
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
