import crypto from 'crypto';
import { getAdminServices } from './firebaseAdmin.js';
import { syncUserUnreadCountRtdb } from './notificationService.js';
import { HttpRouteError } from './registrationHandlers.js';

function requireAdmin() {
  const admin = getAdminServices();
  if (!admin) {
    throw new HttpRouteError(
      503,
      'ADMIN_NOT_CONFIGURED',
      'This service is temporarily unavailable. Please try again later.'
    );
  }
  return admin;
}

function sanitizeText(value: unknown, maxLength = 512): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function hashTokenId(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex').slice(0, 40);
}

async function requireVerifiedUser(idToken: string) {
  const admin = requireAdmin();
  const decoded = await admin.auth.verifyIdToken(idToken);
  if (!decoded.uid || decoded.email_verified !== true) {
    throw new HttpRouteError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Email verification is required.'
    );
  }
  return { admin, uid: decoded.uid };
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
  const { admin, uid } = await requireVerifiedUser(idToken);
  const { db } = admin;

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
  const tokenRef = db.collection('fcmTokens').doc(tokenDocId);

  if (action === 'UNREGISTER') {
    const existing = await tokenRef.get();
    if (existing.exists && existing.data()?.userId === uid) {
      await tokenRef.delete();
    }
    return { active: false, updatedAt: now };
  }

  if (action === 'REGISTER') {
    const existing = await tokenRef.get();
    if (existing.exists && existing.data()?.userId !== uid) {
      // Token moved to another signed-in user on the same browser; replace ownership cleanly
      await tokenRef.delete();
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

    await db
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
  const { admin, uid } = await requireVerifiedUser(idToken);
  const { db } = admin;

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

  await db
    .collection('notificationPreferences')
    .doc(uid)
    .set(nextPrefs, { merge: true });

  return nextPrefs;
}

export interface MarkNotificationsReadPayload {
  notificationId?: unknown;
  markAll?: unknown;
}

export async function handleMarkNotificationsRead(
  idToken: string,
  payload: MarkNotificationsReadPayload
): Promise<{ updatedCount: number; unreadCount: number }> {
  const { admin, uid } = await requireVerifiedUser(idToken);
  const { db, rtdb } = admin;
  const now = new Date().toISOString();

  const markAll = payload.markAll === true;
  let updatedCount = 0;

  if (markAll) {
    const unreadSnap = await db
      .collection('notifications')
      .where('userId', '==', uid)
      .where('read', '==', false)
      .get();

    const docs = unreadSnap.docs;
    for (let i = 0; i < docs.length; i += 400) {
      const slice = docs.slice(i, i + 400);
      const batch = db.batch();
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

    const notifRef = db.collection('notifications').doc(notificationId);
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

  const unreadCount = await syncUserUnreadCountRtdb(db, rtdb, uid);
  return { updatedCount, unreadCount };
}
