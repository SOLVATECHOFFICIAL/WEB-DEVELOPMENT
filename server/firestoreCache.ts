import type { Database } from 'firebase-admin/database';
import type { Firestore } from 'firebase-admin/firestore';

export interface CachedDoc<T = Record<string, unknown>> {
  id: string;
  data: T;
}

export interface StoredNotificationPrefs {
  announcements?: boolean;
  classes?: boolean;
  attendance?: boolean;
  pushEnabled?: boolean;
}

export interface CachedFcmTokenDoc {
  refId: string;
  userId: string;
  token: string;
}

const CLASSES_TTL_MS = 2 * 60_000;
const ANNOUNCEMENTS_TTL_MS = 2 * 60_000;
const AUDIT_LOGS_TTL_MS = 60_000;
const USER_NOTIFICATIONS_TTL_MS = 2 * 60_000;
const FCM_TOKENS_TTL_MS = 5 * 60_000;
const STUDENTS_TTL_MS = 3 * 60_000;
const TEACHERS_TTL_MS = 10 * 60_000;
const SETTINGS_TTL_MS = 60_000;
const PREFS_TTL_MS = 5 * 60_000;
const RTDB_MIRROR_MAX_AGE_MS = 15 * 60_000;

let classesCache: { items: Array<CachedDoc>; fetchedAt: number } | null = null;
let announcementsCache: { items: Array<CachedDoc>; fetchedAt: number } | null =
  null;
let auditLogsCache: { items: Array<CachedDoc>; fetchedAt: number } | null =
  null;
let approvedStudentsCache: { items: Array<CachedDoc>; fetchedAt: number } | null =
  null;
let activeTeachersCache: { items: Array<CachedDoc>; fetchedAt: number } | null =
  null;
let programmeSettingsCache: {
  exists: boolean;
  data: Record<string, unknown> | undefined;
  fetchedAt: number;
} | null = null;

const userPrefsCache = new Map<
  string,
  { prefs: StoredNotificationPrefs | null; fetchedAt: number }
>();

const userNotificationsCache = new Map<
  string,
  { items: Array<CachedDoc>; fetchedAt: number }
>();

const userFcmTokensCache = new Map<
  string,
  { tokens: CachedFcmTokenDoc[]; fetchedAt: number }
>();

const sentReminderKeys = new Set<string>();
const MAX_SENT_KEYS = 2500;

export function invalidateClassesCache(): void {
  classesCache = null;
}

export function invalidateAnnouncementsCache(): void {
  announcementsCache = null;
}

export function invalidateAuditLogsCache(): void {
  auditLogsCache = null;
}

export function invalidateApprovedStudentsCache(): void {
  approvedStudentsCache = null;
}

export function invalidateActiveTeachersCache(): void {
  activeTeachersCache = null;
}

export function invalidateProgrammeSettingsCache(): void {
  programmeSettingsCache = null;
}

export function invalidateUserPrefsCache(uid?: string): void {
  if (uid) {
    userPrefsCache.delete(uid);
  } else {
    userPrefsCache.clear();
  }
}

export function invalidateUserNotificationsCache(uid?: string): void {
  if (uid) {
    userNotificationsCache.delete(uid);
  } else {
    userNotificationsCache.clear();
  }
}

export function invalidateFcmTokensCache(uid?: string): void {
  if (uid) {
    userFcmTokensCache.delete(uid);
  } else {
    userFcmTokensCache.clear();
  }
}

export function hasSentReminderKey(key: string): boolean {
  return sentReminderKeys.has(key);
}

export function markSentReminderKey(key: string): void {
  if (sentReminderKeys.size >= MAX_SENT_KEYS) {
    const first = sentReminderKeys.values().next().value;
    if (typeof first === 'string') {
      sentReminderKeys.delete(first);
    }
  }
  sentReminderKeys.add(key);
}

