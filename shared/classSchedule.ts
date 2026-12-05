export const PROGRAMME_TIMEZONE = 'Africa/Lagos';
export const PROGRAMME_TIMEZONE_LABEL = 'Africa/Lagos (WAT)';

export const ALLOWED_ATTENDANCE_RADII = [20, 30, 50, 75, 100] as const;
export const DEFAULT_ATTENDANCE_RADIUS_METERS = 30;

export type EffectiveClassStatus =
  | 'upcoming'
  | 'in_progress'
  | 'completed'
  | 'rescheduled'
  | 'cancelled';

export interface LagosDateTimeNow {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  minutesOfDay: number;
  epochMs: number;
}

export interface ClassScheduleValidationInput {
  scheduledDate: string;
  startTime: string;
  endTime: string;
  attendanceOpensAt: string;
  attendanceClosesAt: string;
  allowPastDate?: boolean;
  nowMs?: number;
}

export interface ScheduleableClassLike {
  scheduledDate: string;
  startTime: string;
  endTime: string;
  attendanceOpensAt?: string;
  attendanceClosesAt?: string;
  status: string;
  held?: boolean;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidIsoDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const parsed = Date.parse(`${value}T12:00:00+01:00`);
  if (Number.isNaN(parsed)) return false;
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: PROGRAMME_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(parsed));
  return formatted === value;
}

export function isValidTime24(value: string): boolean {
  return TIME_PATTERN.test(value);
}

export function timeToMinutes(timeStr: string): number | null {
  const match = TIME_PATTERN.exec(timeStr);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hours = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function getLagosNow(nowMs: number = Date.now()): LagosDateTimeNow {
  const instant = new Date(nowMs);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: PROGRAMME_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(instant);

  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }

  const hour = map.hour === '24' ? '00' : map.hour;
  const date = `${map.year}-${map.month}-${map.day}`;
  const time = `${hour}:${map.minute}`;
  const minutesOfDay = Number(hour) * 60 + Number(map.minute);

  return {
    date,
    time,
    minutesOfDay,
    epochMs: nowMs,
  };
}

/**
 * Converts a YYYY-MM-DD and HH:MM in Africa/Lagos (UTC+01:00) to UTC epoch milliseconds.
 */
export function toLagosEpochMs(dateStr: string, timeStr: string): number | null {
  if (!isValidIsoDate(dateStr) || !isValidTime24(timeStr)) {
    return null;
  }
  const epoch = Date.parse(`${dateStr}T${timeStr}:00+01:00`);
  return Number.isNaN(epoch) ? null : epoch;
}

export function suggestAttendanceWindow(
  startTime: string,
  endTime: string,
  defaultWindowMinutes = 30
): { attendanceOpensAt: string; attendanceClosesAt: string } {
  const startMin = timeToMinutes(startTime);
  const endMin = timeToMinutes(endTime);
  if (startMin === null || endMin === null || endMin <= startMin) {
    return {
      attendanceOpensAt: startTime || '10:00',
      attendanceClosesAt: endTime || '10:30',
    };
  }

  const opensMin = startMin;
  const windowSize = Math.max(10, Math.min(180, defaultWindowMinutes));
  const closesMin = Math.min(
    endMin,
    Math.max(opensMin + 10, startMin + windowSize)
  );

  return {
    attendanceOpensAt: minutesToTime(opensMin),
    attendanceClosesAt: minutesToTime(closesMin),
  };
}

export function validateClassSchedule(
  input: ClassScheduleValidationInput
): string | null {
  const {
    scheduledDate,
    startTime,
    endTime,
    attendanceOpensAt,
    attendanceClosesAt,
    allowPastDate = false,
    nowMs = Date.now(),
  } = input;

  if (!isValidIsoDate(scheduledDate)) {
    return 'Select a valid class date.';
  }

  if (!isValidTime24(startTime) || !isValidTime24(endTime)) {
    return 'Select valid start and end times.';
  }

  const startMin = timeToMinutes(startTime)!;
  const endMin = timeToMinutes(endTime)!;

  if (endMin <= startMin) {
    return 'Class end time must be later than the start time.';
  }

  if (endMin - startMin < 15) {
    return 'Class duration must be at least 15 minutes.';
  }

  if (!isValidTime24(attendanceOpensAt) || !isValidTime24(attendanceClosesAt)) {
    return 'Select valid attendance opening and closing times.';
  }

  const openMin = timeToMinutes(attendanceOpensAt)!;
  const closeMin = timeToMinutes(attendanceClosesAt)!;

  if (openMin < startMin) {
    return 'Attendance check-in start time must be the same as or later than the class start time.';
  }

  if (closeMin <= openMin) {
    return 'Attendance closing time must be later than the opening time.';
  }

  if (closeMin - openMin < 5) {
    return 'Attendance window must remain open for at least 5 minutes.';
  }

  if (openMin >= endMin) {
    return 'Attendance must open before the class ends.';
  }

  if (closeMin > endMin + 120) {
    return 'Attendance cannot close more than 2 hours after the class ends.';
  }

  if (!allowPastDate) {
    const lagosNow = getLagosNow(nowMs);
    if (scheduledDate < lagosNow.date) {
      return 'Class date cannot be in the past (Africa/Lagos time).';
    }
    if (scheduledDate === lagosNow.date && startMin <= lagosNow.minutesOfDay) {
      return `Class start time must be later than the current time (${lagosNow.time} WAT).`;
    }
    if (scheduledDate === lagosNow.date && endMin <= lagosNow.minutesOfDay) {
      return 'For a class scheduled today, the end time must be in the future (Africa/Lagos time).';
    }
    if (scheduledDate === lagosNow.date && closeMin <= lagosNow.minutesOfDay) {
      return 'For a class scheduled today, the attendance closing time must be in the future.';
    }
  }

  return null;
}

