import {
  DEFAULT_ATTENDANCE_RADIUS_METERS,
  toLagosEpochMs,
  type ScheduleableClassLike,
} from './classSchedule.js';

export const DEFAULT_PHYSICAL_RADIUS_METERS = DEFAULT_ATTENDANCE_RADIUS_METERS;
export const MAX_STUDENT_GPS_ACCURACY_METERS = 90;
export const IDEAL_GPS_ACCURACY_METERS = 30;
export const MAX_GPS_READING_AGE_MS = 30_000;

export interface GpsReadingSample {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: number;
}

export interface AggregatedGpsSample extends GpsReadingSample {
  sampleCount: number;
}

export function aggregateGpsSamples(
  samples: GpsReadingSample[]
): AggregatedGpsSample | null {
  const valid = samples.filter(
    (s) =>
      Number.isFinite(s.latitude) &&
      Number.isFinite(s.longitude) &&
      Number.isFinite(s.accuracy) &&
      s.accuracy > 0 &&
      s.latitude >= -90 &&
      s.latitude <= 90 &&
      s.longitude >= -180 &&
      s.longitude <= 180 &&
      !(s.latitude === 0 && s.longitude === 0)
  );
  if (valid.length === 0) return null;

  // Prefer real hardware GPS fixes (<= 65 m) whenever available so coarse network/Wi-Fi pings never pull the pin off-site.
  const precisePool = valid.filter((s) => s.accuracy <= 65);
  const candidatePool = precisePool.length > 0 ? precisePool : valid;

  let minAccuracy = Infinity;
  let latestTimestamp = 0;
  for (const s of candidatePool) {
    if (s.accuracy < minAccuracy) minAccuracy = s.accuracy;
    if (s.timestamp > latestTimestamp) latestTimestamp = s.timestamp;
  }

  // Keep only the sharpest cluster of readings (or most recent when coarse)
  const clusterLimit = Math.max(minAccuracy * 1.8, minAccuracy + 12);
  let sharpest = candidatePool.filter((s) => s.accuracy <= clusterLimit);
  if (precisePool.length === 0 && sharpest.length > 2) {
    // When only coarse network readings exist, favor the most recent fixes
    sharpest = [...sharpest]
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 2);
  }

  let weightSum = 0;
  let latSum = 0;
  let lngSum = 0;
  for (const s of sharpest) {
    const clampedAcc = Math.max(3, s.accuracy);
    const weight = 1 / (clampedAcc * clampedAcc);
    weightSum += weight;
    latSum += s.latitude * weight;
    lngSum += s.longitude * weight;
  }

  return {
    latitude: latSum / weightSum,
    longitude: lngSum / weightSum,
    accuracy: Math.max(1, Math.round(minAccuracy)),
    timestamp: latestTimestamp || Date.now(),
    sampleCount: sharpest.length,
  };
}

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
