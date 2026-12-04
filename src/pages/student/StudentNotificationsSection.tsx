import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import {
  AlertBanner,
  Button,
  Card,
  EmptyState,
  StatusBadge,
} from '../../components/ui';
import {
  markAllStudentNotificationsRead,
  markStudentNotificationRead,
} from '../../services/studentService';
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

function getSafeStudentRoute(route?: string): string | null {
  if (!route) return null;
  return route.startsWith('/student') ? route : null;
}

export function StudentNotificationsSection({
  notifications,
}: {
  notifications: NotificationRecord[];
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);

  const handleMarkRead = async (id: string) => {
    setError(null);
    setBusyId(id);
    try {
      await markStudentNotificationRead(id);
    } catch (err) {
      setError(getReadableAuthError(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadIds.length === 0) return;
    setError(null);
    setMarkingAll(true);
    try {
      await markAllStudentNotificationsRead(unreadIds);
    } catch (err) {
      setError(getReadableAuthError(err));
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <span className="text-sm font-medium text-[#172033]">
            Your Notifications
          </span>
          <StatusBadge
            label={`${unreadIds.length} Unread`}
            tone={unreadIds.length > 0 ? 'info' : 'neutral'}
            withIcon={false}
          />
        </div>

        {unreadIds.length > 0 ? (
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

      {error ? <AlertBanner tone="error" message={error} /> : null}

      {notifications.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-5 w-5" aria-hidden="true" />}
          title="No notifications yet"
          description="Alerts for your account will appear here."
        />
      ) : (
        <div className="space-y-3">
          {notifications.map((note) => {
            const safeRoute = getSafeStudentRoute(note.actionRoute);
            return (
              <Card
                key={note.id}
                padding="md"
                className={note.read ? '' : 'border-blue-200 bg-[#EFF6FF]/35'}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-[#172033]">
                        {note.title}
                      </h2>
                      {!note.read ? (
                        <StatusBadge label="Unread" tone="info" withIcon={false} />
                      ) : null}
                      <span className="text-[11px] uppercase tracking-wide text-[#64748B]">
                        {note.category}
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed text-[#64748B]">
                      {note.body}
                    </p>
                    <p className="text-xs text-[#64748B]">
                      {formatTimestamp(note.createdAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {safeRoute ? (
                      <Link
                        to={safeRoute}
                        className="inline-flex min-h-[36px] items-center rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#172033] hover:bg-[#F8FAFC]"
                      >
                        Open
                      </Link>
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
    </div>
  );
}
