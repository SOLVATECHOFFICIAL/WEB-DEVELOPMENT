import crypto from 'crypto';
import type { Database } from 'firebase-admin/database';
import type { Firestore } from 'firebase-admin/firestore';
import type { Messaging } from 'firebase-admin/messaging';
import {
  getCachedActiveTeachers,
  getCachedApprovedStudents,
  getCachedFcmTokensForUsers,
  getCachedNotificationPrefsMap,
  invalidateFcmTokensCache,
  prependCachedUserNotification,
  type StoredNotificationPrefs,
} from './firestoreCache.js';

export type NotificationCategoryKey =
  | 'application'
  | 'attendance'
  | 'class'
  | 'announcement'
  | 'system';

export interface NotificationDeliveryParams {
  /** Supporter (global) Firestore storing notifications, notificationPreferences, and fcmTokens */
  db: Firestore;
  /** Primary (identity) Firestore storing studentProfiles and teacherProfiles (defaults to db) */
  identityDb?: Firestore;
  /** Primary RTDB storing unreadNotificationCounts */
  rtdb: Database;
  /** Primary FCM Messaging client matching browser VAPID sender ID */
  messaging: Messaging;
  recipientUids: string[];
  title: string;
  body: string;
  category: NotificationCategoryKey;
  eventType: string;
  actionRoute?: string;
  classId?: string;
  announcementId?: string;
  dedupeKey: string;
  essential?: boolean;
  /** When true, delivers Web Push only without writing Firestore notification docs or updating unread counts */
  pushOnly?: boolean;
  now?: string;
  sortEpochMs?: number;
}

interface StoredPrefs {
  announcements?: boolean;
  classes?: boolean;
  attendance?: boolean;
  pushEnabled?: boolean;
}

