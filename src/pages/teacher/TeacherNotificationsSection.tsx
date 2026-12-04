import { useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  StatusBadge,
} from '../../components/ui';
import { useToast } from '../../context/toastContext';
import {
  markAllStudentNotificationsRead,
  markStudentNotificationRead,
} from '../../services/studentService';
import type { NotificationRecord } from '../../types/programme';
import { formatTeacherDateTime } from '../../utils/auditFormatting';
import { getReadableAuthError } from '../../utils/firebaseErrors';

interface TeacherNotificationsSectionProps {
  notifications: NotificationRecord[];
  loading: boolean;
}

export function TeacherNotificationsSection({
  notifications,
  loading,
}: TeacherNotificationsSectionProps) {
  const { showToast } = useToast();
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const unreadIds = notifications.filter((item) => !item.read).map((i) => i.id);

  const handleMarkRead = async (id: string) => {
    setUpdatingId(id);
    try {
      await markStudentNotificationRead(id);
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

  const handleMarkAllRead = async () => {
    if (unreadIds.length === 0) return;
    setMarkingAll(true);
    try {
      await markAllStudentNotificationsRead(unreadIds);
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
      {unreadIds.length > 0 ? (
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleMarkAllRead()}
            loading={markingAll}
          >
            <CheckCheck className="h-4 w-4" aria-hidden="true" />
            <span>Mark All Read</span>
          </Button>
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-3">
          <div className="h-20 animate-pulse rounded-xl border border-[#E2E8F0] bg-white" />
          <div className="h-20 animate-pulse rounded-xl border border-[#E2E8F0] bg-white" />
        </div>
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-5 w-5" aria-hidden="true" />}
          title="No notifications yet"
          description="Programme alerts and instructor notices will appear here."
        />
      ) : (
        <div className="space-y-3">
          {notifications.map((item) => (
            <Card key={item.id} padding="md">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-[#102A43]">
                      {item.title}
                    </p>
                    {!item.read ? (
                      <StatusBadge label="Unread" tone="info" />
                    ) : null}
                  </div>
                  <p className="text-sm text-[#172033]">{item.body}</p>
                  <p className="text-xs text-[#64748B] tabular-nums">
                    {formatTeacherDateTime(item.createdAt)}
                  </p>
                </div>

                {!item.read ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleMarkRead(item.id)}
                    loading={updatingId === item.id}
                    className="shrink-0"
                  >
                    Mark Read
                  </Button>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
