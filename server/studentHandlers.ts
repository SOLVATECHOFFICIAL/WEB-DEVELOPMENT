import {
  getAdminConfigurationMessage,
  getGlobalStorageServices,
} from './firebaseAdmin.js';
import {
  prependCachedAuditLog,
  signalLiveDashboardField,
  upsertCachedStudentProfile,
} from './firestoreCache.js';
import { HttpRouteError } from './registrationHandlers.js';
import { verifyTeacherFromIdToken } from './teacherAuth.js';

export interface UpdateStudentProfilePayload {
  firstName: string;
  middleName?: string;
  surname: string;
  whatsappNumber: string;
}

function sanitizeText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isValidWhatsApp(phone: string): boolean {
  const digits = phone.replace(/[^\d]/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

export async function handleUpdateStudentPersonalProfile(
  idToken: string,
  payload: UpdateStudentProfilePayload
): Promise<{
  uid: string;
  firstName: string;
  middleName: string;
  surname: string;
  fullName: string;
  whatsappNumber: string;
  updatedAt: string;
}> {
  const services = getGlobalStorageServices();
  if (!services) {
    throw new HttpRouteError(
      503,
      'ADMIN_NOT_CONFIGURED',
      getAdminConfigurationMessage()
    );
  }
  const { primary: admin, globalDb } = services;

  const decoded = await admin.auth.verifyIdToken(idToken);
  if (!decoded.uid || !decoded.email || decoded.email_verified !== true) {
    throw new HttpRouteError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Your email address must be verified before editing your profile.'
    );
  }

  const teacherCheck = await verifyTeacherFromIdToken(idToken);
  if (teacherCheck.authorized) {
    throw new HttpRouteError(
      403,
      'INVALID_ROLE',
      'Teacher Admin accounts cannot update student profile records here.'
    );
  }

  const firstName = sanitizeText(payload.firstName);
  const middleName = sanitizeText(payload.middleName);
  const surname = sanitizeText(payload.surname);
  const whatsappNumber = sanitizeText(payload.whatsappNumber);

  if (!firstName || firstName.length > 60) {
    throw new HttpRouteError(
      400,
      'VALIDATION_ERROR',
      'Enter a valid first name (1 to 60 characters).'
    );
  }

  if (middleName.length > 60) {
    throw new HttpRouteError(
      400,
      'VALIDATION_ERROR',
      'Middle name must be 60 characters or fewer.'
    );
  }

  if (!surname || surname.length > 60) {
    throw new HttpRouteError(
      400,
      'VALIDATION_ERROR',
      'Enter a valid surname (1 to 60 characters).'
    );
  }

  if (!isValidWhatsApp(whatsappNumber)) {
    throw new HttpRouteError(
      400,
      'VALIDATION_ERROR',
      'Enter a valid WhatsApp phone number (10 to 15 digits).'
    );
  }

  const fullName = [firstName, middleName, surname].filter(Boolean).join(' ');
  const now = new Date().toISOString();

  await admin.db.runTransaction(async (tx) => {
    const studentRef = admin.db.collection('studentProfiles').doc(decoded.uid);
    const userRef = admin.db.collection('users').doc(decoded.uid);
    const appRef = admin.db.collection('applications').doc(decoded.uid);

    const [studentSnap, userSnap, appSnap] = await Promise.all([
      tx.get(studentRef),
      tx.get(userRef),
      tx.get(appRef),
    ]);

    if (!studentSnap.exists) {
      throw new HttpRouteError(
        404,
        'STUDENT_NOT_FOUND',
        'Student profile was not found.'
      );
    }

    const currentStatus = studentSnap.data()?.accountStatus;
    if (currentStatus !== 'APPROVED') {
      throw new HttpRouteError(
        403,
        'STUDENT_NOT_APPROVED',
        'Only verified, approved, and active students can update their profile.'
      );
    }

    tx.set(
      studentRef,
      {
        firstName,
        middleName,
        surname,
        fullName,
        whatsappNumber,
        updatedAt: now,
      },
      { merge: true }
    );

    if (userSnap.exists) {
      tx.set(
        userRef,
        {
          displayName: fullName,
          updatedAt: now,
        },
        { merge: true }
      );
    }

    if (appSnap.exists) {
      tx.set(
        appRef,
        {
          firstName,
          middleName,
          surname,
          fullName,
          whatsappNumber,
          updatedAt: now,
        },
        { merge: true }
      );
    }
  });

  const auditRef = globalDb.collection('auditLogs').doc();
  const auditEntry: Record<string, unknown> = {
    id: auditRef.id,
    action: 'STUDENT_PROFILE_UPDATED',
    actorUid: decoded.uid,
    actorEmail: decoded.email!.trim().toLowerCase(),
    targetStudentUid: decoded.uid,
    timestamp: now,
  };
  await auditRef.set(auditEntry).catch(() => undefined);
  prependCachedAuditLog(auditRef.id, auditEntry);
  upsertCachedStudentProfile(
    decoded.uid,
    {
      firstName,
      middleName,
      surname,
      fullName,
      whatsappNumber,
      updatedAt: now,
    },
    true
  );
  signalLiveDashboardField(admin.rtdb, { studentsUpdatedAt: Date.now() });

  try {
    await admin.auth.updateUser(decoded.uid, { displayName: fullName });
  } catch {
    // Non-fatal if displayName sync fails
  }

  return {
    uid: decoded.uid,
    firstName,
    middleName,
    surname,
    fullName,
    whatsappNumber,
    updatedAt: now,
  };
}
