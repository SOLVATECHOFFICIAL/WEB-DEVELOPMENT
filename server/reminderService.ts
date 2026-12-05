import {
  getAttendanceWindowState,
  isStudentEligibleForClass,
} from '../shared/attendance.js';
import {
  formatTime12Or24,
  toLagosEpochMs,
  type ScheduleableClassLike,
} from '../shared/classSchedule.js';
import { finalizeClosedClassAbsences } from './attendanceHandlers.js';
import { getAdminServices } from './firebaseAdmin.js';
import {
  deliverNotificationsToUsers,
  type NotificationCategoryKey,
} from './notificationService.js';

export type TimedReminderKind =
  | 'class_reminder_30m'
  | 'class_reminder_15m'
  | 'class_reminder_5m'
  | 'attendance_window_open'
  | 'attendance_closing_5m';

export interface ReminderClassInput extends ScheduleableClassLike {
  id: string;
  title?: string;
  subName?: string;
  trackId?: string;
  attendanceType?: 'physical' | 'online';
  deliveryMode?: string;
  location?: string;
  meetingLink?: string;
}

export interface EvaluatedReminderTrigger {
  kind: TimedReminderKind;
  category: Extract<NotificationCategoryKey, 'class' | 'attendance'>;
  essential: boolean;
  dedupeKey: string;
  studentTitle: string;
  studentBody: string;
  studentRoute: string;
  teacherTitle?: string;
  teacherBody?: string;
  teacherRoute?: string;
  skipRecordedAttendees: boolean;
}

export function evaluateClassReminderWindows(
  cls: ReminderClassInput,
  nowMs: number = Date.now()
): EvaluatedReminderTrigger[] {
  if (!cls || cls.status === 'cancelled' || cls.status === 'completed') {
    return [];
  }

  const classTitle = (cls.title || 'WEBDEV Class Session').trim();
  const isOnline =
    cls.attendanceType === 'online' || cls.deliveryMode === 'virtual';
  const venueSummary = isOnline
    ? 'Online via WhatsApp'
    : cls.location?.trim() || 'Physical classroom';
  const startLabel = formatTime12Or24(cls.startTime);
  const closeTime = cls.attendanceClosesAt || cls.endTime;
  const closeLabel = formatTime12Or24(closeTime);
  const openTime = cls.attendanceOpensAt || cls.startTime;

  const triggers: EvaluatedReminderTrigger[] = [];

  const startEpoch = toLagosEpochMs(cls.scheduledDate, cls.startTime);
  if (startEpoch !== null) {
    const minsToStart = (startEpoch - nowMs) / 60_000;

    if (minsToStart > 25 && minsToStart <= 31.5) {
      triggers.push({
        kind: 'class_reminder_30m',
        category: 'class',
        essential: false,
        dedupeKey: `rem_30m_${cls.id}_${cls.scheduledDate}_${cls.startTime}`,
        studentTitle: `Class in 30 Minutes: ${classTitle}`,
        studentBody: `Starts at ${startLabel} (${venueSummary}). Prepare to join and check in on time.`,
        studentRoute: '/student/classes',
        teacherTitle: `Upcoming Class in 30 Minutes: ${classTitle}`,
        teacherBody: `Scheduled for ${startLabel} (${venueSummary}).`,
        teacherRoute: '/teacher/classes',
        skipRecordedAttendees: false,
      });
    } else if (minsToStart > 10 && minsToStart <= 16) {
      triggers.push({
        kind: 'class_reminder_15m',
        category: 'class',
        essential: false,
        dedupeKey: `rem_15m_${cls.id}_${cls.scheduledDate}_${cls.startTime}`,
        studentTitle: `Class in 15 Minutes: ${classTitle}`,
        studentBody: `Starts at ${startLabel} (${venueSummary}). Check-in opens at ${formatTime12Or24(openTime)}.`,
        studentRoute: '/student/classes',
        teacherTitle: `Class Starts in 15 Minutes: ${classTitle}`,
        teacherBody: `Begins at ${startLabel} (${venueSummary}).`,
        teacherRoute: '/teacher/classes',
        skipRecordedAttendees: false,
      });
    } else if (minsToStart > 0 && minsToStart <= 6) {
      triggers.push({
        kind: 'class_reminder_5m',
        category: 'class',
        essential: true,
        dedupeKey: `rem_5m_${cls.id}_${cls.scheduledDate}_${cls.startTime}`,
        studentTitle: `Starting in 5 Minutes: ${classTitle}`,
        studentBody: `Class starts at ${startLabel} (${venueSummary}). Open WEBDEV when ready to sign attendance.`,
        studentRoute: '/student/classes',
        teacherTitle: `Starting in 5 Minutes: ${classTitle}`,
        teacherBody: isOnline
          ? `Session begins at ${startLabel}. Open Classes to generate an online attendance code when ready.`
          : `Session begins at ${startLabel} at ${venueSummary}.`,
        teacherRoute: '/teacher/classes',
        skipRecordedAttendees: false,
      });
    }
  }

  const windowInfo = getAttendanceWindowState(cls, nowMs);
  if (
    windowInfo.state === 'open' &&
    windowInfo.opensAtMs !== null &&
    windowInfo.closesAtMs !== null
  ) {
    const minsSinceOpen = (nowMs - windowInfo.opensAtMs) / 60_000;
    const minsToClose = (windowInfo.closesAtMs - nowMs) / 60_000;

    if (minsSinceOpen >= 0 && minsSinceOpen <= 6) {
      triggers.push({
        kind: 'attendance_window_open',
        category: 'attendance',
        essential: true,
        dedupeKey: `rem_att_open_${cls.id}_${cls.scheduledDate}_${openTime}`,
        studentTitle: `Attendance Open Now: ${classTitle}`,
        studentBody: isOnline
          ? `Online attendance is open until ${closeLabel}. Enter the 12-character code shared by your instructor.`
          : `Physical check-in is open until ${closeLabel} at ${venueSummary}. Move within the classroom circle to submit.`,
        studentRoute: '/student/classes',
        skipRecordedAttendees: true,
      });
    }

    if (
      minsToClose > 0.25 &&
      minsToClose <= 5.5 &&
      nowMs - windowInfo.opensAtMs >= 2 * 60_000
    ) {
      triggers.push({
        kind: 'attendance_closing_5m',
        category: 'attendance',
        essential: true,
        dedupeKey: `rem_att_close_5m_${cls.id}_${cls.scheduledDate}_${closeTime}`,
        studentTitle: `5 Minutes Left for Attendance: ${classTitle}`,
        studentBody: `Attendance closes at ${closeLabel}. Submit now before absent records are finalized.`,
        studentRoute: '/student/classes',
        skipRecordedAttendees: true,
      });
    }
  }

  return triggers;
}

