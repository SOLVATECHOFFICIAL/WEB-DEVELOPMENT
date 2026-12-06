import { findProgrammePlacement } from '../shared/academicCatalogue.js';
import {
  getAdminConfigurationMessage,
  getAdminServices,
  getGlobalStorageServices,
} from './firebaseAdmin.js';
import {
  getCachedProgrammeSettings,
  prependCachedAuditLog,
  signalLiveDashboardField,
  upsertCachedProgrammeSettings,
  upsertCachedStudentProfile,
} from './firestoreCache.js';
import {
  deliverNotificationsToActiveTeachers,
  deliverNotificationsToUsers,
} from './notificationService.js';
import {
  getResolvedServerFirestoreDatabaseId,
  getResolvedServerProjectId,
} from './repoServerConfig.js';
import { verifyTeacherFromIdToken } from './teacherAuth.js';

export class HttpRouteError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function requireGlobalServices() {
  const services = getGlobalStorageServices();
  if (!services) {
    throw new HttpRouteError(
      503,
      'ADMIN_NOT_CONFIGURED',
      getAdminConfigurationMessage()
    );
  }
  return services;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function sanitizeText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isValidWhatsApp(phone: string): boolean {
  const digits = phone.replace(/[^\d]/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

export async function handleGetRegistrationStatus(): Promise<{
  registrationOpen: boolean;
  adminConfigured: boolean;
}> {
  const admin = getAdminServices();
  if (admin) {
    const settings = await getCachedProgrammeSettings(admin.db);
    const registrationOpen = settings.exists
      ? settings.data?.registrationOpen !== false
      : true;
    return { registrationOpen, adminConfigured: true };
  }

  const projectId = getResolvedServerProjectId();
  if (projectId) {
    try {
      const databaseId = getResolvedServerFirestoreDatabaseId();
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(databaseId)}/documents/applicationSettings/programme`;
      const res = await fetch(url);
    if (res.ok) {
      const data = (await res.json()) as {
        fields?: { registrationOpen?: { booleanValue?: boolean } };
      };
      const isOpen = data.fields?.registrationOpen?.booleanValue;
      return {
        registrationOpen: typeof isOpen === 'boolean' ? isOpen : true,
        adminConfigured: false,
      };
    }
    } catch {
      // Default open indicator when document is absent before setup
    }
  }

  return { registrationOpen: true, adminConfigured: false };
}

export async function handleGetMaintenanceStatus(): Promise<{
  maintenanceMode: boolean;
  updatedAt?: string;
  adminConfigured: boolean;
}> {
  const admin = getAdminServices();
  if (admin) {
    const settings = await getCachedProgrammeSettings(admin.db);
    const data = settings.exists ? settings.data : undefined;
    return {
      maintenanceMode: data?.maintenanceMode === true,
      updatedAt:
        typeof data?.maintenanceUpdatedAt === 'string'
          ? data.maintenanceUpdatedAt
          : undefined,
      adminConfigured: true,
    };
  }

  const projectId = getResolvedServerProjectId();
  if (projectId) {
    try {
      const databaseId = getResolvedServerFirestoreDatabaseId();
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(databaseId)}/documents/applicationSettings/programme`;
      const res = await fetch(url);
      if (res.ok) {
        const data = (await res.json()) as {
          fields?: {
            maintenanceMode?: { booleanValue?: boolean };
            maintenanceUpdatedAt?: { stringValue?: string };
          };
        };
        return {
          maintenanceMode: data.fields?.maintenanceMode?.booleanValue === true,
          updatedAt: data.fields?.maintenanceUpdatedAt?.stringValue,
          adminConfigured: false,
        };
      }
    } catch {
      // Fallback when document does not yet exist
    }
  }

  return { maintenanceMode: false, adminConfigured: false };
}

export async function assertSiteNotInMaintenance(): Promise<void> {
  const admin = getAdminServices();
  if (!admin) return;
  const settings = await getCachedProgrammeSettings(admin.db);
  if (settings.exists && settings.data?.maintenanceMode === true) {
    throw new HttpRouteError(
      503,
      'SITE_MAINTENANCE',
      'Scheduled system maintenance is currently underway. Please try again shortly.'
    );
  }
}

export interface SubmitRegistrationPayload {
  firstName: string;
  middleName?: string;
  surname: string;
  whatsappNumber: string;
  email: string;
  collegeId: string;
  departmentId: string;
  programmeId: string;
}

export async function handleSubmitRegistration(
  idToken: string,
  payload: SubmitRegistrationPayload
): Promise<{
  uid: string;
  accountStatus: string;
}> {
  const { primary, globalDb } = requireGlobalServices();
  const { auth, db, rtdb, messaging } = primary;
  const decoded = await auth.verifyIdToken(idToken);
  const uid = decoded.uid;
  const tokenEmail = normalizeEmail(decoded.email || '');

  if (!tokenEmail) {
    throw new HttpRouteError(
      400,
      'INVALID_AUTH_EMAIL',
      'Authenticated account does not have an email address.'
    );
  }

  // Prevent authorized teachers from registering as student participants
  const teacherCheck = await verifyTeacherFromIdToken(idToken);
  if (teacherCheck.authorized) {
    throw new HttpRouteError(
      403,
      'TEACHER_CANNOT_REGISTER_STUDENT',
      'Authorized Teacher Admin accounts cannot register as student participants.'
    );
  }

  const firstName = sanitizeText(payload.firstName);
  const middleName = sanitizeText(payload.middleName);
  const surname = sanitizeText(payload.surname);
  const whatsappNumber = sanitizeText(payload.whatsappNumber);
  const submittedEmail = normalizeEmail(sanitizeText(payload.email));
  const collegeId = sanitizeText(payload.collegeId);
  const departmentId = sanitizeText(payload.departmentId);
  const programmeId = sanitizeText(payload.programmeId);

  if (!firstName || !surname) {
    throw new HttpRouteError(
      400,
      'VALIDATION_ERROR',
      'First name and surname are required.'
    );
  }

  if (!isValidWhatsApp(whatsappNumber)) {
    throw new HttpRouteError(
      400,
      'VALIDATION_ERROR',
      'Enter a valid WhatsApp phone number (10 to 15 digits).'
    );
  }

  if (submittedEmail !== tokenEmail) {
    throw new HttpRouteError(
      403,
      'EMAIL_MISMATCH',
      'Submitted email must match the authenticated account email.'
    );
  }

  const placement = findProgrammePlacement(collegeId, departmentId, programmeId);
  if (!placement) {
    throw new HttpRouteError(
      400,
      'INVALID_CATALOGUE_SELECTION',
      'Select a valid college, department, and programme from the academic catalogue.'
    );
  }

  const fullName = [firstName, middleName, surname].filter(Boolean).join(' ');
  const now = new Date().toISOString();
  const initialStatus = decoded.email_verified
    ? 'AWAITING_APPROVAL'
    : 'EMAIL_VERIFICATION_PENDING';

  const studentPayload = await db.runTransaction(async (tx) => {
    const settingsRef = db.collection('applicationSettings').doc('programme');
    const settingsSnap = await tx.get(settingsRef);
    if (settingsSnap.exists && settingsSnap.data()?.maintenanceMode === true) {
      throw new HttpRouteError(
        503,
        'SITE_MAINTENANCE',
        'Scheduled system maintenance is currently underway. Please try again shortly.'
      );
    }
    if (settingsSnap.exists && settingsSnap.data()?.registrationOpen === false) {
      throw new HttpRouteError(
        403,
        'REGISTRATION_CLOSED',
        'The student registration form has been closed.'
      );
    }

    const duplicateQuery = db
      .collection('studentProfiles')
      .where('normalizedEmail', '==', tokenEmail)
      .limit(2);
    const duplicateSnap = await tx.get(duplicateQuery);
    const conflictingDoc = duplicateSnap.docs.find((docSnap) => docSnap.id !== uid);
    if (conflictingDoc) {
      throw new HttpRouteError(
        409,
        'DUPLICATE_EMAIL',
        'A student application with this email address already exists.'
      );
    }

    const userRef = db.collection('users').doc(uid);
    const studentRef = db.collection('studentProfiles').doc(uid);
    const applicationRef = db.collection('applications').doc(uid);
    const existingStudent = await tx.get(studentRef);

    if (existingStudent.exists) {
      const existingStatus = existingStudent.data()?.accountStatus;
      if (
        existingStatus === 'APPROVED' ||
        existingStatus === 'REJECTED' ||
        existingStatus === 'SUSPENDED'
      ) {
        throw new HttpRouteError(
          409,
          'APPLICATION_LOCKED',
          'An application record already exists for this account.'
        );
      }
    }

    const academicPayload = {
      collegeId: placement.college.id,
      collegeCode: placement.college.code,
      collegeName: placement.college.name,
      departmentId: placement.department.id,
      departmentName: placement.department.name,
      programmeId: placement.programme.id,
      programmeName: placement.programme.name,
      qualificationType: placement.programme.qualificationType,
      ...(placement.programme.metadata
        ? { placementMetadata: placement.programme.metadata }
        : {}),
    };

    const createdAtValue = existingStudent.exists
      ? existingStudent.data()?.createdAt || now
      : now;

    tx.set(
      userRef,
      {
        uid,
        email: tokenEmail,
        normalizedEmail: tokenEmail,
        displayName: fullName,
        role: 'STUDENT',
        accountStatus: initialStatus,
        emailVerified: Boolean(decoded.email_verified),
        createdAt: createdAtValue,
        updatedAt: now,
      },
      { merge: true }
    );

    const nextStudentProfile: Record<string, unknown> = {
      uid,
      firstName,
      middleName,
      surname,
      fullName,
      whatsappNumber,
      email: tokenEmail,
      normalizedEmail: tokenEmail,
      academic: academicPayload,
      accountStatus: initialStatus,
      createdAt: createdAtValue,
      updatedAt: now,
    };

    tx.set(studentRef, nextStudentProfile);

    tx.set(applicationRef, {
      id: uid,
      studentUid: uid,
      firstName,
      middleName,
      surname,
      fullName,
      whatsappNumber,
      email: tokenEmail,
      normalizedEmail: tokenEmail,
      academic: academicPayload,
      status: initialStatus,
      submittedAt: now,
      updatedAt: now,
    });

    return nextStudentProfile;
  });

  const auditRef = globalDb.collection('auditLogs').doc();
  const auditEntry: Record<string, unknown> = {
    id: auditRef.id,
    action: 'STUDENT_APPLICATION_SUBMITTED',
    actorUid: uid,
    actorEmail: tokenEmail,
    targetStudentUid: uid,
    newStatus: initialStatus,
    timestamp: now,
  };
  await auditRef.set(auditEntry).catch(() => undefined);
  prependCachedAuditLog(auditRef.id, auditEntry);
  upsertCachedStudentProfile(uid, studentPayload, false);
  void globalDb
    .collection('reports')
    .doc('institution_summary_v1')
    .delete()
    .catch(() => undefined);
  signalLiveDashboardField(rtdb, { studentsUpdatedAt: Date.now() });

  await deliverNotificationsToActiveTeachers({
    db: globalDb,
    identityDb: db,
    rtdb,
    messaging,
    title: `New Student Application: ${fullName}`,
    body: `${placement.programme.name} (${tokenEmail}). Status: ${
      initialStatus === 'AWAITING_APPROVAL'
        ? 'Awaiting Approval'
        : 'Email Verification Pending'
    }.`,
    category: 'application',
    eventType: 'student_application_submitted',
    actionRoute: '/teacher/participants',
    dedupeKey: `new_app_${uid}`,
    essential: true,
    now,
  });

  return { uid, accountStatus: initialStatus };
}

export type TeacherDecisionAction =
  | 'APPROVE'
  | 'REJECT'
  | 'REVERSE_REJECTION'
  | 'SUSPEND'
  | 'RESTORE';

export async function handleTeacherDecision(
  idToken: string,
  payload: {
    studentUid: string;
    action: TeacherDecisionAction;
    reason?: string;
  }
): Promise<{
  studentUid: string;
  accountStatus: string;
  studentId?: string;
}> {
  const teacher = await verifyTeacherFromIdToken(idToken);
  if (!teacher.authorized || teacher.role !== 'TEACHER_ADMIN') {
    throw new HttpRouteError(
      403,
      'UNAUTHORIZED_TEACHER',
      'Only authorized Teacher Admins can review applications or update student status.'
    );
  }

  const { primary, globalDb } = requireGlobalServices();
  const { db, rtdb, messaging } = primary;
  const studentUid = sanitizeText(payload.studentUid);
  const action = payload.action;
  const reason = sanitizeText(payload.reason);

  if (!studentUid) {
    throw new HttpRouteError(400, 'VALIDATION_ERROR', 'Missing student UID.');
  }

  if (
    (action === 'REJECT' ||
      action === 'REVERSE_REJECTION' ||
      action === 'SUSPEND') &&
    reason.length < 3
  ) {
    throw new HttpRouteError(
      400,
      'REASON_REQUIRED',
      'Provide a clear administrative reason for this action.'
    );
  }

  const now = new Date().toISOString();

  const result = await db.runTransaction(async (tx) => {
    const studentRef = db.collection('studentProfiles').doc(studentUid);
    const userRef = db.collection('users').doc(studentUid);
    const applicationRef = db.collection('applications').doc(studentUid);
    const counterRef = db.collection('systemCounters').doc('studentId');

    const [studentSnap, userSnap, appSnap, counterSnap] = await Promise.all([
      tx.get(studentRef),
      tx.get(userRef),
      tx.get(applicationRef),
      tx.get(counterRef),
    ]);

    if (!studentSnap.exists) {
      throw new HttpRouteError(
        404,
        'STUDENT_NOT_FOUND',
        'Student profile record was not found.'
      );
    }

    if (userSnap.exists && userSnap.data()?.role === 'TEACHER_ADMIN') {
      throw new HttpRouteError(
        400,
        'INVALID_TARGET',
        'Teacher accounts cannot be modified through student participant actions.'
      );
    }

    const studentData = studentSnap.data()!;
    const currentStatus = studentData.accountStatus as string;
    const existingStudentId =
      typeof studentData.studentId === 'string' && studentData.studentId.length > 0
        ? studentData.studentId
        : undefined;

    let nextStatus: string;
    let assignedStudentId = existingStudentId;

    switch (action) {
      case 'APPROVE': {
        if (currentStatus !== 'AWAITING_APPROVAL') {
          throw new HttpRouteError(
            409,
            'INVALID_TRANSITION',
            'Only applications awaiting approval after email verification can be approved directly.'
          );
        }
        nextStatus = 'APPROVED';
        if (!assignedStudentId) {
          const lastSequence = counterSnap.exists
            ? Number(counterSnap.data()?.lastSequence || 0)
            : 0;
          const nextSequence = lastSequence + 1;
          assignedStudentId = `WEBDEV-${String(nextSequence).padStart(5, '0')}`;

          tx.set(
            counterRef,
            {
              lastSequence: nextSequence,
              updatedAt: now,
            },
            { merge: true }
          );

          const allocationRef = db
            .collection('studentIdAllocations')
            .doc(assignedStudentId);
          tx.set(allocationRef, {
            studentId: assignedStudentId,
            sequenceNumber: nextSequence,
            studentUid,
            studentEmail: studentData.email,
            allocatedByUid: teacher.uid,
            allocatedByEmail: teacher.email,
            allocatedAt: now,
          });
        }
        break;
      }

      case 'REJECT': {
        if (currentStatus !== 'AWAITING_APPROVAL') {
          throw new HttpRouteError(
            409,
            'INVALID_TRANSITION',
            'Only applications awaiting approval can be rejected.'
          );
        }
        nextStatus = 'REJECTED';
        break;
      }

      case 'REVERSE_REJECTION': {
        if (currentStatus !== 'REJECTED') {
          throw new HttpRouteError(
            409,
            'INVALID_TRANSITION',
            'Only rejected applications can undergo rejection reversal.'
          );
        }
        nextStatus = 'AWAITING_APPROVAL';
        break;
      }

      case 'SUSPEND': {
        if (currentStatus !== 'APPROVED') {
          throw new HttpRouteError(
            409,
            'INVALID_TRANSITION',
            'Only approved student participants can be suspended.'
          );
        }
        nextStatus = 'SUSPENDED';
        break;
      }

      case 'RESTORE': {
        if (currentStatus !== 'SUSPENDED') {
          throw new HttpRouteError(
            409,
            'INVALID_TRANSITION',
            'Only suspended student accounts can be restored.'
          );
        }
        nextStatus = 'APPROVED';
        break;
      }

      default:
        throw new HttpRouteError(400, 'INVALID_ACTION', 'Unsupported action.');
    }

    const statusReasonValue =
      action === 'APPROVE' || action === 'RESTORE' ? '' : reason;

    const studentPatch: Record<string, unknown> = {
      accountStatus: nextStatus,
      ...(assignedStudentId ? { studentId: assignedStudentId } : {}),
      statusReason: statusReasonValue,
      reviewedByUid: teacher.uid,
      reviewedAt: now,
      updatedAt: now,
    };

    tx.set(studentRef, studentPatch, { merge: true });

    tx.set(
      userRef,
      {
        accountStatus: nextStatus,
        ...(assignedStudentId ? { studentId: assignedStudentId } : {}),
        updatedAt: now,
      },
      { merge: true }
    );

    if (appSnap.exists) {
      tx.set(
        applicationRef,
        {
          status: nextStatus,
          ...(assignedStudentId ? { studentId: assignedStudentId } : {}),
          reviewNotes: statusReasonValue,
          reviewedByUid: teacher.uid,
          reviewedAt: now,
          updatedAt: now,
        },
        { merge: true }
      );
    }

    return {
      studentUid,
      accountStatus: nextStatus,
      studentId: assignedStudentId,
      previousStatus: currentStatus,
      studentPatch,
    };
  });

  const auditRef = globalDb.collection('auditLogs').doc();
  const auditEntry: Record<string, unknown> = {
    id: auditRef.id,
    action: `APPLICATION_${action}`,
    actorUid: teacher.uid,
    actorEmail: teacher.email,
    targetStudentUid: studentUid,
    previousStatus: result.previousStatus,
    newStatus: result.accountStatus,
    ...(result.studentId ? { studentId: result.studentId } : {}),
    ...(reason ? { reason } : {}),
    timestamp: now,
  };
  await auditRef.set(auditEntry).catch(() => undefined);
  prependCachedAuditLog(auditRef.id, auditEntry);
  upsertCachedStudentProfile(studentUid, result.studentPatch, true);
  void globalDb
    .collection('reports')
    .doc('institution_summary_v1')
    .delete()
    .catch(() => undefined);
  signalLiveDashboardField(rtdb, { studentsUpdatedAt: Date.now() });

  const statusMessageMap: Record<
    TeacherDecisionAction,
    { title: string; body: string; route: string }
  > = {
    APPROVE: {
      title: 'Application Approved — Welcome to WEBDEV',
      body: result.studentId
        ? `Your WEBDEV account is now active. Assigned Student ID: ${result.studentId}.`
        : 'Your WEBDEV student application has been approved.',
      route: '/student',
    },
    REJECT: {
      title: 'Application Decision Update',
      body: reason
        ? `Your WEBDEV application was not approved. Reason: ${reason}`
        : 'Your WEBDEV application was not approved.',
      route: '/account-status',
    },
    REVERSE_REJECTION: {
      title: 'Application Returned to Review',
      body: 'An instructor reversed your previous rejection. Your application is awaiting approval.',
      route: '/account-status',
    },
    SUSPEND: {
      title: 'Account Access Suspended',
      body: reason
        ? `Your WEBDEV account has been suspended. Reason: ${reason}`
        : 'Your WEBDEV account has been suspended.',
      route: '/account-status',
    },
    RESTORE: {
      title: 'Account Access Restored',
      body: 'Your WEBDEV participant access has been restored.',
      route: '/student',
    },
  };

  const info = statusMessageMap[action];
  await deliverNotificationsToUsers({
    db: globalDb,
    identityDb: db,
    rtdb,
    messaging,
    recipientUids: [studentUid],
    title: info.title,
    body: info.body,
    category: 'application',
    eventType: `application_${action.toLowerCase()}`,
    actionRoute: info.route,
    dedupeKey: `app_decision_${action}_${studentUid}_${now}`,
    essential: true,
    now,
  });

  return {
    studentUid: result.studentUid,
    accountStatus: result.accountStatus,
    studentId: result.studentId,
  };
}

export async function handleUpdateRegistrationSetting(
  idToken: string,
  registrationOpen: boolean
): Promise<{ registrationOpen: boolean; updatedAt: string }> {
  const teacher = await verifyTeacherFromIdToken(idToken);
  if (!teacher.authorized || teacher.role !== 'TEACHER_ADMIN') {
    throw new HttpRouteError(
      403,
      'UNAUTHORIZED_TEACHER',
      'Only authorized Teacher Admins can modify programme registration settings.'
    );
  }

  const { primary, globalDb } = requireGlobalServices();
  const { db } = primary;
  const now = new Date().toISOString();

  const settingsPatch: Record<string, unknown> = {
    id: 'programme',
    programmeName: 'WEBDEV — Web Development Skill Acquisition Programme',
    registrationOpen: Boolean(registrationOpen),
    updatedAt: now,
    updatedByUid: teacher.uid,
  };

  const previousState = await db.runTransaction(async (tx) => {
    const settingsRef = db.collection('applicationSettings').doc('programme');
    const currentSnap = await tx.get(settingsRef);
    const prev = currentSnap.exists
      ? currentSnap.data()?.registrationOpen !== false
      : true;

    tx.set(settingsRef, settingsPatch, { merge: true });

    return prev;
  });

  const auditRef = globalDb.collection('auditLogs').doc();
  const auditEntry: Record<string, unknown> = {
    id: auditRef.id,
    action: registrationOpen ? 'REGISTRATION_OPENED' : 'REGISTRATION_CLOSED',
    actorUid: teacher.uid,
    actorEmail: teacher.email,
    previousState,
    newState: Boolean(registrationOpen),
    timestamp: now,
  };
  await auditRef.set(auditEntry).catch(() => undefined);
  prependCachedAuditLog(auditRef.id, auditEntry);
  upsertCachedProgrammeSettings(settingsPatch, true);
  signalLiveDashboardField(primary.rtdb, { settingsUpdatedAt: Date.now() });

  return {
    registrationOpen: Boolean(registrationOpen),
    updatedAt: now,
  };
}

export async function handleUpdateMaintenanceSetting(
  idToken: string,
  maintenanceMode: boolean
): Promise<{
  maintenanceMode: boolean;
  updatedAt: string;
  updatedByEmail: string;
}> {
  const teacher = await verifyTeacherFromIdToken(idToken);
  if (!teacher.authorized || teacher.role !== 'TEACHER_ADMIN') {
    throw new HttpRouteError(
      403,
      'UNAUTHORIZED_TEACHER',
      'Only authorized administrators may modify system maintenance settings.'
    );
  }

  const { primary, globalDb } = requireGlobalServices();
  const { db } = primary;
  const now = new Date().toISOString();
  const nextValue = Boolean(maintenanceMode);

  const settingsPatch: Record<string, unknown> = {
    id: 'programme',
    programmeName: 'WEBDEV — Web Development Skill Acquisition Programme',
    maintenanceMode: nextValue,
    maintenanceUpdatedAt: now,
    maintenanceUpdatedByUid: teacher.uid,
    maintenanceUpdatedByEmail: teacher.email,
    updatedAt: now,
    updatedByUid: teacher.uid,
  };

  const previousState = await db.runTransaction(async (tx) => {
    const settingsRef = db.collection('applicationSettings').doc('programme');
    const currentSnap = await tx.get(settingsRef);
    const prev = currentSnap.exists
      ? currentSnap.data()?.maintenanceMode === true
      : false;

    tx.set(settingsRef, settingsPatch, { merge: true });

    return prev;
  });

  const auditRef = globalDb.collection('auditLogs').doc();
  const auditEntry: Record<string, unknown> = {
    id: auditRef.id,
    action: nextValue ? 'MAINTENANCE_MODE_ENABLED' : 'MAINTENANCE_MODE_DISABLED',
    actorUid: teacher.uid,
    actorEmail: teacher.email,
    previousState,
    newState: nextValue,
    timestamp: now,
  };
  await auditRef.set(auditEntry).catch(() => undefined);
  prependCachedAuditLog(auditRef.id, auditEntry);
  upsertCachedProgrammeSettings(settingsPatch, true);
  signalLiveDashboardField(primary.rtdb, { settingsUpdatedAt: Date.now() });

  return {
    maintenanceMode: nextValue,
    updatedAt: now,
    updatedByEmail: teacher.email,
  };
}
