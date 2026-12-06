import crypto from 'crypto';
import {
  getAdminConfigurationMessage,
  getGlobalStorageServices,
} from './firebaseAdmin.js';
import {
  getCachedFcmTokensForUsers,
  getCachedNotificationPrefsMap,
  getCachedUserNotifications,
  invalidateFcmTokensCache,
  invalidateUserNotificationsCache,
  invalidateUserPrefsCache,
} from './firestoreCache.js';
import {
  deliverNotificationsToUsers,
  syncUserUnreadCountRtdb,
} from './notificationService.js';
import { HttpRouteError } from './registrationHandlers.js';
import { verifyTeacherFromIdToken } from './teacherAuth.js';

function requireGlobalServices() {
  const services = getGlobalStorageServices();
  if (!services) {
    throw new HttpRouteError(
      503,
      'ADMIN_NOT_CONFIGURED',
      getAdminConfigurationMessage()
    );
  }
  return services;
}

function sanitizeText(value: unknown, maxLength = 512): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function hashTokenId(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex').slice(0, 40);
}

async function requireVerifiedUser(idToken: string) {
  const services = requireGlobalServices();
  const decoded = await services.primary.auth.verifyIdToken(idToken);
  if (!decoded.uid || decoded.email_verified !== true) {
    throw new HttpRouteError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Email verification is required.'
    );
  }
  return { services, uid: decoded.uid };
}

export interface PushSubscriptionPayload {
  action?: unknown;
  token?: unknown;
  platform?: unknown;
  userAgentLabel?: unknown;
}

export async function handlePushSubscriptionMutation(
  idToken: string,
  payload: PushSubscriptionPayload
): Promise<{ active: boolean; updatedAt: string }> {
  const { services, uid } = await requireVerifiedUser(idToken);
  const { globalDb } = services;

  const action = sanitizeText(payload.action, 20).toUpperCase();
  const token = sanitizeText(payload.token, 512);
  const platform = sanitizeText(payload.platform, 32) || 'web';
  const userAgentLabel = sanitizeText(payload.userAgentLabel, 120) || 'Browser';
  const now = new Date().toISOString();

  if (!token || token.length < 10) {
    throw new HttpRouteError(
      400,
      'INVALID_PUSH_TOKEN',
      'Valid push subscription token is required.'
    );
  }

  const tokenDocId = hashTokenId(token);
  const tokenRef = globalDb.collection('fcmTokens').doc(tokenDocId);

  if (action === 'UNREGISTER') {
    const existing = await tokenRef.get();
    if (existing.exists && existing.data()?.userId === uid) {
      await tokenRef.delete();
      invalidateFcmTokensCache(uid);
    }
    return { active: false, updatedAt: now };
  }

  if (action === 'REGISTER') {
    const existing = await tokenRef.get();
    const previousOwnerUid = existing.exists
      ? (existing.data()?.userId as string | undefined)
      : undefined;
    if (previousOwnerUid && previousOwnerUid !== uid) {
      // Token moved to another signed-in user on the same browser; replace ownership cleanly
      await tokenRef.delete();
      invalidateFcmTokensCache(previousOwnerUid);
    }

    await tokenRef.set({
      id: tokenDocId,
      userId: uid,
      token,
      platform: ['android', 'ios_pwa', 'desktop', 'web'].includes(platform)
        ? platform
        : 'web',
      userAgentLabel,
      active: true,
      createdAt: existing.exists ? existing.data()?.createdAt || now : now,
      updatedAt: now,
      lastSeenAt: now,
    });

    await globalDb
      .collection('notificationPreferences')
      .doc(uid)
      .set(
        {
          userId: uid,
          pushEnabled: true,
          essentialAccountAlerts: true,
          updatedAt: now,
        },
        { merge: true }
      );

    invalidateFcmTokensCache(uid);
    invalidateUserPrefsCache(uid);
    return { active: true, updatedAt: now };
  }

  throw new HttpRouteError(
    400,
    'INVALID_ACTION',
    'Unsupported push subscription action.'
  );
}

export interface NotificationPreferencesPayload {
  announcements?: unknown;
  classes?: unknown;
  attendance?: unknown;
  pushEnabled?: unknown;
}

export async function handleGetNotificationPreferences(
  idToken: string
): Promise<{
  userId: string;
  announcements: boolean;
  classes: boolean;
  attendance: boolean;
  pushEnabled: boolean;
  essentialAccountAlerts: true;
  updatedAt: string;
  registeredTokenHashes: string[];
}> {
  const { services, uid } = await requireVerifiedUser(idToken);
  const [prefsMap, tokenDocs] = await Promise.all([
    getCachedNotificationPrefsMap(services.globalDb, [uid]),
    getCachedFcmTokensForUsers(services.globalDb, [uid]).catch(() => []),
  ]);
  const stored = prefsMap.get(uid) as
    | ({ updatedAt?: string } & Record<string, unknown>)
    | undefined;

  return {
    userId: uid,
    announcements: stored?.announcements !== false,
    classes: stored?.classes !== false,
    attendance: stored?.attendance !== false,
    pushEnabled: Boolean(stored?.pushEnabled),
    essentialAccountAlerts: true,
    updatedAt: typeof stored?.updatedAt === 'string' ? stored.updatedAt : '',
    registeredTokenHashes: tokenDocs.map((item) => item.refId),
  };
}

