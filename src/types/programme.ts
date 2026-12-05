import type { CatalogueProgrammeMetadata } from '../../shared/academicCatalogue';

export type UserRole = 'STUDENT' | 'TEACHER_ADMIN';

export type StudentAccountStatus =
  | 'EMAIL_VERIFICATION_PENDING'
  | 'AWAITING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'SUSPENDED';

export type AttendanceStatus = 'present' | 'absent';

export type ClassSessionStatus =
  | 'scheduled'
  | 'live'
  | 'rescheduled'
  | 'completed'
  | 'cancelled';

export interface UserAccountRecord {
  uid: string;
  email: string;
  normalizedEmail?: string;
  displayName: string;
  role: UserRole;
  accountStatus?: StudentAccountStatus;
  studentId?: string;
  emailVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TeacherProfile {
  uid: string;
  email: string;
  displayName: string;
  role: 'TEACHER_ADMIN';
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudentAcademicPlacement {
  collegeId: string;
  collegeCode: string;
  collegeName: string;
  departmentId: string;
  departmentName: string;
  programmeId: string;
  programmeName: string;
  qualificationType: string;
  placementMetadata?: CatalogueProgrammeMetadata;
}

export interface StudentProfile {
  uid: string;
  firstName: string;
  middleName?: string;
  surname: string;
  fullName: string;
  whatsappNumber: string;
  email: string;
  normalizedEmail: string;
  academic?: StudentAcademicPlacement;
  accountStatus: StudentAccountStatus;
  studentId?: string;
  statusReason?: string;
  reviewedByUid?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationRecord {
  id: string;
  studentUid: string;
  firstName: string;
  middleName?: string;
  surname: string;
  fullName: string;
  whatsappNumber: string;
  email: string;
  normalizedEmail: string;
  academic: StudentAcademicPlacement;
  status: StudentAccountStatus;
  studentId?: string;
  reviewedByUid?: string;
  reviewNotes?: string;
  submittedAt: string;
  reviewedAt?: string;
  updatedAt?: string;
}

export interface AuditLogRecord {
  id: string;
  action: string;
  actorUid: string;
  actorEmail: string;
  targetStudentUid?: string;
  targetLabel?: string;
  targetEmail?: string;
  previousStatus?: string;
  newStatus?: string;
  studentId?: string;
  reason?: string;
  previousState?: boolean;
  newState?: boolean;
  timestamp: string;
}

export interface ClassRecord {
  id: string;
  title: string;
  subName?: string;
  description?: string;
  trackId?: string;
  instructorUid: string;
  instructorName: string;
  timezone?: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  attendanceType?: 'physical' | 'online';
  deliveryMode?: 'in_person' | 'virtual' | 'hybrid';
  attendanceOpensAt?: string;
  attendanceClosesAt?: string;
  attendanceRadiusMeters?: number;
  location?: string;
  locationAddress?: string;
  latitude?: number;
  longitude?: number;
  locationAccuracyMeters?: number;
  locationConfirmedAt?: string;
  meetingPlatform?: 'whatsapp';
  meetingLink?: string;
  whatsappInstructions?: string;
  locationOrLink?: string;
  status: ClassSessionStatus;
  held?: boolean;
  cancelledAt?: string;
  cancelledByUid?: string;
  cancelledReason?: string;
  rescheduledAt?: string;
  rescheduleReason?: string;
  absencesFinalizedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceRecord {
  id: string;
  classId: string;
  classTitle?: string;
  classDate?: string;
  sessionId?: string;
  studentUid: string;
  studentName: string;
  studentId?: string;
  status: AttendanceStatus;
  attendanceType?: 'physical' | 'online';
  verificationMethod?: 'gps' | 'online_code' | 'auto_absent' | 'teacher_excused';
  distanceMeters?: number;
  accuracyMeters?: number;
  permittedRadiusMeters?: number;
  codeId?: string;
  excusedCorrection?: boolean;
  correctionReason?: string;
  originalStatus?: AttendanceStatus;
  markedAt: string;
  markedBy: 'student_checkin' | 'teacher';
  teacherUid?: string;
  correctedByUid?: string;
  correctedByEmail?: string;
  correctedAt?: string;
}

export type OnlineCodeStatus = 'active' | 'revoked' | 'exhausted';

export interface OnlineAttendanceCodeRecord {
  id: string;
  classId: string;
  classTitle: string;
  codeMask: string;
  isUnlimited: boolean;
  maxUses: number | null;
  usedCount: number;
  status: OnlineCodeStatus;
  revoked: boolean;
  revokedReason?: string;
  revokedAt?: string;
  revokedByUid?: string;
  revokedByName?: string;
  createdByUid: string;
  createdByName: string;
  createdAt: string;
  expiresAt: string;
  expiresAtMs: number;
  lastUsedAt?: string;
}

export type AnnouncementCategory =
  | 'general'
  | 'schedule'
  | 'attendance'
  | 'programme';

export interface AnnouncementRecord {
  id: string;
  title: string;
  body: string;
  category?: AnnouncementCategory;
  audience: 'all' | 'approved_students' | 'track';
  trackId?: string;
  priority: 'normal' | 'important';
  pinned?: boolean;
  pinnedAt?: string;
  pinnedByUid?: string;
  authorUid: string;
  authorName: string;
  published: boolean;
  publishedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  title: string;
  body: string;
  category: 'application' | 'attendance' | 'class' | 'announcement' | 'system';
  read: boolean;
  readAt?: string;
  actionRoute?: string;
  classId?: string;
  announcementId?: string;
  eventType?: string;
  dedupeKey?: string;
  essential?: boolean;
  createdAt: string;
}

export interface NotificationPreferencesRecord {
  userId: string;
  announcements: boolean;
  classes: boolean;
  attendance: boolean;
  pushEnabled: boolean;
  essentialAccountAlerts: true;
  updatedAt: string;
}

export interface ApplicationSettings {
  id: string;
  programmeName: string;
  registrationOpen: boolean;
  maintenanceMode?: boolean;
  maintenanceUpdatedAt?: string;
  maintenanceUpdatedByUid?: string;
  maintenanceUpdatedByEmail?: string;
  teacherSignupEnabled?: boolean;
  teacherSeatsFull?: boolean;
  defaultAttendanceType?: 'physical' | 'online';
  physicalLocationName?: string;
  physicalLocationAddress?: string;
  physicalLatitude?: number;
  physicalLongitude?: number;
  physicalLocationAccuracyMeters?: number;
  physicalLocationConfirmedAt?: string;
  physicalLocationConfirmedByUid?: string;
  defaultAttendanceRadiusMeters?: number;
  defaultAttendanceWindowMinutes?: number;
  supportContactEmail?: string;
  updatedAt: string;
  updatedByUid?: string;
}

export interface LiveClassState {
  classId: string;
  title: string;
  trackId: string;
  instructorName: string;
  status: 'starting' | 'active' | 'paused' | 'ended';
  updatedAt: number;
}

export interface ActiveAttendanceSession {
  sessionId: string;
  classId: string;
  classTitle: string;
  openedByUid: string;
  openedAt: number;
  expiresAt: number;
  isOpen: boolean;
  checkInCodeRequired: boolean;
}

export interface LiveDashboardSnapshot {
  activeSessionCount: number;
  liveClassId: string | null;
  lastUpdatedAt: number;
}