export function resolveEffectiveClassStatus(
  cls: ScheduleableClassLike,
  nowMs: number = Date.now()
): EffectiveClassStatus {
  if (cls.status === 'cancelled') {
    return 'cancelled';
  }
  if (cls.status === 'completed') {
    return 'completed';
  }

  const startEpoch = toLagosEpochMs(cls.scheduledDate, cls.startTime);
  const endEpoch = toLagosEpochMs(cls.scheduledDate, cls.endTime);

  if (startEpoch !== null && endEpoch !== null) {
    if (nowMs > endEpoch) {
      return 'completed';
    }
    if (cls.status === 'live' || (nowMs >= startEpoch && nowMs <= endEpoch)) {
      return 'in_progress';
    }
  } else if (cls.status === 'live') {
    return 'in_progress';
  }

  if (cls.status === 'rescheduled') {
    return 'rescheduled';
  }

  return 'upcoming';
}

export interface ClassLifecyclePermissions {
  effectiveStatus: EffectiveClassStatus;
  isBeforeStart: boolean;
  isInProgress: boolean;
  isFinished: boolean;
  isCancelled: boolean;
  canEdit: boolean;
  canReschedule: boolean;
  canCancel: boolean;
  canManageAttendanceCodes: boolean;
  canExcuseAbsences: boolean;
}

export function getClassLifecyclePermissions(
  cls: ScheduleableClassLike,
  nowMs: number = Date.now()
): ClassLifecyclePermissions {
  const effectiveStatus = resolveEffectiveClassStatus(cls, nowMs);
  const isBeforeStart =
    effectiveStatus === 'upcoming' || effectiveStatus === 'rescheduled';
  const isInProgress = effectiveStatus === 'in_progress';
  const isFinished = effectiveStatus === 'completed';
  const isCancelled = effectiveStatus === 'cancelled';

  return {
    effectiveStatus,
    isBeforeStart,
    isInProgress,
    isFinished,
    isCancelled,
    // Before start: full schedule & details control. Once started, finished, or cancelled: permanent.
    canEdit: isBeforeStart,
    canReschedule: isBeforeStart,
    // Can cancel before start or while currently going on; never once finished or already cancelled.
    canCancel: isBeforeStart || isInProgress,
    // Attendance codes can only be created/revoked before or during the session (not once finished/cancelled).
    canManageAttendanceCodes: isBeforeStart || isInProgress,
    // Once finished (or in progress), absent students can be excused; cancelled sessions are excluded.
    canExcuseAbsences: isInProgress || isFinished,
  };
}

export function formatLagosDateDisplay(dateStr?: string): string {
  if (!dateStr) return '—';
  const epoch = toLagosEpochMs(dateStr, '12:00');
  if (epoch === null) return dateStr;
  return new Intl.DateTimeFormat('en-NG', {
    timeZone: PROGRAMME_TIMEZONE,
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(epoch));
}

export function formatTime12Or24(timeStr?: string): string {
  if (!timeStr) return '—';
  const mins = timeToMinutes(timeStr);
  if (mins === null) return timeStr;
  const hours24 = Math.floor(mins / 60);
  const minutes = mins % 60;
  const suffix = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 || 12;
  return `${hours12}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

export function sanitizeSafeHttpUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function isValidWhatsAppLink(raw?: string): boolean {
  const safe = sanitizeSafeHttpUrl(raw);
  if (!safe) return false;
  try {
    const host = new URL(safe).hostname.toLowerCase();
    return (
      host === 'chat.whatsapp.com' ||
      host === 'call.whatsapp.com' ||
      host === 'wa.me' ||
      host === 'whatsapp.com' ||
      host.endsWith('.whatsapp.com')
    );
  } catch {
    return false;
  }
}

export function buildGoogleMapsDirectionsUrl(
  latitude: number,
  longitude: number
): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    `${latitude.toFixed(6)},${longitude.toFixed(6)}`
  )}`;
}

export function buildOpenStreetMapEmbedUrl(
  latitude: number,
  longitude: number,
  delta = 0.0025
): string {
  const minLon = (longitude - delta).toFixed(6);
  const minLat = (latitude - delta).toFixed(6);
  const maxLon = (longitude + delta).toFixed(6);
  const maxLat = (latitude + delta).toFixed(6);
  const markerLat = latitude.toFixed(6);
  const markerLon = longitude.toFixed(6);
  return `https://www.openstreetmap.org/export/embed.html?bbox=${minLon}%2C${minLat}%2C${maxLon}%2C${maxLat}&layer=mapnik&marker=${markerLat}%2C${markerLon}`;
}

export function buildOpenStreetMapViewUrl(
  latitude: number,
  longitude: number,
  zoom = 17
): string {
  return `https://www.openstreetmap.org/?mlat=${latitude.toFixed(6)}&mlon=${longitude.toFixed(6)}#map=${zoom}/${latitude.toFixed(6)}/${longitude.toFixed(6)}`;
}