export async function processScheduledClassReminders(
  nowMs: number = Date.now()
): Promise<{
  classesEvaluated: number;
  remindersSent: number;
}> {
  const admin = getAdminServices();
  if (!admin) {
    return { classesEvaluated: 0, remindersSent: 0 };
  }

  const { db, rtdb, messaging } = admin;
  const classesSnap = await db.collection('classes').get();
  if (classesSnap.empty) {
    return { classesEvaluated: 0, remindersSent: 0 };
  }

  const activeCandidates: Array<{
    cls: ReminderClassInput;
    triggers: EvaluatedReminderTrigger[];
  }> = [];

  for (const docSnap of classesSnap.docs) {
    const raw = docSnap.data() as Omit<ReminderClassInput, 'id'>;
    const cls: ReminderClassInput = { ...raw, id: docSnap.id };
    const triggers = evaluateClassReminderWindows(cls, nowMs);
    if (triggers.length > 0) {
      activeCandidates.push({ cls, triggers });
    }
  }

  if (activeCandidates.length === 0) {
    return { classesEvaluated: classesSnap.size, remindersSent: 0 };
  }

  const [approvedSnap, teachersSnap] = await Promise.all([
    db
      .collection('studentProfiles')
      .where('accountStatus', '==', 'APPROVED')
      .get(),
    db.collection('teacherProfiles').where('active', '==', true).get(),
  ]);

  const approvedStudents = approvedSnap.docs.map((docSnap) => ({
    uid: docSnap.id,
    ...(docSnap.data() as {
      trackId?: string;
      academic?: { programmeId?: string };
      accountStatus?: string;
      reviewedAt?: string;
      createdAt?: string;
    }),
  }));

  const teacherUids = teachersSnap.docs.map((docSnap) => docSnap.id);
  const nowIso = new Date(nowMs).toISOString();
  let remindersSent = 0;

  for (const { cls, triggers } of activeCandidates) {
    let recordedStudentUids: Set<string> | null = null;

    if (triggers.some((trigger) => trigger.skipRecordedAttendees)) {
      const attendanceSnap = await db
        .collection('attendance')
        .where('classId', '==', cls.id)
        .get();
      recordedStudentUids = new Set<string>();
      for (const attDoc of attendanceSnap.docs) {
        const uidVal = attDoc.data()?.studentUid;
        if (typeof uidVal === 'string' && uidVal) {
          recordedStudentUids.add(uidVal);
        }
      }
    }

    const eligibleStudents = approvedStudents.filter((student) => {
      if (cls.trackId) {
        const matchesTrack =
          student.trackId === cls.trackId ||
          student.academic?.programmeId === cls.trackId;
        if (!matchesTrack) {
          return false;
        }
      }
      return isStudentEligibleForClass(student, cls, nowMs);
    });

    for (const trigger of triggers) {
      const studentRecipientUids = eligibleStudents
        .filter((student) =>
          trigger.skipRecordedAttendees && recordedStudentUids
            ? !recordedStudentUids.has(student.uid)
            : true
        )
        .map((student) => student.uid);

      if (studentRecipientUids.length > 0) {
        const res = await deliverNotificationsToUsers({
          db,
          rtdb,
          messaging,
          recipientUids: studentRecipientUids,
          title: trigger.studentTitle,
          body: trigger.studentBody,
          category: trigger.category,
          eventType: trigger.kind,
          actionRoute: trigger.studentRoute,
          classId: cls.id,
          dedupeKey: trigger.dedupeKey,
          essential: trigger.essential,
          now: nowIso,
        });
        remindersSent += res.notificationsCreated;
      }

      if (
        trigger.teacherTitle &&
        trigger.teacherBody &&
        teacherUids.length > 0
      ) {
        const res = await deliverNotificationsToUsers({
          db,
          rtdb,
          messaging,
          recipientUids: teacherUids,
          title: trigger.teacherTitle,
          body: trigger.teacherBody,
          category: trigger.category,
          eventType: `${trigger.kind}_teacher`,
          actionRoute: trigger.teacherRoute || '/teacher/classes',
          classId: cls.id,
          dedupeKey: `${trigger.dedupeKey}_teacher`,
          essential: trigger.essential,
          now: nowIso,
        });
        remindersSent += res.notificationsCreated;
      }
    }
  }

  return {
    classesEvaluated: classesSnap.size,
    remindersSent,
  };
}