async function readGlobalRtdbMirror(
  supporterRtdb: Database | null | undefined,
  key: 'classes' | 'announcements'
): Promise<Array<CachedDoc> | null> {
  if (!supporterRtdb) return null;
  try {
    const snap = await Promise.race([
      supporterRtdb.ref(`globalMirror/${key}`).get(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('RTDB mirror timeout')), 2000)
      ),
    ]);
    if (!snap.exists()) return null;
    const raw = snap.val() as {
      updatedAt?: unknown;
      items?: unknown;
    } | null;
    if (
      !raw ||
      typeof raw.updatedAt !== 'number' ||
      Date.now() - raw.updatedAt > RTDB_MIRROR_MAX_AGE_MS ||
      !Array.isArray(raw.items)
    ) {
      return null;
    }
    return raw.items.filter(
      (entry): entry is CachedDoc =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        typeof (entry as CachedDoc).id === 'string' &&
        Boolean((entry as CachedDoc).data) &&
        typeof (entry as CachedDoc).data === 'object'
    );
  } catch {
    return null;
  }
}

export function writeGlobalRtdbMirror(
  supporterRtdb: Database | null | undefined,
  key: 'classes' | 'announcements',
  items: Array<CachedDoc>
): void {
  if (!supporterRtdb) return;
  void supporterRtdb
    .ref(`globalMirror/${key}`)
    .set({
      updatedAt: Date.now(),
      items,
    })
    .catch(() => undefined);
}

export function clearGlobalRtdbMirror(
  supporterRtdb: Database | null | undefined,
  key: 'classes' | 'announcements'
): void {
  if (!supporterRtdb) return;
  void supporterRtdb
    .ref(`globalMirror/${key}`)
    .remove()
    .catch(() => undefined);
}

export async function getCachedClasses(
  db: Firestore,
  forceRefresh = false,
  supporterRtdb: Database | null = null
): Promise<Array<CachedDoc>> {
  const now = Date.now();
  if (
    !forceRefresh &&
    classesCache &&
    now - classesCache.fetchedAt < CLASSES_TTL_MS
  ) {
    return classesCache.items;
  }

  if (!forceRefresh && supporterRtdb) {
    const mirrored = await readGlobalRtdbMirror(supporterRtdb, 'classes');
    if (mirrored) {
      classesCache = { items: mirrored, fetchedAt: now };
      return mirrored;
    }
  }

  const snap = await db.collection('classes').get();
  const items = snap.docs.map((docSnap) => ({
    id: docSnap.id,
    data: docSnap.data() as Record<string, unknown>,
  }));
  classesCache = { items, fetchedAt: now };
  writeGlobalRtdbMirror(supporterRtdb, 'classes', items);
  return items;
}

export async function getCachedAnnouncements(
  db: Firestore,
  forceRefresh = false,
  supporterRtdb: Database | null = null
): Promise<Array<CachedDoc>> {
  const now = Date.now();
  if (
    !forceRefresh &&
    announcementsCache &&
    now - announcementsCache.fetchedAt < ANNOUNCEMENTS_TTL_MS
  ) {
    return announcementsCache.items;
  }

  if (!forceRefresh && supporterRtdb) {
    const mirrored = await readGlobalRtdbMirror(
      supporterRtdb,
      'announcements'
    );
    if (mirrored) {
      announcementsCache = { items: mirrored, fetchedAt: now };
      return mirrored;
    }
  }

  const snap = await db.collection('announcements').get();
  const items = snap.docs.map((docSnap) => ({
    id: docSnap.id,
    data: docSnap.data() as Record<string, unknown>,
  }));
  items.sort((a, b) => {
    const aData = a.data;
    const bData = b.data;
    const keyA =
      (typeof aData.publishedAt === 'string' && aData.publishedAt) ||
      (typeof aData.updatedAt === 'string' && aData.updatedAt) ||
      (typeof aData.createdAt === 'string' && aData.createdAt) ||
      '';
    const keyB =
      (typeof bData.publishedAt === 'string' && bData.publishedAt) ||
      (typeof bData.updatedAt === 'string' && bData.updatedAt) ||
      (typeof bData.createdAt === 'string' && bData.createdAt) ||
      '';
    const tsA = Date.parse(keyA) || 0;
    const tsB = Date.parse(keyB) || 0;
    if (tsB !== tsA) return tsB - tsA;
    return keyB.localeCompare(keyA);
  });

  announcementsCache = { items, fetchedAt: now };
  writeGlobalRtdbMirror(supporterRtdb, 'announcements', items);
  return items;
}

