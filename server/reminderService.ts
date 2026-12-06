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
import { getGlobalStorageServices } from './firebaseAdmin.js';
import {
  getCachedActiveTeachers,
  getCachedApprovedStudents,
  getCachedClasses,
  getRecordedStudentUidsForClass,
  hasSentReminderKey,
  markSentReminderKey,
  type CachedDoc,
} from './firestoreCache.js';
import {
  deliverNotificationsToUsers,
  type NotificationCategoryKey,
} from './notificationService.js';

export type TimedReminderKind =
  | 'class_reminder_30m'
  | 'class_reminder_15m'
  | 'class_reminder_5m'
  | 'class_start_0m'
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
  /** False so every reminder writes a Supporter Firestore notification, triggers live UI updates, and sends Web Push */
  pushOnly: boolean;
  dedupeKey: string;
  studentTitle: string;
  studentBody: string;
  studentRoute: string;
  teacherTitle?: string;
  teacherBody?: string;
  teacherRoute?: string;
  skipRecordedAttendees: boolean;
  sortEpochMs: number;
  createdAtOffsetMs: number;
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

    // 1. 30-minute class countdown
    if (minsToStart > 22 && minsToStart <= 30.5) {
      triggers.push({
        kind: 'class_reminder_30m',
        category: 'class',
        essential: false,
        pushOnly: false,
        dedupeKey: `rem_30m_${cls.id}_${cls.scheduledDate}_${cls.startTime}`,
        studentTitle: `Class in 30 Minutes: ${classTitle}`,
        studentBody: `Starts at ${startLabel} (${venueSummary}). Prepare to attend on time.`,
        studentRoute: '/student/classes',
        teacherTitle: `Class in 30 Minutes: ${classTitle}`,
        teacherBody: `Scheduled for ${startLabel} (${venueSummary}).`,
        teacherRoute: '/teacher/classes',
        skipRecordedAttendees: false,
        sortEpochMs: startEpoch,
        createdAtOffsetMs: 0,
      });
    }

    // 2. 15-minute class countdown
    if (minsToStart > 10 && minsToStart <= 15.5) {
      triggers.push({
        kind: 'class_reminder_15m',
        category: 'class',
        essential: false,
        pushOnly: false,
        dedupeKey: `rem_15m_${cls.id}_${cls.scheduledDate}_${cls.startTime}`,
        studentTitle: `Class in 15 Minutes: ${classTitle}`,
        studentBody: `Starts at ${startLabel} (${venueSummary}). Attendance opens separately at ${formatTime12Or24(openTime)}.`,
        studentRoute: '/student/classes',
        teacherTitle: `Class in 15 Minutes: ${classTitle}`,
        teacherBody: `Begins at ${startLabel} (${venueSummary}). Attendance opens at ${formatTime12Or24(openTime)}.`,
        teacherRoute: '/teacher/classes',
        skipRecordedAttendees: false,
        sortEpochMs: startEpoch,
        createdAtOffsetMs: 0,
      });
    }

    // 3. 5-minute class countdown
    if (minsToStart > 1.0 && minsToStart <= 5.5) {
      triggers.push({
        kind: 'class_reminder_5m',
        category: 'class',
        essential: false,
        pushOnly: false,
        dedupeKey: `rem_5m_${cls.id}_${cls.scheduledDate}_${cls.startTime}`,
        studentTitle: `Class in 5 Minutes: ${classTitle}`,
        studentBody: `Starting at ${startLabel} (${venueSummary}). Get ready for the session.`,
        studentRoute: '/student/classes',
        teacherTitle: `Class Starts in 5 Minutes: ${classTitle}`,
        teacherBody: `Starting at ${startLabel} (${venueSummary}).`,
        teacherRoute: '/teacher/classes',
        skipRecordedAttendees: false,
        sortEpochMs: startEpoch,
        createdAtOffsetMs: 0,
      });
    }

    // 4. Class start 0-minute mark (distinct from attendance check-in)
    if (minsToStart >= -5 && minsToStart <= 0.15) {
      triggers.push({
        kind: 'class_start_0m',
        category: 'class',
        essential: true,
        pushOnly: false,
        dedupeKey: `rem_start_0m_${cls.id}_${cls.scheduledDate}_${cls.startTime}`,
        studentTitle: `Class Starting Now: ${classTitle}`,
        studentBody: `Your class session has begun at ${startLabel} (${venueSummary}).`,
        studentRoute: '/student/classes',
        teacherTitle: `Class Starting Now: ${classTitle}`,
        teacherBody: `Class session starts now at ${startLabel} (${venueSummary}).`,
        teacherRoute: '/teacher/classes',
        skipRecordedAttendees: false,
        sortEpochMs: startEpoch,
        createdAtOffsetMs: 0,
      });
    }
  }

  // 5. Attendance window alerts (always independent of class start; strictly after opensAtMs)
  const windowInfo = getAttendanceWindowState(cls, nowMs);
  if (
    windowInfo.state === 'open' &&
    windowInfo.opensAtMs !== null &&
    windowInfo.closesAtMs !== null
  ) {
    const minsSinceOpen = (nowMs - windowInfo.opensAtMs) / 60_000;
    const minsToClose = (windowInfo.closesAtMs - nowMs) / 60_000;
    const opensAtSameTimeAsClassStart =
      startEpoch !== null && startEpoch === windowInfo.opensAtMs;

    if (minsSinceOpen >= 0 && minsSinceOpen <= 8) {
      triggers.push({
        kind: 'attendance_window_open',
        category: 'attendance',
        essential: true,
        pushOnly: false,
        dedupeKey: `rem_att_open_${cls.id}_${cls.scheduledDate}_${openTime}`,
        studentTitle: `Attendance Open Now: ${classTitle}`,
        studentBody: isOnline
          ? `Online attendance is now open until ${closeLabel}. Enter the 12-character code shared by your instructor.`
          : `Physical check-in is now open until ${closeLabel} at ${venueSummary}. Move within the classroom circle to submit.`,
        studentRoute: '/student/classes',
        teacherTitle: `Attendance Open Now: ${classTitle}`,
        teacherBody: isOnline
          ? `Online attendance check-in is open until ${closeLabel}. Share an attendance code with students.`
          : `Physical attendance check-in is open until ${closeLabel} at ${venueSummary}.`,
        teacherRoute: '/teacher/attendance',
        skipRecordedAttendees: true,
        sortEpochMs:
          windowInfo.opensAtMs + (opensAtSameTimeAsClassStart ? 1000 : 0),
        createdAtOffsetMs: opensAtSameTimeAsClassStart ? 1000 : 0,
      });
    }

    if (
      minsToClose > 0.25 &&
      minsToClose <= 5.5 &&
      nowMs - windowInfo.opensAtMs >= 2 * 60_000
    ) {
      const minsLeft = Math.max(1, Math.round(minsToClose));
      const timeLabel =
        minsLeft >= 5
          ? '5 Minutes Left for Attendance'
          : `${minsLeft} Minute${minsLeft === 1 ? '' : 's'} Left for Attendance`;

      triggers.push({
        kind: 'attendance_closing_5m',
        category: 'attendance',
        essential: true,
        pushOnly: false,
        dedupeKey: `rem_att_close_5m_${cls.id}_${cls.scheduledDate}_${closeTime}`,
        studentTitle: `${timeLabel}: ${classTitle}`,
        studentBody: `Attendance closes at ${closeLabel}. Submit now before absent records are finalized.`,
        studentRoute: '/student/classes',
        teacherTitle: `${timeLabel}: ${classTitle}`,
        teacherBody: `Student attendance check-in closes at ${closeLabel}.`,
        teacherRoute: '/teacher/attendance',
        skipRecordedAttendees: true,
        sortEpochMs: windowInfo.closesAtMs,
        createdAtOffsetMs: 0,
      });
    }
  }

  return triggers;
}

