import {
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import type {
  NotificationPreferencesRecord,
  UserRole,
} from '../types/programme';
import { parseApiResponse } from '../utils/apiResponse';
import { AuthDomainError } from '../utils/firebaseErrors';
import {
  createApiSignalSubscription,
  emitAppRefreshEvent,
} from './apiSubscription';

export const NOTIF_PREFS_UPDATED_EVENT = 'webdev-notif-prefs-updated';
export const NOTIFICATIONS_UPDATED_EVENT = 'webdev-notifications-updated';

export interface NotificationPreferencesInput {
  announcements: boolean;
  classes: boolean;
  attendance: boolean;
  pushEnabled: boolean;
}

export function getDefaultNotificationPreferences(
  userId: string
): NotificationPreferencesRecord {
  return {
    userId,
    announcements: true,
    classes: true,
    attendance: true,
    pushEnabled: false,
    essentialAccountAlerts: true,
    updatedAt: '',
  };
}

export function formatUnreadCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '0';
  return count > 999 ? '999+' : String(Math.floor(count));
}

export function resolveSafeNotificationRoute(
  role: UserRole,
  rawRoute?: string
): string | null {
  if (!rawRoute || typeof rawRoute !== 'string') return null;
  const trimmed = rawRoute.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null;
  const allowedPrefix = role === 'TEACHER_ADMIN' ? '/teacher' : '/student';
  return trimmed.startsWith(allowedPrefix) ? trimmed : null;
}

export function subscribeToNotificationPreferences(
  uid: string,
  onData: (prefs: NotificationPreferencesRecord) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return createApiSignalSubscription<
    NotificationPreferencesRecord,
    NotificationPreferencesRecord
  >({
    endpoint: '/api/notifications/preferences',
    cacheKey: `notification-preferences:${uid}`,
    staleTimeMs: 5 * 60_000,
    appendRefreshOnSignal: true,
    mapResponse: (data) => ({
      userId: uid,
      announcements: data.announcements !== false,
      classes: data.classes !== false,
      attendance: data.attendance !== false,
      pushEnabled: Boolean(data.pushEnabled),
      essentialAccountAlerts: true,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
    }),
    onData,
    onError,
    windowEvents: [NOTIF_PREFS_UPDATED_EVENT],
    createFirestoreFallback: () => {
      if (!db) {
        onData(getDefaultNotificationPreferences(uid));
        return () => {};
      }
      return onSnapshot(
        doc(db, 'notificationPreferences', uid),
        (snapshot) => {
          if (!snapshot.exists()) {
            onData(getDefaultNotificationPreferences(uid));
            return;
          }
          const data = snapshot.data() as Partial<NotificationPreferencesRecord>;
          onData({
            userId: uid,
            announcements: data.announcements !== false,
            classes: data.classes !== false,
            attendance: data.attendance !== false,
            pushEnabled: Boolean(data.pushEnabled),
            essentialAccountAlerts: true,
            updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
          });
        },
        (error) => {
          onError?.(error);
        }
      );
    },
  });
}

export async function updateNotificationPreferences(
  input: NotificationPreferencesInput
): Promise<NotificationPreferencesRecord> {
  if (!auth?.currentUser) {
    throw new AuthDomainError(
      'not-authenticated',
      'Sign in to update notification preferences.'
    );
  }

  const uid = auth.currentUser.uid;
  const idToken = await auth.currentUser.getIdToken(true);
  const response = await fetch('/api/notifications/preferences', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });

  const parsed = await parseApiResponse<NotificationPreferencesRecord>(response);
  if (parsed.ok && parsed.data) {
    emitAppRefreshEvent(NOTIF_PREFS_UPDATED_EVENT);
    return parsed.data;
  }

  if (
    (parsed.code === 'ADMIN_NOT_CONFIGURED' ||
      parsed.code === 'API_UNAVAILABLE') &&
    db
  ) {
    const now = new Date().toISOString();
    const record: NotificationPreferencesRecord = {
      userId: uid,
      announcements: input.announcements,
      classes: input.classes,
      attendance: input.attendance,
      pushEnabled: input.pushEnabled,
      essentialAccountAlerts: true,
      updatedAt: now,
    };
    await setDoc(doc(db, 'notificationPreferences', uid), record, {
      merge: true,
    });
    emitAppRefreshEvent(NOTIF_PREFS_UPDATED_EVENT);
    return record;
  }

  throw new AuthDomainError(
    parsed.code || 'preferences-update-failed',
    parsed.error || 'Unable to save notification preferences.'
  );
}

export async function markNotificationAsRead(
  notificationId: string
): Promise<void> {
  if (!notificationId) return;

  if (auth?.currentUser) {
    const idToken = await auth.currentUser.getIdToken(true);
    const response = await fetch('/api/notifications/read', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ notificationId }),
    });

    const parsed = await parseApiResponse<{
      updatedCount: number;
      unreadCount: number;
    }>(response);

    if (parsed.ok) {
      emitAppRefreshEvent(NOTIFICATIONS_UPDATED_EVENT);
      return;
    }

    if (
      parsed.code !== 'ADMIN_NOT_CONFIGURED' &&
      parsed.code !== 'API_UNAVAILABLE'
    ) {
      throw new AuthDomainError(
        parsed.code || 'notification-read-failed',
        parsed.error || 'Unable to update notification status.'
      );
    }
  }

  if (db) {
    await updateDoc(doc(db, 'notifications', notificationId), {
      read: true,
      readAt: new Date().toISOString(),
    });
    emitAppRefreshEvent(NOTIFICATIONS_UPDATED_EVENT);
  }
}

export async function markAllNotificationsAsRead(
  unreadIds: string[]
): Promise<void> {
  if (unreadIds.length === 0) return;

  if (auth?.currentUser) {
    const idToken = await auth.currentUser.getIdToken(true);
    const response = await fetch('/api/notifications/read', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ markAll: true }),
    });

    const parsed = await parseApiResponse<{
      updatedCount: number;
      unreadCount: number;
    }>(response);

    if (parsed.ok) {
      emitAppRefreshEvent(NOTIFICATIONS_UPDATED_EVENT);
      return;
    }

    if (
      parsed.code !== 'ADMIN_NOT_CONFIGURED' &&
      parsed.code !== 'API_UNAVAILABLE'
    ) {
      throw new AuthDomainError(
        parsed.code || 'notifications-read-failed',
        parsed.error || 'Unable to mark notifications as read.'
      );
    }
  }

  if (db) {
    const now = new Date().toISOString();
    const batch = writeBatch(db);
    for (const id of unreadIds) {
      batch.update(doc(db, 'notifications', id), { read: true, readAt: now });
    }
    await batch.commit();
    emitAppRefreshEvent(NOTIFICATIONS_UPDATED_EVENT);
  }
}
