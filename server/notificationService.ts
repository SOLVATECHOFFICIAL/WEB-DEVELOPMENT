import crypto from 'crypto';
import type { Database } from 'firebase-admin/database';
import type { Firestore } from 'firebase-admin/firestore';
import type { Messaging } from 'firebase-admin/messaging';

export type NotificationCategoryKey =
  | 'application'
  | 'attendance'
  | 'class'
  | 'announcement'
  | 'system';

export interface NotificationDeliveryParams {
  db: Firestore;
  rtdb: Database;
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
  now?: string;
}

interface StoredPrefs {
  announcements?: boolean;
  classes?: boolean;
  attendance?: boolean;
  pushEnabled?: boolean;
}

function buildDeterministicNotificationId(dedupeKey: string, userId: string): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${dedupeKey}::${userId}`)
    .digest('hex')
    .slice(0, 32);
  return `ntf_${hash}`;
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
    const unreadSnap = await db
      .collection('notifications')
      .where('userId', '==', userId)
      .where('read', '==', false)
      .get();
    const count = unreadSnap.size;
    await rtdb.ref(`unreadNotificationCounts/${userId}`).set({
      count,
      updatedAt: Date.now(),
    });
    return count;
  } catch {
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

  // Load recipient preferences in chunks
  const prefsByUid = new Map<string, StoredPrefs>();
  for (let i = 0; i < uniqueRecipients.length; i += 100) {
    const slice = uniqueRecipients.slice(i, i + 100);
    const refs = slice.map((uid) =>
      params.db.collection('notificationPreferences').doc(uid)
    );
    const snaps = await params.db.getAll(...refs);
    for (const snap of snaps) {
      if (snap.exists) {
        prefsByUid.set(snap.id, snap.data() as StoredPrefs);
      }
    }
  }

  const eligibleForInApp = uniqueRecipients.filter((uid) =>
    isCategoryAllowed(params.category, essential, prefsByUid.get(uid))
  );
  if (eligibleForInApp.length === 0) {
    return { notificationsCreated: 0, pushSent: 0 };
  }

  // Write notification docs idempotently (no duplicate notifications on retries)
  const createdUids: string[] = [];
  for (let i = 0; i < eligibleForInApp.length; i += 200) {
    const slice = eligibleForInApp.slice(i, i + 200);
    const refs = slice.map((uid) =>
      params.db
        .collection('notifications')
        .doc(buildDeterministicNotificationId(params.dedupeKey, uid))
    );
    const existingSnaps = await params.db.getAll(...refs);
    const batch = params.db.batch();
    let batchWrites = 0;

    slice.forEach((uid, index) => {
      if (existingSnaps[index]?.exists) {
        return;
      }
      const ref = refs[index];
      batch.set(ref, {
        id: ref.id,
        userId: uid,
        title: params.title,
        body: params.body,
        category: params.category,
        eventType: params.eventType,
        ...(params.actionRoute ? { actionRoute: params.actionRoute } : {}),
        ...(params.classId ? { classId: params.classId } : {}),
        ...(params.announcementId ? { announcementId: params.announcementId } : {}),
        dedupeKey: params.dedupeKey,
        essential,
        read: false,
        createdAt: now,
      });
      batchWrites += 1;
      createdUids.push(uid);
    });

    if (batchWrites > 0) {
      await batch.commit();
    }
  }

  if (createdUids.length === 0) {
    return { notificationsCreated: 0, pushSent: 0 };
  }

  // Update unread counts in RTDB for affected recipients
  await Promise.all(
    createdUids.map((uid) => syncUserUnreadCountRtdb(params.db, params.rtdb, uid))
  );

  // Filter recipients eligible for Web Push
  const pushRecipientUids = createdUids.filter((uid) => {
    const prefs = prefsByUid.get(uid);
    return prefs?.pushEnabled !== false;
  });

  if (pushRecipientUids.length === 0) {
    return { notificationsCreated: createdUids.length, pushSent: 0 };
  }

  // Collect active FCM tokens for eligible recipients
  const tokenDocs: Array<{ refId: string; token: string }> = [];
  const seenTokens = new Set<string>();

  for (let i = 0; i < pushRecipientUids.length; i += 30) {
    const slice = pushRecipientUids.slice(i, i + 30);
    try {
      const tokensSnap = await params.db
        .collection('fcmTokens')
        .where('userId', 'in', slice)
        .get();
      for (const docSnap of tokensSnap.docs) {
        const data = docSnap.data();
        if (
          data?.active !== false &&
          typeof data?.token === 'string' &&
          data.token.length >= 10 &&
          !seenTokens.has(data.token)
        ) {
          seenTokens.add(data.token);
          tokenDocs.push({ refId: docSnap.id, token: data.token });
        }
      }
    } catch {
      // Ignore query failures in environments without composite indexes
    }
  }

  if (tokenDocs.length === 0) {
    return { notificationsCreated: createdUids.length, pushSent: 0 };
  }

  let pushSent = 0;
  const obsoleteDocIds: string[] = [];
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
            renotify: Boolean(isUrgentPush),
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
            obsoleteDocIds.push(slice[idx].refId);
          }
        }
      });
    } catch {
      // Non-fatal push delivery error
    }
  }

  if (obsoleteDocIds.length > 0) {
    try {
      const cleanupBatch = params.db.batch();
      for (const id of obsoleteDocIds) {
        cleanupBatch.delete(params.db.collection('fcmTokens').doc(id));
      }
      await cleanupBatch.commit();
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
    const approvedSnap = await params.db
      .collection('studentProfiles')
      .where('accountStatus', '==', 'APPROVED')
      .get();

    if (approvedSnap.empty) {
      return { notificationsCreated: 0, pushSent: 0 };
    }

    let recipientDocs = approvedSnap.docs;
    if (params.trackIdFilter) {
      const filtered = recipientDocs.filter((docSnap) => {
        const data = docSnap.data();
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
      recipientUids: recipientDocs.map((docSnap) => docSnap.id),
    });
  } catch {
    return { notificationsCreated: 0, pushSent: 0 };
  }
}

export async function deliverNotificationsToActiveTeachers(
  params: Omit<NotificationDeliveryParams, 'recipientUids'>
): Promise<{ notificationsCreated: number; pushSent: number }> {
  try {
    const teachersSnap = await params.db
      .collection('teacherProfiles')
      .where('active', '==', true)
      .get();

    if (teachersSnap.empty) {
      return { notificationsCreated: 0, pushSent: 0 };
    }

    return deliverNotificationsToUsers({
      ...params,
      recipientUids: teachersSnap.docs.map((docSnap) => docSnap.id),
    });
  } catch {
    return { notificationsCreated: 0, pushSent: 0 };
  }
}
