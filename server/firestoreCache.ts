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

const CLASSES_TTL_MS = 30_000;
const ANNOUNCEMENTS_TTL_MS = 30_000;
const AUDIT_LOGS_TTL_MS = 20_000;
const USER_NOTIFICATIONS_TTL_MS = 15_000;
const FCM_TOKENS_TTL_MS = 5 * 60_000;
const STUDENTS_TTL_MS = 10 * 60_000;
const STUDENT_UID_TTL_MS = 3 * 60_000;
const TEACHERS_TTL_MS = 10 * 60_000;
const AUTHORIZED_TEACHERS_TTL_MS = 10 * 60_000;
const SETTINGS_TTL_MS = 5 * 60_000;
const ATTENDANCE_TTL_MS = 10 * 60_000;
const STUDENT_ATTENDANCE_TTL_MS = 5 * 60_000;
const ATTENDANCE_CODES_TTL_MS = 5 * 60_000;
const PREFS_TTL_MS = 3 * 60_000;
const RTDB_MIRROR_MAX_AGE_MS = 60_000;
const FORCE_REFRESH_MIN_AGE_MS = 0;

let classesCache: { items: Array<CachedDoc>; fetchedAt: number } | null = null;
let classesInFlight: Promise<Array<CachedDoc>> | null = null;

let announcementsCache: { items: Array<CachedDoc>; fetchedAt: number } | null =
  null;
let announcementsInFlight: Promise<Array<CachedDoc>> | null = null;

let auditLogsCache: { items: Array<CachedDoc>; fetchedAt: number } | null =
  null;
let auditLogsInFlight: Promise<Array<CachedDoc>> | null = null;

let allStudentsCache: { items: Array<CachedDoc>; fetchedAt: number } | null =
  null;
let allStudentsInFlight: Promise<Array<CachedDoc>> | null = null;

const studentProfileByUidCache = new Map<
  string,
  { exists: boolean; data: Record<string, unknown> | undefined; fetchedAt: number }
>();
const studentProfileByUidInFlight = new Map<
  string,
  Promise<{ exists: boolean; data: Record<string, unknown> | undefined }>
>();

let allTeachersCache: { items: Array<CachedDoc>; fetchedAt: number } | null =
  null;
let allTeachersInFlight: Promise<Array<CachedDoc>> | null = null;

let authorizedTeachersCache: {
  items: Array<CachedDoc>;
  fetchedAt: number;
} | null = null;
let authorizedTeachersInFlight: Promise<Array<CachedDoc>> | null = null;

let programmeSettingsCache: {
  exists: boolean;
  data: Record<string, unknown> | undefined;
  fetchedAt: number;
} | null = null;
let programmeSettingsInFlight: Promise<{
  exists: boolean;
  data: Record<string, unknown> | undefined;
}> | null = null;

let allAttendanceCache: { items: Array<CachedDoc>; fetchedAt: number } | null =
  null;
let allAttendanceInFlight: Promise<Array<CachedDoc>> | null = null;

const studentAttendanceCache = new Map<
  string,
  { items: Array<CachedDoc>; fetchedAt: number }
>();
const studentAttendanceInFlight = new Map<string, Promise<Array<CachedDoc>>>();

let attendanceCodesCache: {
  items: Array<CachedDoc>;
  fetchedAt: number;
} | null = null;
let attendanceCodesInFlight: Promise<Array<CachedDoc>> | null = null;

const userPrefsCache = new Map<
  string,
  { prefs: StoredNotificationPrefs | null; fetchedAt: number }
>();

const userNotificationsCache = new Map<
  string,
  { items: Array<CachedDoc>; fetchedAt: number }
>();
const userNotificationsInFlight = new Map<string, Promise<Array<CachedDoc>>>();

const userFcmTokensCache = new Map<
  string,
  { tokens: CachedFcmTokenDoc[]; fetchedAt: number }
>();

const sentReminderKeys = new Set<string>();
const MAX_SENT_KEYS = 2500;

const reportCacheInvalidators = new Set<() => void>();

export function registerReportCacheInvalidator(fn: () => void): void {
  reportCacheInvalidators.add(fn);
}

export function invalidateServerReportCache(): void {
  for (const fn of reportCacheInvalidators) {
    try {
      fn();
    } catch {
      // Ignore invalidation callback errors
    }
  }
}

export function signalLiveDashboardField(
  rtdb: Database | null | undefined,
  fields: Record<string, unknown>
): void {
  if (!rtdb) return;
  void rtdb
    .ref('liveDashboard')
    .update(fields)
    .catch(() => undefined);
}

const FIRESTORE_READ_TIMEOUT_MS = 9_000;