export async function getCachedAuditLogs(
  db: Firestore,
  forceRefresh = false,
  maxItems = 60
): Promise<Array<CachedDoc>> {
  const now = Date.now();
  if (
    !forceRefresh &&
    auditLogsCache &&
    now - auditLogsCache.fetchedAt < AUDIT_LOGS_TTL_MS
  ) {
    return auditLogsCache.items.slice(0, maxItems);
  }

  const snap = await db
    .collection('auditLogs')
    .orderBy('timestamp', 'desc')
    .limit(maxItems)
    .get();
  const items = snap.docs.map((docSnap) => ({
    id: docSnap.id,
    data: docSnap.data() as Record<string, unknown>,
  }));
  auditLogsCache = { items, fetchedAt: now };
  return items;
}

export async function getCachedUserNotifications(
  db: Firestore,
  uid: string,
  forceRefresh = false,
  maxItems = 80
): Promise<Array<CachedDoc>> {
  const now = Date.now();
  const existing = userNotificationsCache.get(uid);
  if (
    !forceRefresh &&
    existing &&
    now - existing.fetchedAt < USER_NOTIFICATIONS_TTL_MS
  ) {
    return existing.items.slice(0, maxItems);
  }

  const snap = await db
    .collection('notifications')
    .where('userId', '==', uid)
    .limit(120)
    .get();

  const items = snap.docs.map((docSnap) => ({
    id: docSnap.id,
    data: docSnap.data() as Record<string, unknown>,
  }));

  items.sort((a, b) => {
    const ca = typeof a.data.createdAt === 'string' ? a.data.createdAt : '';
    const cb = typeof b.data.createdAt === 'string' ? b.data.createdAt : '';
    const tsA = Date.parse(ca) || 0;
    const tsB = Date.parse(cb) || 0;
    if (tsB !== tsA) return tsB - tsA;
    return cb.localeCompare(ca);
  });

  const sliced = items.slice(0, maxItems);
  userNotificationsCache.set(uid, { items: sliced, fetchedAt: now });
  return sliced;
}

export async function getCachedFcmTokensForUsers(
  db: Firestore,
  uids: string[]
): Promise<CachedFcmTokenDoc[]> {
  const now = Date.now();
  const tokenDocs: CachedFcmTokenDoc[] = [];
  const seenTokens = new Set<string>();
  const missingUids: string[] = [];

  for (const uid of uids) {
    const entry = userFcmTokensCache.get(uid);
    if (entry && now - entry.fetchedAt < FCM_TOKENS_TTL_MS) {
      for (const item of entry.tokens) {
        if (!seenTokens.has(item.token)) {
          seenTokens.add(item.token);
          tokenDocs.push(item);
        }
      }
    } else {
      missingUids.push(uid);
    }
  }

  for (let i = 0; i < missingUids.length; i += 30) {
    const slice = missingUids.slice(i, i + 30);
    const perUidMap = new Map<string, CachedFcmTokenDoc[]>();
    for (const uid of slice) {
      perUidMap.set(uid, []);
    }

    try {
      const tokensSnap = await db
        .collection('fcmTokens')
        .where('userId', 'in', slice)
        .get();

      for (const docSnap of tokensSnap.docs) {
        const data = docSnap.data();
        const ownerUid = typeof data?.userId === 'string' ? data.userId : '';
        if (
          ownerUid &&
          data?.active !== false &&
          typeof data?.token === 'string' &&
          data.token.length >= 10
        ) {
          const item: CachedFcmTokenDoc = {
            refId: docSnap.id,
            userId: ownerUid,
            token: data.token,
          };
          const bucket = perUidMap.get(ownerUid) ?? [];
          bucket.push(item);
          perUidMap.set(ownerUid, bucket);

          if (!seenTokens.has(item.token)) {
            seenTokens.add(item.token);
            tokenDocs.push(item);
          }
        }
      }

      for (const uid of slice) {
        userFcmTokensCache.set(uid, {
          tokens: perUidMap.get(uid) ?? [],
          fetchedAt: now,
        });
      }
    } catch {
      // Ignore query failures cleanly
    }
  }

  return tokenDocs;
}

