import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  createApiSignalSubscription,
  emitAppRefreshEvent,
} from './apiSubscription';
import { subscribeToLiveStatePath } from './realtimeService';
import {
  ATTENDANCE_UPDATED_EVENT,
  CLASSES_UPDATED_EVENT,
} from './studentService';
import { auth, db } from '../lib/firebase';
import type { OnlineAttendanceCodeRecord } from '../types/programme';
import { parseApiResponse } from '../utils/apiResponse';
import { AuthDomainError } from '../utils/firebaseErrors';

export const CODES_UPDATED_EVENT = 'webdev-attendance-codes-updated';

async function postAuthenticatedJson<TResponse>(
  endpoint: string,
  body: unknown
): Promise<TResponse> {
  if (!auth?.currentUser) {
    throw new AuthDomainError(
      'not-authenticated',
      'Sign in with your verified account first.'
    );
  }

  const idToken = await auth.currentUser.getIdToken(true);
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  const parsed = await parseApiResponse<TResponse>(response);
  if (parsed.ok && parsed.data) {
    return parsed.data;
  }

  throw new AuthDomainError(
    parsed.code || 'attendance-request-failed',
    parsed.error || 'Unable to complete the attendance request.'
  );
}

export async function submitPhysicalAttendance(params: {
  classId: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  sampledAtMs: number;
  sampleCount?: number;
}): Promise<{
  recordId: string;
  classId: string;
  status: 'present';
  distanceMeters: number;
  permittedRadiusMeters: number;
  markedAt: string;
}> {
  const res = await postAuthenticatedJson<{
    recordId: string;
    classId: string;
    status: 'present';
    distanceMeters: number;
    permittedRadiusMeters: number;
    markedAt: string;
  }>('/api/student/attendance/physical', params);
  emitAppRefreshEvent(ATTENDANCE_UPDATED_EVENT);
  return res;
}

export async function submitOnlineAttendance(params: {
  classId: string;
  code: string;
}): Promise<{
  recordId: string;
  classId: string;
  status: 'present';
  markedAt: string;
}> {
  const res = await postAuthenticatedJson<{
    recordId: string;
    classId: string;
    status: 'present';
    markedAt: string;
  }>('/api/student/attendance/online', params);
  emitAppRefreshEvent(ATTENDANCE_UPDATED_EVENT);
  emitAppRefreshEvent(CODES_UPDATED_EVENT);
  return res;
}

export async function syncClosedClassAbsences(): Promise<{
  finalizedClasses: number;
  absentRecordsCreated: number;
  syncedAt: string;
}> {
  const res = await postAuthenticatedJson<{
    finalizedClasses: number;
    absentRecordsCreated: number;
    syncedAt: string;
  }>('/api/attendance/sync', {});
  if (res.absentRecordsCreated > 0 || res.finalizedClasses > 0) {
    emitAppRefreshEvent(ATTENDANCE_UPDATED_EVENT);
    emitAppRefreshEvent(CLASSES_UPDATED_EVENT);
  }
  return res;
}

export async function generateOnlineAttendanceCode(params: {
  classId: string;
  isUnlimited: boolean;
  maxUses?: number;
}): Promise<{
  code: string;
  codeRecord: OnlineAttendanceCodeRecord;
}> {
  const res = await postAuthenticatedJson<{
    code: string;
    codeRecord: OnlineAttendanceCodeRecord;
  }>('/api/teacher/attendance-codes', {
    action: 'GENERATE',
    classId: params.classId,
    isUnlimited: params.isUnlimited,
    ...(params.isUnlimited ? {} : { maxUses: params.maxUses }),
  });
  emitAppRefreshEvent(CODES_UPDATED_EVENT);
  return res;
}

export async function revokeOnlineAttendanceCode(params: {
  codeId: string;
  reason?: string;
}): Promise<{
  codeRecord: OnlineAttendanceCodeRecord;
}> {
  const res = await postAuthenticatedJson<{
    codeRecord: OnlineAttendanceCodeRecord;
  }>('/api/teacher/attendance-codes', {
    action: 'REVOKE',
    codeId: params.codeId,
    ...(params.reason ? { reason: params.reason } : {}),
  });
  emitAppRefreshEvent(CODES_UPDATED_EVENT);
  return res;
}

function sortAttendanceCodes(
  items: OnlineAttendanceCodeRecord[]
): OnlineAttendanceCodeRecord[] {
  const sorted = [...items];
  sorted.sort((a, b) => {
    const tsA = Date.parse(a.createdAt || '') || 0;
    const tsB = Date.parse(b.createdAt || '') || 0;
    if (tsB !== tsA) return tsB - tsA;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
  return sorted;
}

export function subscribeToAllAttendanceCodes(
  onData: (codes: OnlineAttendanceCodeRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return createApiSignalSubscription<
    { codes?: OnlineAttendanceCodeRecord[] },
    OnlineAttendanceCodeRecord[]
  >({
    cacheKey: 'teacher-attendance-codes',
    endpoint: '/api/teacher/attendance-codes',
    mapResponse: (payload) => sortAttendanceCodes(payload.codes ?? []),
    onData,
    onError,
    windowEvents: [CODES_UPDATED_EVENT, CLASSES_UPDATED_EVENT],
    subscribeRtdbSignal: (onTrigger) =>
      subscribeToLiveStatePath('liveDashboard/codesUpdatedAt', () =>
        onTrigger()
      ),
    createFirestoreFallback: () => {
      if (!db) {
        onData([]);
        return () => {};
      }

      const q = query(
        collection(db, 'attendanceCodes'),
        orderBy('createdAt', 'desc'),
        limit(80)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const items = snapshot.docs.map((docSnap) => ({
            ...(docSnap.data() as OnlineAttendanceCodeRecord),
            id: docSnap.id,
          }));
          onData(sortAttendanceCodes(items));
        },
        (error) => {
          onError?.(error);
        }
      );
    },
  });
}

export function subscribeToClassAttendanceCodes(
  classId: string,
  onData: (codes: OnlineAttendanceCodeRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!classId) {
    onData([]);
    return () => {};
  }

  return createApiSignalSubscription<
    { codes?: OnlineAttendanceCodeRecord[] },
    OnlineAttendanceCodeRecord[]
  >({
    cacheKey: `teacher-attendance-codes:${classId}`,
    endpoint: `/api/teacher/attendance-codes?classId=${encodeURIComponent(classId)}`,
    mapResponse: (payload) => sortAttendanceCodes(payload.codes ?? []),
    onData,
    onError,
    windowEvents: [CODES_UPDATED_EVENT, CLASSES_UPDATED_EVENT],
    subscribeRtdbSignal: (onTrigger) =>
      subscribeToLiveStatePath('liveDashboard/codesUpdatedAt', () =>
        onTrigger()
      ),
    createFirestoreFallback: () => {
      if (!db) {
        onData([]);
        return () => {};
      }

      const q = query(
        collection(db, 'attendanceCodes'),
        where('classId', '==', classId),
        limit(50)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const items = snapshot.docs.map((docSnap) => ({
            ...(docSnap.data() as OnlineAttendanceCodeRecord),
            id: docSnap.id,
          }));
          onData(sortAttendanceCodes(items));
        },
        (error) => {
          onError?.(error);
        }
      );
    },
  });
}
