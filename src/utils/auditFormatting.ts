import type { AuditLogRecord, StudentProfile } from '../types/programme';

export function formatTeacherDateTime(isoString?: string): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatAuditActionLabel(action: string): string {
  switch (action) {
    case 'STUDENT_APPLICATION_SUBMITTED':
      return 'Application Submitted';
    case 'APPLICATION_APPROVE':
      return 'Student Application Approved';
    case 'APPLICATION_REJECT':
      return 'Student Application Rejected';
    case 'APPLICATION_REVERSE_REJECTION':
      return 'Application Rejection Reversed';
    case 'APPLICATION_SUSPEND':
      return 'Student Account Suspended';
    case 'APPLICATION_RESTORE':
      return 'Student Account Restored';
    case 'STUDENT_ACCOUNT_DELETED':
      return 'Student Account Deleted';
    case 'STUDENT_PROFILE_UPDATED':
      return 'Student Profile Updated';
    case 'REGISTRATION_OPENED':
      return 'Student Registration Opened';
    case 'REGISTRATION_CLOSED':
      return 'Student Registration Closed';
    case 'TEACHER_ACCOUNT_PROVISIONED':
      return 'Teacher Admin Added';
    case 'TEACHER_SIGNUP_ENABLED':
      return 'Teacher Sign-up Enabled';
    case 'TEACHER_SIGNUP_DISABLED':
      return 'Teacher Sign-up Disabled';
    case 'PROGRAMME_PREFERENCES_UPDATED':
      return 'Programme Settings Updated';
    case 'CLASS_CREATED':
      return 'Class Created';
    case 'CLASS_UPDATED':
      return 'Class Details Updated';
    case 'CLASS_RESCHEDULED':
      return 'Class Rescheduled';
    case 'CLASS_CANCELLED':
      return 'Class Cancelled';
    case 'ATTENDANCE_EXCUSED_CORRECTION':
      return 'Attendance Marked Excused';
    case 'ONLINE_ATTENDANCE_CODE_GENERATED':
      return 'Online Attendance Code Generated';
    case 'ONLINE_ATTENDANCE_CODE_REVOKED':
      return 'Online Attendance Code Revoked';
    case 'AUTO_ABSENT_FINALIZED':
      return 'Class Absences Finalized';
    case 'ANNOUNCEMENT_CREATED':
      return 'Announcement Drafted';
    case 'ANNOUNCEMENT_UPDATED':
      return 'Announcement Updated';
    case 'ANNOUNCEMENT_PUBLISHED':
      return 'Announcement Published';
    case 'ANNOUNCEMENT_UNPUBLISHED':
      return 'Announcement Moved to Draft';
    case 'ANNOUNCEMENT_PINNED':
      return 'Announcement Pinned';
    case 'ANNOUNCEMENT_UNPINNED':
      return 'Announcement Unpinned';
    case 'ANNOUNCEMENT_DELETED':
      return 'Announcement Deleted';
    default:
      return action
        .toLowerCase()
        .split('_')
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');
  }
}

export function describeAuditTarget(
  log: AuditLogRecord,
  profileLookup?: Map<string, StudentProfile>
): string {
  const matchedProfile =
    log.targetStudentUid && profileLookup
      ? profileLookup.get(log.targetStudentUid)
      : undefined;

  const subject = matchedProfile
    ? matchedProfile.fullName
    : log.targetLabel || log.targetEmail || '';

  const parts: string[] = [];
  if (subject) {
    parts.push(
      log.studentId ? `${subject} (${log.studentId})` : subject
    );
  } else if (log.studentId) {
    parts.push(log.studentId);
  }

  if (log.previousStatus && log.newStatus) {
    parts.push(`${log.previousStatus} → ${log.newStatus}`);
  } else if (log.reason) {
    parts.push(log.reason);
  }

  return parts.join(' · ') || log.actorEmail;
}