export async function handleUpdateNotificationPreferences(
  idToken: string,
  payload: NotificationPreferencesPayload
): Promise<{
  userId: string;
  announcements: boolean;
  classes: boolean;
  attendance: boolean;
  pushEnabled: boolean;
  essentialAccountAlerts: true;
  updatedAt: string;
}> {
  const { services, uid } = await requireVerifiedUser(idToken);
  const { globalDb } = services;

  const now = new Date().toISOString();
  const nextPrefs = {
    userId: uid,
    announcements: payload.announcements !== false,
    classes: payload.classes !== false,
    attendance: payload.attendance !== false,
    pushEnabled: payload.pushEnabled !== false,
    essentialAccountAlerts: true as const,
    updatedAt: now,
  };

  await globalDb
    .collection('notificationPreferences')
    .doc(uid)
    .set(nextPrefs, { merge: true });

  invalidateUserPrefsCache(uid);
  return nextPrefs;
}

export async function handleGetUserNotifications(
  idToken: string,
  forceRefresh = false
): Promise<{ notifications: Array<Record<string, unknown>> }> {
  const { services, uid } = await requireVerifiedUser(idToken);
  const items = await getCachedUserNotifications(
    services.globalDb,
    uid,
    forceRefresh,
    80
  );
  return {
    notifications: items.map((docItem) => ({
      ...docItem.data,
      id: docItem.id,
    })),
  };
}

export interface MarkNotificationsReadPayload {
  notificationId?: unknown;
  markAll?: unknown;
}

export async function handleMarkNotificationsRead(
  idToken: string,
  payload: MarkNotificationsReadPayload
): Promise<{ updatedCount: number; unreadCount: number }> {
  const { services, uid } = await requireVerifiedUser(idToken);
  const { primary, globalDb } = services;
  const now = new Date().toISOString();

  const markAll = payload.markAll === true;
  let updatedCount = 0;

  if (markAll) {
    const unreadSnap = await globalDb
      .collection('notifications')
      .where('userId', '==', uid)
      .where('read', '==', false)
      .get();

    const docs = unreadSnap.docs;
    for (let i = 0; i < docs.length; i += 400) {
      const slice = docs.slice(i, i + 400);
      const batch = globalDb.batch();
      for (const docSnap of slice) {
        batch.set(
          docSnap.ref,
          { read: true, readAt: now },
          { merge: true }
        );
        updatedCount += 1;
      }
      await batch.commit();
    }
  } else {
    const notificationId = sanitizeText(payload.notificationId, 128);
    if (!notificationId || !/^[a-zA-Z0-9_-]+$/.test(notificationId)) {
      throw new HttpRouteError(
        400,
        'VALIDATION_ERROR',
        'Valid notification ID is required.'
      );
    }

    const notifRef = globalDb.collection('notifications').doc(notificationId);
    const snap = await notifRef.get();
    if (!snap.exists) {
      throw new HttpRouteError(
        404,
        'NOTIFICATION_NOT_FOUND',
        'Notification was not found.'
      );
    }
    if (snap.data()?.userId !== uid) {
      throw new HttpRouteError(
        403,
        'FORBIDDEN',
        'You can only update your own notifications.'
      );
    }

    if (snap.data()?.read !== true) {
      await notifRef.set({ read: true, readAt: now }, { merge: true });
      updatedCount = 1;
    }
  }

  invalidateUserNotificationsCache(uid);
  const unreadCount = await syncUserUnreadCountRtdb(
    globalDb,
    primary.rtdb,
    uid
  );
  return { updatedCount, unreadCount };
}

export async function handleSendTestNotification(
  idToken: string
): Promise<{
  ok: true;
  notificationsCreated: number;
  pushSent: number;
  registeredDevices: number;
}> {
  const { services, uid } = await requireVerifiedUser(idToken);
  const { primary, globalDb } = services;

  let actionRoute = '/student/notifications';
  try {
    const teacherRes = await verifyTeacherFromIdToken(idToken);
    if (teacherRes.authorized && teacherRes.role === 'TEACHER_ADMIN') {
      actionRoute = '/teacher/notifications';
    }
  } catch {
    actionRoute = '/student/notifications';
  }

  const tokenDocs = await getCachedFcmTokensForUsers(globalDb, [uid]).catch(
    () => []
  );
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const res = await deliverNotificationsToUsers({
    db: globalDb,
    identityDb: primary.db,
    rtdb: primary.rtdb,
    messaging: primary.messaging,
    recipientUids: [uid],
    title: 'WEBDEV Test Notification',
    body: 'Real-time device push and in-app notification delivery are working.',
    category: 'system',
    eventType: 'test_push',
    actionRoute,
    dedupeKey: `test_push_${uid}_${nowMs}`,
    essential: true,
    pushOnly: false,
    now: nowIso,
    sortEpochMs: nowMs,
  });

  return {
    ok: true,
    notificationsCreated: res.notificationsCreated,
    pushSent: res.pushSent,
    registeredDevices: tokenDocs.length,
  };
}
