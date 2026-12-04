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
  description?: string;
  trackId?: string;
  instructorUid: string;
  instructorName: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  attendanceType?: 'physical' | 'online';
  deliveryMode?: 'in_person' | 'virtual' | 'hybrid';
  attendanceOpensAt?: string;
  attendanceClosesAt?: string;
  location?: string;
  meetingLink?: string;
  whatsappInstructions?: string;
  locationOrLink?: string;
  status: ClassSessionStatus;
  held?: boolean;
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
  status: AttendanceStatus;
  excusedCorrection?: boolean;
  correctionReason?: string;
  markedAt: string;
  markedBy: 'student_checkin' | 'teacher';
  teacherUid?: string;
  correctedAt?: string;
}

export interface AnnouncementRecord {
  id: string;
  title: string;
  body: string;
  audience: 'all' | 'approved_students' | 'track';
  trackId?: string;
  priority: 'normal' | 'important';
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
  actionRoute?: string;
  createdAt: string;
}

export interface ApplicationSettings {
  id: string;
  programmeName: string;
  registrationOpen: boolean;
  teacherSignupEnabled?: boolean;
  teacherSeatsFull?: boolean;
  defaultAttendanceType?: 'physical' | 'online';
  physicalLocationName?: string;
  physicalLocationAddress?: string;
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
