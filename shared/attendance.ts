import {
  DEFAULT_ATTENDANCE_RADIUS_METERS,
  toLagosEpochMs,
  type ScheduleableClassLike,
} from './classSchedule.js';

export const DEFAULT_PHYSICAL_RADIUS_METERS = DEFAULT_ATTENDANCE_RADIUS_METERS;
export const MAX_STUDENT_GPS_ACCURACY_METERS = 3000;
export const MAX_GPS_READING_AGE_MS = 45_000;

export const ONLINE_CODE_LENGTH = 12;
export const ONLINE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export type AttendanceWindowState =
  | 'cancelled'
  | 'before_open'
  | 'open'
  | 'closed';

export interface AttendanceWindowInfo {
  state: AttendanceWindowState;
  opensAtMs: number | null;
  closesAtMs: number | null;
}

export function buildAttendanceRecordId(
  classId: string,
  studentUid: string
): string {
  return `${classId}__${studentUid}`;
}

export function normalizeOnlineCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[\s-]+/g, '')
    .trim();
}

export function isValidOnlineCodeFormat(raw: string): boolean {
  const normalized = normalizeOnlineCode(raw);
  return /^[A-Z0-9]{12}$/.test(normalized);
}

export function maskAttendanceCode(code: string): string {
  const normalized = normalizeOnlineCode(code);
  if (normalized.length !== ONLINE_CODE_LENGTH) {
    return '••••-••••-••••';
  }
  return `${normalized.slice(0, 4)}-••••-${normalized.slice(8, 12)}`;
}

export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const earthRadiusMeters = 6_371_000;
  const toRadians = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusMeters * c;
}

export function getAttendanceWindowState(
  cls: ScheduleableClassLike,
  nowMs: number = Date.now()
): AttendanceWindowInfo {
  if (cls.status === 'cancelled') {
    return { state: 'cancelled', opensAtMs: null, closesAtMs: null };
  }

  const openTime = cls.attendanceOpensAt || cls.startTime;
  const closeTime = cls.attendanceClosesAt || cls.endTime;
  const opensAtMs = toLagosEpochMs(cls.scheduledDate, openTime);
  const closesAtMs = toLagosEpochMs(cls.scheduledDate, closeTime);

  if (opensAtMs === null || closesAtMs === null) {
    return { state: 'closed', opensAtMs, closesAtMs };
  }

  if (nowMs < opensAtMs) {
    return { state: 'before_open', opensAtMs, closesAtMs };
  }

  if (nowMs > closesAtMs) {
    return { state: 'closed', opensAtMs, closesAtMs };
  }

  return { state: 'open', opensAtMs, closesAtMs };
}

export interface EligibleStudentLike {
  accountStatus?: string;
  reviewedAt?: string;
  createdAt?: string;
}

export function isStudentEligibleForClass(
  student: EligibleStudentLike | null | undefined,
  cls: ScheduleableClassLike,
  nowMs: number = Date.now()
): boolean {
  if (!student || student.accountStatus !== 'APPROVED') {
    return false;
  }
  if (cls.status === 'cancelled') {
    return false;
  }

  const windowInfo = getAttendanceWindowState(cls, nowMs);
  if (windowInfo.closesAtMs === null) {
    return true;
  }

  const eligibilityTimestamp = student.reviewedAt || student.createdAt;
  if (!eligibilityTimestamp) {
    return true;
  }

  const approvedAtMs = Date.parse(eligibilityTimestamp);
  if (Number.isNaN(approvedAtMs)) {
    return true;
  }

  // Student is eligible if approved on or before the attendance window closed
  // (plus a 60s grace tolerance for clock alignment).
  return approvedAtMs <= windowInfo.closesAtMs + 60_000;
}

export interface AttendanceLikeRecord {
  id: string;
  classId: string;
  studentUid: string;
  status: 'present' | 'absent';
  excusedCorrection?: boolean;
  markedAt?: string;
  correctedAt?: string;
}

export function deduplicateAttendanceRecords<T extends AttendanceLikeRecord>(
  records: T[]
): T[] {
  const byKey = new Map<string, T>();
  for (const record of records) {
    const key = buildAttendanceRecordId(record.classId, record.studentUid);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, record);
      continue;
    }
    // Prefer deterministic ID or 'present' / latest timestamp
    const isDeterministic = record.id === key;
    const existingDeterministic = existing.id === key;
    if (isDeterministic && !existingDeterministic) {
      byKey.set(key, record);
    } else if (record.status === 'present' && existing.status !== 'present') {
      byKey.set(key, record);
    }
  }
  return Array.from(byKey.values());
}