async function withFirestoreTimeout<T>(
  promise: Promise<T>,
  timeoutMs = FIRESTORE_READ_TIMEOUT_MS,
  label = 'firestore-read'
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Firestore ${label} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

function isCacheValid(
  fetchedAt: number,
  ttlMs: number,
  forceRefresh: boolean,
  now = Date.now()
): boolean {
  const age = now - fetchedAt;
  if (forceRefresh) {
    return age < FORCE_REFRESH_MIN_AGE_MS;
  }
  return age < ttlMs;
}

export function getStaleStudentProfileByUid(
  uid: string
): { exists: boolean; data: Record<string, unknown> | undefined } | null {
  const perUid = studentProfileByUidCache.get(uid);
  if (perUid) {
    return { exists: perUid.exists, data: perUid.data };
  }
  if (allStudentsCache) {
    const matched = allStudentsCache.items.find((item) => item.id === uid);
    if (matched) {
      return { exists: true, data: matched.data };
    }
  }
  return null;
}

export function getStaleTeacherProfileByUid(
  uid: string
): CachedDoc | null {
  if (!allTeachersCache) return null;
  return allTeachersCache.items.find((item) => item.id === uid) ?? null;
}

export function getStudentProfileCacheAgeMs(uid: string): number {
  const now = Date.now();
  const perUid = studentProfileByUidCache.get(uid);
  if (perUid) {
    return Math.max(0, now - perUid.fetchedAt);
  }
  if (allStudentsCache) {
    const matched = allStudentsCache.items.find((item) => item.id === uid);
    if (matched) {
      return Math.max(0, now - allStudentsCache.fetchedAt);
    }
  }
  return Number.POSITIVE_INFINITY;
}

function sortStudentProfileDocs(items: Array<CachedDoc>): Array<CachedDoc> {
  return [...items].sort((a, b) => {
    const keyA =
      (typeof a.data.createdAt === 'string' && a.data.createdAt) ||
      (typeof a.data.updatedAt === 'string' && a.data.updatedAt) ||
      '';
    const keyB =
      (typeof b.data.createdAt === 'string' && b.data.createdAt) ||
      (typeof b.data.updatedAt === 'string' && b.data.updatedAt) ||
      '';
    return keyB.localeCompare(keyA);
  });
}

function sortAttendanceDocs(items: Array<CachedDoc>): Array<CachedDoc> {
  return [...items].sort((a, b) => {
    const keyA =
      (typeof a.data.correctedAt === 'string' && a.data.correctedAt) ||
      (typeof a.data.markedAt === 'string' && a.data.markedAt) ||
      (typeof a.data.createdAt === 'string' && a.data.createdAt) ||
      '';
    const keyB =
      (typeof b.data.correctedAt === 'string' && b.data.correctedAt) ||
      (typeof b.data.markedAt === 'string' && b.data.markedAt) ||
      (typeof b.data.createdAt === 'string' && b.data.createdAt) ||
      '';
    return keyB.localeCompare(keyA);
  });
}

export function invalidateClassesCache(
  supporterRtdb?: Database | null
): void {
  classesCache = null;
  if (supporterRtdb) {
    clearGlobalRtdbMirror(supporterRtdb, 'classes');
  }
  invalidateServerReportCache();
}

export function invalidateAnnouncementsCache(
  supporterRtdb?: Database | null
): void {
  announcementsCache = null;
  if (supporterRtdb) {
    clearGlobalRtdbMirror(supporterRtdb, 'announcements');
  }
}

export function invalidateAuditLogsCache(): void {
  auditLogsCache = null;
}

export function prependCachedAuditLog(
  id: string,
  data: Record<string, unknown>
): void {
  if (!auditLogsCache) return;
  const filtered = auditLogsCache.items.filter((item) => item.id !== id);
  const next = [{ id, data }, ...filtered].slice(0, 80);
  auditLogsCache = { items: next, fetchedAt: Date.now() };
}

export function invalidateStudentProfilesCache(uid?: string): void {
  allStudentsCache = null;
  if (uid) {
    studentProfileByUidCache.delete(uid);
  } else {
    studentProfileByUidCache.clear();
  }
  invalidateServerReportCache();
}

export function upsertCachedStudentProfile(
  uid: string,
  data: Record<string, unknown>,
  merge = true
): void {
  const now = Date.now();
  const prevPerUid = studentProfileByUidCache.get(uid)?.data;
  const prevInList = allStudentsCache?.items.find((item) => item.id === uid)?.data;
  const baseData = prevPerUid ?? prevInList;
  const nextData = merge && baseData ? { ...baseData, ...data } : { ...data };

  studentProfileByUidCache.set(uid, {
    exists: true,
    data: nextData,
    fetchedAt: now,
  });

  if (allStudentsCache) {
    const idx = allStudentsCache.items.findIndex((item) => item.id === uid);
    const nextItems = [...allStudentsCache.items];
    if (idx >= 0) {
      nextItems[idx] = { id: uid, data: nextData };
    } else {
      nextItems.unshift({ id: uid, data: nextData });
    }
    allStudentsCache = {
      items: sortStudentProfileDocs(nextItems),
      fetchedAt: now,
    };
  }

  invalidateServerReportCache();
}

export function removeCachedStudentProfile(uid: string): void {
  const now = Date.now();
  studentProfileByUidCache.set(uid, {
    exists: false,
    data: undefined,
    fetchedAt: now,
  });

  if (allStudentsCache) {
    allStudentsCache = {
      items: allStudentsCache.items.filter((item) => item.id !== uid),
      fetchedAt: now,
    };
  }

  invalidateServerReportCache();
}

export function invalidateApprovedStudentsCache(): void {
  invalidateStudentProfilesCache();
}

export function invalidateActiveTeachersCache(): void {
  allTeachersCache = null;
  invalidateServerReportCache();
}

export function invalidateAuthorizedTeachersCache(): void {
  authorizedTeachersCache = null;
}

export function invalidateProgrammeSettingsCache(): void {
  programmeSettingsCache = null;
}

export function upsertCachedProgrammeSettings(
  data: Record<string, unknown>,
  merge = true
): void {
  const baseData = programmeSettingsCache?.data;
  programmeSettingsCache = {
    exists: true,
    data: merge && baseData ? { ...baseData, ...data } : { ...data },
    fetchedAt: Date.now(),
  };
}

export function invalidateAttendanceCache(uid?: string): void {
  allAttendanceCache = null;
  if (uid) {
    studentAttendanceCache.delete(uid);
  } else {
    studentAttendanceCache.clear();
  }
  invalidateServerReportCache();
}

export function upsertCachedAttendanceRecord(
  recordId: string,
  data: Record<string, unknown>,
  merge = false
): void {
  const now = Date.now();
  const existingGlobal = allAttendanceCache?.items.find(
    (item) => item.id === recordId
  )?.data;
  const studentUid =
    typeof data.studentUid === 'string'
      ? data.studentUid
      : typeof existingGlobal?.studentUid === 'string'
        ? existingGlobal.studentUid
        : '';

  const existingPerStudent = studentUid
    ? studentAttendanceCache
        .get(studentUid)
        ?.items.find((item) => item.id === recordId)?.data
    : undefined;
  const baseData = existingGlobal ?? existingPerStudent;
  const nextData = merge && baseData ? { ...baseData, ...data } : { ...data };

  if (allAttendanceCache) {
    const idx = allAttendanceCache.items.findIndex(
      (item) => item.id === recordId
    );
    const nextItems = [...allAttendanceCache.items];
    if (idx >= 0) {
      nextItems[idx] = { id: recordId, data: nextData };
    } else {
      nextItems.unshift({ id: recordId, data: nextData });
    }
    allAttendanceCache = {
      items: sortAttendanceDocs(nextItems).slice(0, 1500),
      fetchedAt: now,
    };
  }

  if (studentUid && studentAttendanceCache.has(studentUid)) {
    const entry = studentAttendanceCache.get(studentUid)!;
    const idx = entry.items.findIndex((item) => item.id === recordId);
    const nextItems = [...entry.items];
    if (idx >= 0) {
      nextItems[idx] = { id: recordId, data: nextData };
    } else {
      nextItems.unshift({ id: recordId, data: nextData });
    }
    studentAttendanceCache.set(studentUid, {
      items: sortAttendanceDocs(nextItems).slice(0, 300),
      fetchedAt: now,
    });
  }

  invalidateServerReportCache();
}

export function upsertCachedAttendanceBatch(
  records: Array<{ id: string; data: Record<string, unknown> }>
): void {
  if (records.length === 0) return;
  const now = Date.now();

  if (allAttendanceCache) {
    const byId = new Map<string, CachedDoc>();
    for (const item of allAttendanceCache.items) {
      byId.set(item.id, item);
    }
    for (const rec of records) {
      byId.set(rec.id, { id: rec.id, data: rec.data });
    }
    allAttendanceCache = {
      items: sortAttendanceDocs(Array.from(byId.values())).slice(0, 1500),
      fetchedAt: now,
    };
  }

  for (const rec of records) {
    const studentUid =
      typeof rec.data.studentUid === 'string' ? rec.data.studentUid : '';
    if (!studentUid || !studentAttendanceCache.has(studentUid)) continue;
    const entry = studentAttendanceCache.get(studentUid)!;
    const nextItems = entry.items.filter((item) => item.id !== rec.id);
    nextItems.unshift({ id: rec.id, data: rec.data });
    studentAttendanceCache.set(studentUid, {
      items: sortAttendanceDocs(nextItems).slice(0, 300),
      fetchedAt: now,
    });
  }

  invalidateServerReportCache();
}

export function removeCachedAttendanceByClassId(classId: string): void {
  const now = Date.now();
  if (allAttendanceCache) {
    allAttendanceCache = {
      items: allAttendanceCache.items.filter(
        (item) => item.data?.classId !== classId
      ),
      fetchedAt: now,
    };
  }
  for (const [uid, entry] of studentAttendanceCache.entries()) {
    studentAttendanceCache.set(uid, {
      items: entry.items.filter((item) => item.data?.classId !== classId),
      fetchedAt: now,
    });
  }
  invalidateServerReportCache();
}

export function invalidateAttendanceCodesCache(): void {
  attendanceCodesCache = null;
}

export function upsertCachedAttendanceCode(
  codeId: string,
  data: Record<string, unknown>,
  merge = false
): void {
  if (!attendanceCodesCache) return;
  const now = Date.now();
  const idx = attendanceCodesCache.items.findIndex((item) => item.id === codeId);
  const nextItems = [...attendanceCodesCache.items];
  const existingData = idx >= 0 ? nextItems[idx].data : undefined;
  const nextData = merge && existingData ? { ...existingData, ...data } : { ...data };
  if (idx >= 0) {
    nextItems[idx] = { id: codeId, data: nextData };
  } else {
    nextItems.unshift({ id: codeId, data: nextData });
  }
  attendanceCodesCache = {
    items: nextItems.slice(0, 120),
    fetchedAt: now,
  };
}

export function markCachedAttendanceCodesRevokedByClassId(
  classId: string,
  patch: Record<string, unknown>
): void {
  if (!attendanceCodesCache) return;
  const now = Date.now();
  attendanceCodesCache = {
    items: attendanceCodesCache.items.map((item) =>
      item.data?.classId === classId
        ? { id: item.id, data: { ...item.data, ...patch } }
        : item
    ),
    fetchedAt: now,
  };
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

export function prependCachedUserNotification(
  uid: string,
  id: string,
  data: Record<string, unknown>
): void {
  const existing = userNotificationsCache.get(uid);
  if (!existing) return;
  const nextItems = [
    { id, data },
    ...existing.items.filter((item) => item.id !== id),
  ].slice(0, 120);
  userNotificationsCache.set(uid, {
    items: nextItems,
    fetchedAt: Date.now(),
  });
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
    classesCache &&
    isCacheValid(classesCache.fetchedAt, CLASSES_TTL_MS, forceRefresh, now)
  ) {
    return classesCache.items;
  }

  if (classesInFlight) {
    return classesInFlight;
  }

  classesInFlight = (async () => {
    if (!forceRefresh && supporterRtdb) {
      const mirrored = await readGlobalRtdbMirror(supporterRtdb, 'classes');
      if (mirrored) {
        classesCache = { items: mirrored, fetchedAt: Date.now() };
        return mirrored;
      }
    }

    try {
      const snap = await withFirestoreTimeout(
        db.collection('classes').get(),
        9_000,
        'classes'
      );
      const items = snap.docs.map((docSnap) => ({
        id: docSnap.id,
        data: docSnap.data() as Record<string, unknown>,
      }));
      classesCache = { items, fetchedAt: Date.now() };
      writeGlobalRtdbMirror(supporterRtdb, 'classes', items);
      return items;
    } catch (err) {
      if (classesCache) {
        return classesCache.items;
      }
      if (supporterRtdb) {
        const mirrored = await readGlobalRtdbMirror(supporterRtdb, 'classes');
        if (mirrored) {
          classesCache = { items: mirrored, fetchedAt: Date.now() };
          return mirrored;
        }
      }
      throw err;
    }
  })().finally(() => {
    classesInFlight = null;
  });

  return classesInFlight;
}

export async function getCachedAnnouncements(
  db: Firestore,
  forceRefresh = false,
  supporterRtdb: Database | null = null
): Promise<Array<CachedDoc>> {
  const now = Date.now();
  if (
    announcementsCache &&
    isCacheValid(
      announcementsCache.fetchedAt,
      ANNOUNCEMENTS_TTL_MS,
      forceRefresh,
      now
    )
  ) {
    return announcementsCache.items;
  }

  if (announcementsInFlight) {
    return announcementsInFlight;
  }

  announcementsInFlight = (async () => {
    if (!forceRefresh && supporterRtdb) {
      const mirrored = await readGlobalRtdbMirror(
        supporterRtdb,
        'announcements'
      );
      if (mirrored) {
        announcementsCache = { items: mirrored, fetchedAt: Date.now() };
        return mirrored;
      }
    }

    try {
      const snap = await withFirestoreTimeout(
        db.collection('announcements').get(),
        9_000,
        'announcements'
      );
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

      announcementsCache = { items, fetchedAt: Date.now() };
      writeGlobalRtdbMirror(supporterRtdb, 'announcements', items);
      return items;
    } catch (err) {
      if (announcementsCache) {
        return announcementsCache.items;
      }
      if (supporterRtdb) {
        const mirrored = await readGlobalRtdbMirror(
          supporterRtdb,
          'announcements'
        );
        if (mirrored) {
          announcementsCache = { items: mirrored, fetchedAt: Date.now() };
          return mirrored;
        }
      }
      throw err;
    }
  })().finally(() => {
    announcementsInFlight = null;
  });

  return announcementsInFlight;
}

export async function getCachedAuditLogs(
  db: Firestore,
  forceRefresh = false,
  maxItems = 60
): Promise<Array<CachedDoc>> {
  const now = Date.now();
  if (
    auditLogsCache &&
    isCacheValid(auditLogsCache.fetchedAt, AUDIT_LOGS_TTL_MS, forceRefresh, now) &&
    auditLogsCache.items.length >= 0
  ) {
    return auditLogsCache.items.slice(0, maxItems);
  }

  if (auditLogsInFlight) {
    const items = await auditLogsInFlight;
    return items.slice(0, maxItems);
  }

  auditLogsInFlight = (async () => {
    try {
      const snap = await withFirestoreTimeout(
        db
          .collection('auditLogs')
          .orderBy('timestamp', 'desc')
          .limit(Math.max(maxItems, 60))
          .get(),
        9_000,
        'auditLogs'
      );
      const items = snap.docs.map((docSnap) => ({
        id: docSnap.id,
        data: docSnap.data() as Record<string, unknown>,
      }));
      auditLogsCache = { items, fetchedAt: Date.now() };
      return items;
    } catch (err) {
      if (auditLogsCache) {
        return auditLogsCache.items;
      }
      throw err;
    }
  })().finally(() => {
    auditLogsInFlight = null;
  });

  const items = await auditLogsInFlight;
  return items.slice(0, maxItems);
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
    existing &&
    isCacheValid(
      existing.fetchedAt,
      USER_NOTIFICATIONS_TTL_MS,
      forceRefresh,
      now
    )
  ) {
    return existing.items.slice(0, maxItems);
  }

  const existingInFlight = userNotificationsInFlight.get(uid);
  if (existingInFlight) {
    const items = await existingInFlight;
    return items.slice(0, maxItems);
  }

  const fetchPromise = (async () => {
    try {
      const snap = await withFirestoreTimeout(
        db
          .collection('notifications')
          .where('userId', '==', uid)
          .limit(120)
          .get(),
        8_000,
        'notifications'
      );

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

      const sliced = items.slice(0, Math.max(maxItems, 120));
      userNotificationsCache.set(uid, { items: sliced, fetchedAt: Date.now() });
      return sliced;
    } catch (err) {
      if (existing) {
        return existing.items;
      }
      throw err;
    }
  })().finally(() => {
    userNotificationsInFlight.delete(uid);
  });

  userNotificationsInFlight.set(uid, fetchPromise);
  const items = await fetchPromise;
  return items.slice(0, maxItems);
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
      const tokensSnap = await withFirestoreTimeout(
        db.collection('fcmTokens').where('userId', 'in', slice).get(),
        7_000,
        'fcmTokens'
      );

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

export async function getCachedAllStudentProfiles(
  db: Firestore,
  forceRefresh = false
): Promise<Array<CachedDoc>> {
  const now = Date.now();
  if (
    allStudentsCache &&
    isCacheValid(allStudentsCache.fetchedAt, STUDENTS_TTL_MS, forceRefresh, now)
  ) {
    return allStudentsCache.items;
  }

  if (allStudentsInFlight) {
    return allStudentsInFlight;
  }

  allStudentsInFlight = (async () => {
    try {
      const snap = await withFirestoreTimeout(
        db.collection('studentProfiles').limit(500).get(),
        10_000,
        'studentProfiles'
      );
      const items = snap.docs.map((docSnap) => ({
        id: docSnap.id,
        data: docSnap.data() as Record<string, unknown>,
      }));

      items.sort((a, b) => {
        const keyA =
          (typeof a.data.createdAt === 'string' && a.data.createdAt) ||
          (typeof a.data.updatedAt === 'string' && a.data.updatedAt) ||
          '';
        const keyB =
          (typeof b.data.createdAt === 'string' && b.data.createdAt) ||
          (typeof b.data.updatedAt === 'string' && b.data.updatedAt) ||
          '';
        return keyB.localeCompare(keyA);
      });

      const fetchedAt = Date.now();
      allStudentsCache = { items, fetchedAt };
      for (const item of items) {
        studentProfileByUidCache.set(item.id, {
          exists: true,
          data: item.data,
          fetchedAt,
        });
      }
      return items;
    } catch (err) {
      if (allStudentsCache) {
        return allStudentsCache.items;
      }
      throw err;
    }
  })().finally(() => {
    allStudentsInFlight = null;
  });

  return allStudentsInFlight;
}

export async function getCachedApprovedStudents(
  db: Firestore,
  forceRefresh = false
): Promise<Array<CachedDoc>> {
  const all = await getCachedAllStudentProfiles(db, forceRefresh);
  return all.filter((item) => item.data?.accountStatus === 'APPROVED');
}

export async function getCachedStudentProfileByUid(
  db: Firestore,
  uid: string,
  forceRefresh = false
): Promise<{ exists: boolean; data: Record<string, unknown> | undefined }> {
  const now = Date.now();

  if (
    allStudentsCache &&
    isCacheValid(allStudentsCache.fetchedAt, STUDENTS_TTL_MS, forceRefresh, now)
  ) {
    const matched = allStudentsCache.items.find((item) => item.id === uid);
    if (matched) {
      return { exists: true, data: matched.data };
    }
  }

  const perUid = studentProfileByUidCache.get(uid);
  if (
    perUid &&
    isCacheValid(perUid.fetchedAt, STUDENT_UID_TTL_MS, forceRefresh, now)
  ) {
    return { exists: perUid.exists, data: perUid.data };
  }

  const existingInFlight = studentProfileByUidInFlight.get(uid);
  if (existingInFlight) {
    return existingInFlight;
  }

  const fetchPromise = (async () => {
    try {
      const snap = await withFirestoreTimeout(
        db.collection('studentProfiles').doc(uid).get(),
        7_000,
        'studentProfileByUid'
      );
      const result = {
        exists: snap.exists,
        data: snap.exists ? (snap.data() as Record<string, unknown>) : undefined,
        fetchedAt: Date.now(),
      };
      studentProfileByUidCache.set(uid, result);
      return { exists: result.exists, data: result.data };
    } catch (err) {
      const stale = getStaleStudentProfileByUid(uid);
      if (stale) {
        return stale;
      }
      throw err;
    }
  })().finally(() => {
    studentProfileByUidInFlight.delete(uid);
  });

  studentProfileByUidInFlight.set(uid, fetchPromise);
  return fetchPromise;
}

export async function getCachedAllTeacherProfiles(
  db: Firestore,
  forceRefresh = false
): Promise<Array<CachedDoc>> {
  const now = Date.now();
  if (
    allTeachersCache &&
    isCacheValid(allTeachersCache.fetchedAt, TEACHERS_TTL_MS, forceRefresh, now)
  ) {
    return allTeachersCache.items;
  }

  if (allTeachersInFlight) {
    return allTeachersInFlight;
  }

  allTeachersInFlight = (async () => {
    try {
      const snap = await withFirestoreTimeout(
        db.collection('teacherProfiles').limit(25).get(),
        7_000,
        'teacherProfiles'
      );
      const items = snap.docs.map((docSnap) => ({
        id: docSnap.id,
        data: docSnap.data() as Record<string, unknown>,
      }));
      allTeachersCache = { items, fetchedAt: Date.now() };
      return items;
    } catch (err) {
      if (allTeachersCache) {
        return allTeachersCache.items;
      }
      throw err;
    }
  })().finally(() => {
    allTeachersInFlight = null;
  });

  return allTeachersInFlight;
}

export async function getCachedActiveTeachers(
  db: Firestore,
  forceRefresh = false
): Promise<Array<CachedDoc>> {
  const all = await getCachedAllTeacherProfiles(db, forceRefresh);
  return all.filter((item) => item.data?.active === true);
}

export async function getCachedAuthorizedTeachers(
  db: Firestore,
  forceRefresh = false
): Promise<Array<CachedDoc>> {
  const now = Date.now();
  if (
    authorizedTeachersCache &&
    isCacheValid(
      authorizedTeachersCache.fetchedAt,
      AUTHORIZED_TEACHERS_TTL_MS,
      forceRefresh,
      now
    )
  ) {
    return authorizedTeachersCache.items;
  }

  if (authorizedTeachersInFlight) {
    return authorizedTeachersInFlight;
  }

  authorizedTeachersInFlight = (async () => {
    try {
      const snap = await withFirestoreTimeout(
        db.collection('authorizedTeachers').limit(25).get(),
        7_000,
        'authorizedTeachers'
      );
      const items = snap.docs.map((docSnap) => ({
        id: docSnap.id,
        data: docSnap.data() as Record<string, unknown>,
      }));
      authorizedTeachersCache = { items, fetchedAt: Date.now() };
      return items;
    } catch (err) {
      if (authorizedTeachersCache) {
        return authorizedTeachersCache.items;
      }
      throw err;
    }
  })().finally(() => {
    authorizedTeachersInFlight = null;
  });

  return authorizedTeachersInFlight;
}

export async function isAuthorizedTeacherEmailCached(
  db: Firestore,
  normalizedEmail: string,
  forceRefresh = false
): Promise<boolean> {
  const items = await getCachedAuthorizedTeachers(db, forceRefresh);
  const match = items.find((item) => item.id.toLowerCase() === normalizedEmail);
  return Boolean(match && match.data?.active === true);
}

export async function getCachedProgrammeSettings(
  db: Firestore,
  forceRefresh = false
): Promise<{ exists: boolean; data: Record<string, unknown> | undefined }> {
  const now = Date.now();
  if (
    programmeSettingsCache &&
    isCacheValid(
      programmeSettingsCache.fetchedAt,
      SETTINGS_TTL_MS,
      forceRefresh,
      now
    )
  ) {
    return {
      exists: programmeSettingsCache.exists,
      data: programmeSettingsCache.data,
    };
  }

  if (programmeSettingsInFlight) {
    return programmeSettingsInFlight;
  }

  programmeSettingsInFlight = (async () => {
    try {
      const snap = await withFirestoreTimeout(
        db.collection('applicationSettings').doc('programme').get(),
        7_000,
        'programmeSettings'
      );
      programmeSettingsCache = {
        exists: snap.exists,
        data: snap.exists ? (snap.data() as Record<string, unknown>) : undefined,
        fetchedAt: Date.now(),
      };
      return {
        exists: programmeSettingsCache.exists,
        data: programmeSettingsCache.data,
      };
    } catch (err) {
      if (programmeSettingsCache) {
        return {
          exists: programmeSettingsCache.exists,
          data: programmeSettingsCache.data,
        };
      }
      throw err;
    }
  })().finally(() => {
    programmeSettingsInFlight = null;
  });

  return programmeSettingsInFlight;
}

export async function getCachedAllAttendance(
  db: Firestore,
  forceRefresh = false
): Promise<Array<CachedDoc>> {
  const now = Date.now();
  if (
    allAttendanceCache &&
    isCacheValid(
      allAttendanceCache.fetchedAt,
      ATTENDANCE_TTL_MS,
      forceRefresh,
      now
    )
  ) {
    return allAttendanceCache.items;
  }

  if (allAttendanceInFlight) {
    return allAttendanceInFlight;
  }

  allAttendanceInFlight = (async () => {
    try {
      let snap;
      try {
        snap = await withFirestoreTimeout(
          db
            .collection('attendance')
            .orderBy('markedAt', 'desc')
            .limit(1500)
            .get(),
          10_000,
          'allAttendance'
        );
      } catch {
        snap = await withFirestoreTimeout(
          db.collection('attendance').limit(1500).get(),
          10_000,
          'allAttendanceFallback'
        );
      }
      const items = snap.docs.map((docSnap) => ({
        id: docSnap.id,
        data: docSnap.data() as Record<string, unknown>,
      }));
      items.sort((a, b) => {
        const keyA =
          (typeof a.data.markedAt === 'string' && a.data.markedAt) ||
          (typeof a.data.createdAt === 'string' && a.data.createdAt) ||
          '';
        const keyB =
          (typeof b.data.markedAt === 'string' && b.data.markedAt) ||
          (typeof b.data.createdAt === 'string' && b.data.createdAt) ||
          '';
        return keyB.localeCompare(keyA);
      });
      allAttendanceCache = { items, fetchedAt: Date.now() };
      return items;
    } catch (err) {
      if (allAttendanceCache) {
        return allAttendanceCache.items;
      }
      throw err;
    }
  })().finally(() => {
    allAttendanceInFlight = null;
  });

  return allAttendanceInFlight;
}

export async function getCachedStudentAttendance(
  db: Firestore,
  uid: string,
  forceRefresh = false,
  maxItems = 300
): Promise<Array<CachedDoc>> {
  const now = Date.now();

  if (
    allAttendanceCache &&
    isCacheValid(
      allAttendanceCache.fetchedAt,
      ATTENDANCE_TTL_MS,
      forceRefresh,
      now
    )
  ) {
    return allAttendanceCache.items
      .filter((item) => item.data?.studentUid === uid)
      .slice(0, maxItems);
  }

  const existing = studentAttendanceCache.get(uid);
  if (
    existing &&
    isCacheValid(
      existing.fetchedAt,
      STUDENT_ATTENDANCE_TTL_MS,
      forceRefresh,
      now
    )
  ) {
    return existing.items.slice(0, maxItems);
  }

  const existingInFlight = studentAttendanceInFlight.get(uid);
  if (existingInFlight) {
    const items = await existingInFlight;
    return items.slice(0, maxItems);
  }

  const fetchPromise = (async () => {
    try {
      const snap = await withFirestoreTimeout(
        db
          .collection('attendance')
          .where('studentUid', '==', uid)
          .limit(Math.max(maxItems, 300))
          .get(),
        9_000,
        'studentAttendance'
      );

      const items = snap.docs.map((docSnap) => ({
        id: docSnap.id,
        data: docSnap.data() as Record<string, unknown>,
      }));
      items.sort((a, b) => {
        const keyA =
          (typeof a.data.markedAt === 'string' && a.data.markedAt) ||
          (typeof a.data.createdAt === 'string' && a.data.createdAt) ||
          '';
        const keyB =
          (typeof b.data.markedAt === 'string' && b.data.markedAt) ||
          (typeof b.data.createdAt === 'string' && b.data.createdAt) ||
          '';
        return keyB.localeCompare(keyA);
      });

      studentAttendanceCache.set(uid, { items, fetchedAt: Date.now() });
      return items;
    } catch (err) {
      if (existing) {
        return existing.items;
      }
      throw err;
    }
  })().finally(() => {
    studentAttendanceInFlight.delete(uid);
  });

  studentAttendanceInFlight.set(uid, fetchPromise);
  const items = await fetchPromise;
  return items.slice(0, maxItems);
}

export async function getRecordedStudentUidsForClass(
  db: Firestore,
  classId: string
): Promise<Set<string>> {
  const now = Date.now();
  if (
    allAttendanceCache &&
    isCacheValid(allAttendanceCache.fetchedAt, ATTENDANCE_TTL_MS, false, now)
  ) {
    const recorded = new Set<string>();
    for (const item of allAttendanceCache.items) {
      if (item.data?.classId === classId) {
        const uidVal = item.data?.studentUid;
        if (typeof uidVal === 'string' && uidVal) {
          recorded.add(uidVal);
        }
      }
    }
    return recorded;
  }

  const snap = await withFirestoreTimeout(
    db
      .collection('attendance')
      .where('classId', '==', classId)
      .select('studentUid')
      .get(),
    8_000,
    'recordedStudentUids'
  );
  const recorded = new Set<string>();
  for (const attDoc of snap.docs) {
    const uidVal = attDoc.data()?.studentUid;
    if (typeof uidVal === 'string' && uidVal) {
      recorded.add(uidVal);
    }
  }
  return recorded;
}

export async function getCachedAttendanceCodes(
  db: Firestore,
  forceRefresh = false,
  maxItems = 120
): Promise<Array<CachedDoc>> {
  const now = Date.now();
  if (
    attendanceCodesCache &&
    isCacheValid(
      attendanceCodesCache.fetchedAt,
      ATTENDANCE_CODES_TTL_MS,
      forceRefresh,
      now
    )
  ) {
    return attendanceCodesCache.items.slice(0, maxItems);
  }

  if (attendanceCodesInFlight) {
    const items = await attendanceCodesInFlight;
    return items.slice(0, maxItems);
  }

  attendanceCodesInFlight = (async () => {
    try {
      const snap = await withFirestoreTimeout(
        db
          .collection('attendanceCodes')
          .orderBy('createdAt', 'desc')
          .limit(Math.max(maxItems, 120))
          .get(),
        8_000,
        'attendanceCodes'
      );
      const items = snap.docs.map((docSnap) => ({
        id: docSnap.id,
        data: docSnap.data() as Record<string, unknown>,
      }));
      attendanceCodesCache = { items, fetchedAt: Date.now() };
      return items;
    } catch (err) {
      if (attendanceCodesCache) {
        return attendanceCodesCache.items;
      }
      throw err;
    }
  })().finally(() => {
    attendanceCodesInFlight = null;
  });

  const items = await attendanceCodesInFlight;
  return items.slice(0, maxItems);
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