const MAINTENANCE_COOLDOWN_MS = 20_000;
let lastMaintenanceRunAtMs = 0;
let activeMaintenancePromise: Promise<{
  skipped: boolean;
  finalizedClasses: number;
  absentRecordsCreated: number;
  classesEvaluated: number;
  remindersSent: number;
}> | null = null;

export async function runBackgroundClassMaintenance(force = false): Promise<{
  skipped: boolean;
  finalizedClasses: number;
  absentRecordsCreated: number;
  classesEvaluated: number;
  remindersSent: number;
}> {
  if (activeMaintenancePromise) {
    return activeMaintenancePromise;
  }

  const nowMs = Date.now();
  if (!force && nowMs - lastMaintenanceRunAtMs < MAINTENANCE_COOLDOWN_MS) {
    return {
      skipped: true,
      finalizedClasses: 0,
      absentRecordsCreated: 0,
      classesEvaluated: 0,
      remindersSent: 0,
    };
  }

  activeMaintenancePromise = (async () => {
    lastMaintenanceRunAtMs = Date.now();
    const [absenceRes, reminderRes] = await Promise.all([
      finalizeClosedClassAbsences(),
      processScheduledClassReminders(Date.now()),
    ]);
    return {
      skipped: false,
      finalizedClasses: absenceRes.finalizedClasses,
      absentRecordsCreated: absenceRes.absentRecordsCreated,
      classesEvaluated: reminderRes.classesEvaluated,
      remindersSent: reminderRes.remindersSent,
    };
  })().finally(() => {
    activeMaintenancePromise = null;
  });

  return activeMaintenancePromise;
}