export async function getCachedApprovedStudents(
  db: Firestore,
  forceRefresh = false
): Promise<Array<CachedDoc>> {
  const now = Date.now();
  if (
    !forceRefresh &&
    approvedStudentsCache &&
    now - approvedStudentsCache.fetchedAt < STUDENTS_TTL_MS
  ) {
    return approvedStudentsCache.items;
  }

  const snap = await db
    .collection('studentProfiles')
    .where('accountStatus', '==', 'APPROVED')
    .get();
  const items = snap.docs.map((docSnap) => ({
    id: docSnap.id,
    data: docSnap.data() as Record<string, unknown>,
  }));
  approvedStudentsCache = { items, fetchedAt: now };
  return items;
}

export async function getCachedActiveTeachers(
  db: Firestore,
  forceRefresh = false
): Promise<Array<CachedDoc>> {
  const now = Date.now();
  if (
    !forceRefresh &&
    activeTeachersCache &&
    now - activeTeachersCache.fetchedAt < TEACHERS_TTL_MS
  ) {
    return activeTeachersCache.items;
  }

  const snap = await db
    .collection('teacherProfiles')
    .where('active', '==', true)
    .get();
  const items = snap.docs.map((docSnap) => ({
    id: docSnap.id,
    data: docSnap.data() as Record<string, unknown>,
  }));
  activeTeachersCache = { items, fetchedAt: now };
  return items;
}

export async function getCachedProgrammeSettings(
  db: Firestore,
  forceRefresh = false
): Promise<{ exists: boolean; data: Record<string, unknown> | undefined }> {
  const now = Date.now();
  if (
    !forceRefresh &&
    programmeSettingsCache &&
    now - programmeSettingsCache.fetchedAt < SETTINGS_TTL_MS
  ) {
    return {
      exists: programmeSettingsCache.exists,
      data: programmeSettingsCache.data,
    };
  }

  const snap = await db.collection('applicationSettings').doc('programme').get();
  programmeSettingsCache = {
    exists: snap.exists,
    data: snap.exists ? (snap.data() as Record<string, unknown>) : undefined,
    fetchedAt: now,
  };
  return {
    exists: programmeSettingsCache.exists,
    data: programmeSettingsCache.data,
  };
}

export async function getCachedNotificationPrefsMap(
  db: Firestore,
  uids: string[]
): Promise<Map<string, StoredNotificationPrefs>> {
  const now = Date.now();
  const result = new Map<string, StoredNotificationPrefs>();
  const missingUids: string[] = [];

  for (const uid of uids) {
    const entry = userPrefsCache.get(uid);
    if (entry && now - entry.fetchedAt < PREFS_TTL_MS) {
      if (entry.prefs) {
        result.set(uid, entry.prefs);
      }
    } else {
      missingUids.push(uid);
    }
  }

  for (let i = 0; i < missingUids.length; i += 100) {
    const slice = missingUids.slice(i, i + 100);
    const refs = slice.map((uid) =>
      db.collection('notificationPreferences').doc(uid)
    );
    const snaps = await db.getAll(...refs);
    snaps.forEach((snap, idx) => {
      const uid = slice[idx];
      const prefs = snap.exists
        ? (snap.data() as StoredNotificationPrefs)
        : null;
      userPrefsCache.set(uid, { prefs, fetchedAt: now });
      if (prefs) {
        result.set(uid, prefs);
      }
    });
  }

  return result;
}
