import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import type { OnlineAttendanceCodeRecord } from '../types/programme';
import { parseApiResponse } from '../utils/apiResponse';
import { AuthDomainError } from '../utils/firebaseErrors';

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
  return postAuthenticatedJson('/api/student/attendance/physical', params);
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
  return postAuthenticatedJson('/api/student/attendance/online', params);
}

export async function syncClosedClassAbsences(): Promise<{
  finalizedClasses: number;
  absentRecordsCreated: number;
  syncedAt: string;
}> {
  return postAuthenticatedJson('/api/attendance/sync', {});
}

export async function generateOnlineAttendanceCode(params: {
  classId: string;
  isUnlimited: boolean;
  maxUses?: number;
}): Promise<{
  code: string;
  codeRecord: OnlineAttendanceCodeRecord;
}> {
  return postAuthenticatedJson('/api/teacher/attendance-codes', {
    action: 'GENERATE',
    classId: params.classId,
    isUnlimited: params.isUnlimited,
    ...(params.isUnlimited ? {} : { maxUses: params.maxUses }),
  });
}

export async function revokeOnlineAttendanceCode(params: {
  codeId: string;
  reason?: string;
}): Promise<{
  codeRecord: OnlineAttendanceCodeRecord;
}> {
  return postAuthenticatedJson('/api/teacher/attendance-codes', {
    action: 'REVOKE',
    codeId: params.codeId,
    ...(params.reason ? { reason: params.reason } : {}),
  });
}

export function subscribeToAllAttendanceCodes(
  onData: (codes: OnlineAttendanceCodeRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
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
      items.sort((a, b) => {
        const tsA = Date.parse(a.createdAt || '') || 0;
        const tsB = Date.parse(b.createdAt || '') || 0;
        if (tsB !== tsA) return tsB - tsA;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
      onData(items);
    },
    (error) => {
      onError?.(error);
    }
  );
}

export function subscribeToClassAttendanceCodes(
  classId: string,
  onData: (codes: OnlineAttendanceCodeRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (!db || !classId) {
    onData([]);
    return () => {};
  }

  const q = query(
    collection(db, 'attendanceCodes'),
    where('classId', '==', classId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) => ({
        ...(docSnap.data() as OnlineAttendanceCodeRecord),
        id: docSnap.id,
      }));
      items.sort((a, b) => {
        const tsA = Date.parse(a.createdAt || '') || 0;
        const tsB = Date.parse(b.createdAt || '') || 0;
        if (tsB !== tsA) return tsB - tsA;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
      onData(items);
    },
    (error) => {
      onError?.(error);
    }
  );
}