export async function processScheduledClassReminders(
  nowMs: number = Date.now(),
  preloadedClasses?: Array<CachedDoc>
): Promise<{
  classesEvaluated: number;
  remindersSent: number;
}> {
  const services = getGlobalStorageServices();
  if (!services) {
    return { classesEvaluated: 0, remindersSent: 0 };
  }

  const { primary, globalDb, supporterRtdb } = services;
  const classDocs =
    preloadedClasses ?? (await getCachedClasses(globalDb, false, supporterRtdb));
  if (classDocs.length === 0) {
    return { classesEvaluated: 0, remindersSent: 0 };
  }

  const activeCandidates: Array<{
    cls: ReminderClassInput;
    triggers: EvaluatedReminderTrigger[];
  }> = [];

  for (const docItem of classDocs) {
    const raw = docItem.data as Omit<ReminderClassInput, 'id'>;
    const cls: ReminderClassInput = { ...raw, id: docItem.id };
    const triggers = evaluateClassReminderWindows(cls, nowMs).filter(
      (trigger) =>
        !hasSentReminderKey(trigger.dedupeKey) ||
        (Boolean(trigger.teacherTitle) &&
          !hasSentReminderKey(`${trigger.dedupeKey}_teacher`))
    );
    if (triggers.length > 0) {
      activeCandidates.push({ cls, triggers });
    }
  }

  if (activeCandidates.length === 0) {
    return { classesEvaluated: classDocs.length, remindersSent: 0 };
  }

  const [studentsRes, teachersRes] = await Promise.allSettled([
    getCachedApprovedStudents(primary.db),
    getCachedActiveTeachers(primary.db),
  ]);

  const approvedDocs =
    studentsRes.status === 'fulfilled' ? studentsRes.value : [];
  const teacherDocs =
    teachersRes.status === 'fulfilled' ? teachersRes.value : [];

  const approvedStudents = approvedDocs.map((docItem) => ({
    uid: docItem.id,
    ...(docItem.data as {
      trackId?: string;
      academic?: { programmeId?: string };
      accountStatus?: string;
      reviewedAt?: string;
      createdAt?: string;
    }),
  }));

  const teacherUids = teacherDocs.map((docItem) => docItem.id);
  let remindersSent = 0;

  for (const { cls, triggers } of activeCandidates) {
    let recordedStudentUids: Set<string> | null = null;

    if (triggers.some((trigger) => trigger.skipRecordedAttendees)) {
      try {
        recordedStudentUids = await getRecordedStudentUidsForClass(
          primary.db,
          cls.id
        );
      } catch {
        recordedStudentUids = new Set<string>();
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

    let dispatchedClassStartForClass = false;

    for (const trigger of triggers) {
      // Guarantee Class Starting Now arrives strictly before Attendance Open Now when both fire together
      if (
        trigger.kind === 'attendance_window_open' &&
        dispatchedClassStartForClass
      ) {
        await new Promise((resolve) => setTimeout(resolve, 700));
      }

      const triggerNowIso = new Date(
        nowMs + trigger.createdAtOffsetMs
      ).toISOString();

      let deliveredAnyForTrigger = false;

      if (!hasSentReminderKey(trigger.dedupeKey)) {
        const studentRecipientUids = eligibleStudents
          .filter((student) =>
            trigger.skipRecordedAttendees && recordedStudentUids
              ? !recordedStudentUids.has(student.uid)
              : true
          )
          .map((student) => student.uid);

        if (studentRecipientUids.length > 0) {
          const res = await deliverNotificationsToUsers({
            db: globalDb,
            identityDb: primary.db,
            rtdb: primary.rtdb,
            messaging: primary.messaging,
            recipientUids: studentRecipientUids,
            title: trigger.studentTitle,
            body: trigger.studentBody,
            category: trigger.category,
            eventType: trigger.kind,
            actionRoute: trigger.studentRoute,
            classId: cls.id,
            dedupeKey: trigger.dedupeKey,
            essential: trigger.essential,
            pushOnly: trigger.pushOnly,
            now: triggerNowIso,
            sortEpochMs: trigger.sortEpochMs,
          });
          const count = Math.max(res.notificationsCreated, res.pushSent);
          remindersSent += count;
          if (count > 0) deliveredAnyForTrigger = true;
        }
        if (studentsRes.status === 'fulfilled') {
          markSentReminderKey(trigger.dedupeKey);
        }
      }

      const teacherDedupeKey = `${trigger.dedupeKey}_teacher`;
      if (
        trigger.teacherTitle &&
        trigger.teacherBody &&
        teacherUids.length > 0 &&
        !hasSentReminderKey(teacherDedupeKey)
      ) {
        const res = await deliverNotificationsToUsers({
          db: globalDb,
          identityDb: primary.db,
          rtdb: primary.rtdb,
          messaging: primary.messaging,
          recipientUids: teacherUids,
          title: trigger.teacherTitle,
          body: trigger.teacherBody,
          category: trigger.category,
          eventType: `${trigger.kind}_teacher`,
          actionRoute: trigger.teacherRoute || '/teacher/classes',
          classId: cls.id,
          dedupeKey: teacherDedupeKey,
          essential: trigger.essential,
          pushOnly: trigger.pushOnly,
          now: triggerNowIso,
          sortEpochMs: trigger.sortEpochMs,
        });
        const count = Math.max(res.notificationsCreated, res.pushSent);
        remindersSent += count;
        if (count > 0) deliveredAnyForTrigger = true;
        markSentReminderKey(teacherDedupeKey);
      }

      if (trigger.kind === 'class_start_0m' && deliveredAnyForTrigger) {
        dispatchedClassStartForClass = true;
      }
    }
  }

  return {
    classesEvaluated: classDocs.length,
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
    const services = getGlobalStorageServices();
    if (!services) {
      return {
        skipped: false,
        finalizedClasses: 0,
        absentRecordsCreated: 0,
        classesEvaluated: 0,
        remindersSent: 0,
      };
    }

    const { globalDb, supporterRtdb } = services;
    const sharedClasses = await getCachedClasses(globalDb, false, supporterRtdb);
    const absenceRes = await finalizeClosedClassAbsences(sharedClasses);
    const refreshedClasses =
      absenceRes.finalizedClasses > 0
        ? await getCachedClasses(globalDb, true, supporterRtdb)
        : sharedClasses;
    const reminderRes = await processScheduledClassReminders(
      Date.now(),
      refreshedClasses
    );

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