function buildDeterministicNotificationId(
  dedupeKey: string,
  userId: string,
  sortEpochMs: number
): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${dedupeKey}::${userId}`)
    .digest('hex')
    .slice(0, 24);
  const safeEpochMs = Number.isFinite(sortEpochMs) ? sortEpochMs : Date.now();
  const revSec = String(
    Math.max(0, 9999999999 - Math.floor(safeEpochMs / 1000))
  ).padStart(10, '0');
  return `ntf0_${revSec}_${hash}`;
}

function isCategoryAllowed(
  category: NotificationCategoryKey,
  essential: boolean,
  prefs: StoredPrefs | undefined
): boolean {
  if (essential || category === 'application' || category === 'system') {
    return true;
  }
  if (!prefs) return true;
  if (category === 'announcement') return prefs.announcements !== false;
  if (category === 'class') return prefs.classes !== false;
  if (category === 'attendance') return prefs.attendance !== false;
  return true;
}

export async function syncUserUnreadCountRtdb(
  db: Firestore,
  rtdb: Database,
  userId: string
): Promise<number> {
  try {
    let count = 0;
    try {
      const aggSnap = await db
        .collection('notifications')
        .where('userId', '==', userId)
        .where('read', '==', false)
        .count()
        .get();
      count = aggSnap.data().count;
    } catch {
      const fallbackSnap = await db
        .collection('notifications')
        .where('userId', '==', userId)
        .limit(120)
        .get();
      count = fallbackSnap.docs.filter((docSnap) => docSnap.data()?.read !== true).length;
    }
    await rtdb.ref(`unreadNotificationCounts/${userId}`).set({
      count,
      updatedAt: Date.now(),
    });
    return count;
  } catch (err) {
    console.warn(
      '[WEBDEV] syncUserUnreadCountRtdb failed:',
      err instanceof Error ? err.message : String(err)
    );
    return 0;
  }
}

export async function deliverNotificationsToUsers(
  params: NotificationDeliveryParams
): Promise<{ notificationsCreated: number; pushSent: number }> {
  const uniqueRecipients = Array.from(
    new Set(params.recipientUids.map((id) => id.trim()).filter(Boolean))
  );
  if (uniqueRecipients.length === 0) {
    return { notificationsCreated: 0, pushSent: 0 };
  }

  const now = params.now || new Date().toISOString();
  const essential =
    Boolean(params.essential) ||
    params.category === 'application' ||
    params.category === 'system';
  const pushOnly = Boolean(params.pushOnly);

  // Load recipient preferences from server cache (minimizes repeated reads across classes)
  const prefsByUid: Map<string, StoredNotificationPrefs> =
    await getCachedNotificationPrefsMap(params.db, uniqueRecipients);

  const eligibleForCategory = uniqueRecipients.filter((uid) =>
    isCategoryAllowed(params.category, essential, prefsByUid.get(uid))
  );
  if (eligibleForCategory.length === 0) {
    return { notificationsCreated: 0, pushSent: 0 };
  }

  let createdUids: string[] = [];
  const createdRecords: Array<{
    uid: string;
    id: string;
    data: Record<string, unknown>;
  }> = [];

  if (!pushOnly) {
    // Write notification docs idempotently (no duplicate notifications on retries)
    const sortEpochMs =
      typeof params.sortEpochMs === 'number' && Number.isFinite(params.sortEpochMs)
        ? params.sortEpochMs
        : Date.parse(now) || Date.now();

    for (let i = 0; i < eligibleForCategory.length; i += 200) {
      const slice = eligibleForCategory.slice(i, i + 200);
      const refs = slice.map((uid) =>
        params.db
          .collection('notifications')
          .doc(
            buildDeterministicNotificationId(params.dedupeKey, uid, sortEpochMs)
          )
      );
      const existingSnaps = await params.db.getAll(...refs);
      const batch = params.db.batch();
      let batchWrites = 0;

      slice.forEach((uid, index) => {
        if (existingSnaps[index]?.exists) {
          return;
        }
        const ref = refs[index];
        const notifData: Record<string, unknown> = {
          id: ref.id,
          userId: uid,
          title: params.title,
          body: params.body,
          category: params.category,
          eventType: params.eventType,
          ...(params.actionRoute ? { actionRoute: params.actionRoute } : {}),
          ...(params.classId ? { classId: params.classId } : {}),
          ...(params.announcementId
            ? { announcementId: params.announcementId }
            : {}),
          dedupeKey: params.dedupeKey,
          essential,
          read: false,
          createdAt: now,
        };
        batch.set(ref, notifData);
        batchWrites += 1;
        createdUids.push(uid);
        createdRecords.push({ uid, id: ref.id, data: notifData });
      });

      if (batchWrites > 0) {
        await batch.commit();
      }
    }

    if (createdUids.length === 0) {
      return { notificationsCreated: 0, pushSent: 0 };
    }

    for (const rec of createdRecords) {
      prependCachedUserNotification(rec.uid, rec.id, rec.data);
    }

    // Update unread counts in Primary RTDB for affected recipients
    await Promise.all(
      createdUids.map((uid) => syncUserUnreadCountRtdb(params.db, params.rtdb, uid))
    );
  } else {
    createdUids = [];
  }

  // Filter recipients eligible for Web Push
  const pushCandidates = pushOnly ? eligibleForCategory : createdUids;
  const pushRecipientUids = pushCandidates.filter((uid) => {
    const prefs = prefsByUid.get(uid);
    return prefs?.pushEnabled !== false;
  });

  if (pushRecipientUids.length === 0) {
    return { notificationsCreated: createdUids.length, pushSent: 0 };
  }

  // Collect active FCM tokens from cached Supporter Firestore lookup
  const tokenDocs = await getCachedFcmTokensForUsers(
    params.db,
    pushRecipientUids
  );

  if (tokenDocs.length === 0) {
    return { notificationsCreated: createdUids.length, pushSent: 0 };
  }

  let pushSent = 0;
  const obsoleteTokens: Array<{ refId: string; userId: string }> = [];
  const safeLink =
    params.actionRoute && params.actionRoute.startsWith('/')
      ? params.actionRoute
      : '/';

  const isUrgentPush =
    essential || params.category === 'class' || params.category === 'attendance';

  for (let i = 0; i < tokenDocs.length; i += 500) {
    const slice = tokenDocs.slice(i, i + 500);
    try {
      const multicastRes = await params.messaging.sendEachForMulticast({
        tokens: slice.map((item) => item.token),
        notification: {
          title: params.title,
          body: params.body,
        },
        data: {
          title: params.title,
          body: params.body,
          category: params.category,
          eventType: params.eventType,
          actionRoute: safeLink,
          dedupeKey: params.dedupeKey,
          essential: essential ? 'true' : 'false',
          pushOnly: pushOnly ? 'true' : 'false',
          urgent: isUrgentPush ? 'true' : 'false',
          ...(params.classId ? { classId: params.classId } : {}),
          ...(params.announcementId
            ? { announcementId: params.announcementId }
            : {}),
        },
        webpush: {
          headers: {
            TTL: isUrgentPush ? '3600' : '86400',
            Urgency: isUrgentPush ? 'high' : 'normal',
          },
          notification: {
            title: params.title,
            body: params.body,
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            tag: params.dedupeKey,
            renotify: true,
            silent: false,
            requireInteraction: Boolean(essential),
          },
          fcmOptions: {
            link: safeLink,
          },
        },
      });

      pushSent += multicastRes.successCount;

      multicastRes.responses.forEach((resp, idx) => {
        if (!resp.success) {
          const code = resp.error?.code;
          if (
            code === 'messaging/registration-token-not-registered' ||
            code === 'messaging/invalid-registration-token' ||
            code === 'messaging/mismatched-credential'
          ) {
            obsoleteTokens.push({
              refId: slice[idx].refId,
              userId: slice[idx].userId,
            });
          } else if (code) {
            console.warn(
              `[WEBDEV] FCM delivery failed (${code}) for user ${slice[idx].userId}: ${resp.error?.message || ''}`
            );
          }
        }
      });
    } catch (err) {
      console.warn(
        '[WEBDEV] FCM multicast send error:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  if (obsoleteTokens.length > 0) {
    try {
      const cleanupBatch = params.db.batch();
      const affectedUids = new Set<string>();
      for (const entry of obsoleteTokens) {
        cleanupBatch.delete(params.db.collection('fcmTokens').doc(entry.refId));
        affectedUids.add(entry.userId);
      }
      await cleanupBatch.commit();
      for (const uid of affectedUids) {
        invalidateFcmTokensCache(uid);
      }
    } catch {
      // Non-fatal obsolete token cleanup
    }
  }

  return { notificationsCreated: createdUids.length, pushSent };
}

export async function deliverNotificationsToApprovedStudents(
  params: Omit<NotificationDeliveryParams, 'recipientUids'> & {
    trackIdFilter?: string;
  }
): Promise<{ notificationsCreated: number; pushSent: number }> {
  try {
    const profileDb = params.identityDb ?? params.db;
    const approvedDocs = await getCachedApprovedStudents(profileDb);

    if (approvedDocs.length === 0) {
      return { notificationsCreated: 0, pushSent: 0 };
    }

    let recipientDocs = approvedDocs;
    if (params.trackIdFilter) {
      const filtered = recipientDocs.filter((docItem) => {
        const data = docItem.data as {
          trackId?: string;
          academic?: { programmeId?: string };
        };
        return (
          data?.trackId === params.trackIdFilter ||
          data?.academic?.programmeId === params.trackIdFilter
        );
      });
      if (filtered.length > 0) {
        recipientDocs = filtered;
      }
    }

    return deliverNotificationsToUsers({
      ...params,
      recipientUids: recipientDocs.map((docItem) => docItem.id),
    });
  } catch {
    return { notificationsCreated: 0, pushSent: 0 };
  }
}

export async function deliverNotificationsToActiveTeachers(
  params: Omit<NotificationDeliveryParams, 'recipientUids'>
): Promise<{ notificationsCreated: number; pushSent: number }> {
  try {
    const profileDb = params.identityDb ?? params.db;
    const teacherDocs = await getCachedActiveTeachers(profileDb);

    if (teacherDocs.length === 0) {
      return { notificationsCreated: 0, pushSent: 0 };
    }

    return deliverNotificationsToUsers({
      ...params,
      recipientUids: teacherDocs.map((docItem) => docItem.id),
    });
  } catch {
    return { notificationsCreated: 0, pushSent: 0 };
  }
}
