import { getAdminServices } from './firebaseAdmin.js';
import { HttpRouteError } from './registrationHandlers.js';
import {
  MAX_TEACHER_ACCOUNTS,
  isEmailAllowlisted,
  verifyFirebaseUserFromIdToken,
  verifyTeacherFromIdToken,
} from './teacherAuth.js';

const FIREBASE_PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID ||
  process.env.VITE_FIREBASE_PROJECT_ID ||
  'sap-webdevelopment';

function requireAdmin() {
  const admin = getAdminServices();
  if (!admin) {
    throw new HttpRouteError(
      503,
      'ADMIN_NOT_CONFIGURED',
      'This service is temporarily unavailable. Please try again later.'
    );
  }
  return admin;
}

export interface TeacherSignupStatusResponse {
  teacherSignupEnabled: boolean;
  seatsFull: boolean;
  maxTeachers: number;
  teacherCount?: number;
  adminConfigured: boolean;
}

export async function handleGetTeacherSignupStatus(): Promise<TeacherSignupStatusResponse> {
  const admin = getAdminServices();
  if (admin) {
    const [settingsSnap, teacherProfilesSnap, counterSnap] = await Promise.all([
      admin.db.collection('applicationSettings').doc('programme').get(),
      admin.db.collection('teacherProfiles').get(),
      admin.db.collection('systemCounters').doc('teacherAccounts').get(),
    ]);

    const currentCount = Math.max(
      teacherProfilesSnap.size,
      counterSnap.exists ? Number(counterSnap.data()?.count || 0) : 0
    );
    const seatsFull = currentCount >= MAX_TEACHER_ACCOUNTS;

    if (seatsFull) {
      return {
        teacherSignupEnabled: false,
        seatsFull: true,
        maxTeachers: MAX_TEACHER_ACCOUNTS,
        teacherCount: currentCount,
        adminConfigured: true,
      };
    }

    const storedSetting = settingsSnap.exists
      ? settingsSnap.data()?.teacherSignupEnabled
      : undefined;

    // Default schema state is false once configured; initial first-time setup
    // allows the first teacher (when 0 teachers exist and flag is unset) to register immediately.
    const effectiveEnabled =
      typeof storedSetting === 'boolean'
        ? storedSetting
        : currentCount === 0;

    return {
      teacherSignupEnabled: effectiveEnabled,
      seatsFull: false,
      maxTeachers: MAX_TEACHER_ACCOUNTS,
      teacherCount: currentCount,
      adminConfigured: true,
    };
  }

  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_PROJECT_ID
    )}/databases/(default)/documents/applicationSettings/programme`;
    const res = await fetch(url);
    if (res.ok) {
      const data = (await res.json()) as {
        fields?: {
          teacherSignupEnabled?: { booleanValue?: boolean };
          teacherSeatsFull?: { booleanValue?: boolean };
        };
      };
      const seatsFull = data.fields?.teacherSeatsFull?.booleanValue === true;
      const stored = data.fields?.teacherSignupEnabled?.booleanValue;
      return {
        teacherSignupEnabled: seatsFull
          ? false
          : typeof stored === 'boolean'
            ? stored
            : true,
        seatsFull,
        maxTeachers: MAX_TEACHER_ACCOUNTS,
        teacherCount: seatsFull ? MAX_TEACHER_ACCOUNTS : undefined,
        adminConfigured: false,
      };
    }
  } catch {
    // Initial deployment fallback when programme settings document is not yet created
  }

  return {
    teacherSignupEnabled: true,
    seatsFull: false,
    maxTeachers: MAX_TEACHER_ACCOUNTS,
    adminConfigured: false,
  };
}

export async function handleProvisionTeacher(idToken: string): Promise<{
  uid: string;
  role: 'TEACHER_ADMIN';
  alreadyProvisioned: boolean;
  teacherCount: number;
}> {
  const { db, rtdb } = requireAdmin();
  const user = await verifyFirebaseUserFromIdToken(idToken);

  if (!user.emailVerified) {
    throw new HttpRouteError(
      403,
      'EMAIL_NOT_VERIFIED',
      'A verified Google email address is required for Teacher Admin setup.'
    );
  }

  if (user.signInProvider !== 'google.com') {
    throw new HttpRouteError(
      403,
      'GOOGLE_SIGNIN_REQUIRED',
      'Teacher Admin registration requires Google Sign-In.'
    );
  }

  const allowlisted = await isEmailAllowlisted(user.email, idToken);
  if (!allowlisted) {
    throw new HttpRouteError(
      403,
      'UNAUTHORIZED_TEACHER',
      'This Google account is not authorized to register as a Teacher Admin.'
    );
  }

  const now = new Date().toISOString();

  const txResult = await db.runTransaction(async (tx) => {
    const teacherRef = db.collection('teacherProfiles').doc(user.uid);
    const studentRef = db.collection('studentProfiles').doc(user.uid);
    const userRef = db.collection('users').doc(user.uid);
    const settingsRef = db.collection('applicationSettings').doc('programme');
    const counterRef = db.collection('systemCounters').doc('teacherAccounts');
    const allowDocRef = db.collection('authorizedTeachers').doc(user.email);

    const [
      teacherSnap,
      studentSnap,
      userSnap,
      settingsSnap,
      counterSnap,
      allTeachersSnap,
    ] = await Promise.all([
      tx.get(teacherRef),
      tx.get(studentRef),
      tx.get(userRef),
      tx.get(settingsRef),
      tx.get(counterRef),
      tx.get(db.collection('teacherProfiles')),
    ]);

    if (
      studentSnap.exists ||
      (userSnap.exists && userSnap.data()?.role === 'STUDENT')
    ) {
      throw new HttpRouteError(
        403,
        'STUDENT_CANNOT_BECOME_TEACHER',
        'Student accounts cannot register as Teacher Admins.'
      );
    }

    const currentCount = Math.max(
      allTeachersSnap.size,
      counterSnap.exists ? Number(counterSnap.data()?.count || 0) : 0
    );

    if (teacherSnap.exists && teacherSnap.data()?.active === true) {
      return {
        uid: user.uid,
        role: 'TEACHER_ADMIN' as const,
        alreadyProvisioned: true,
        teacherCount: currentCount,
      };
    }

    const storedSetting = settingsSnap.exists
      ? settingsSnap.data()?.teacherSignupEnabled
      : undefined;

    const effectiveSignupEnabled =
      typeof storedSetting === 'boolean' ? storedSetting : currentCount === 0;

    if (!effectiveSignupEnabled) {
      throw new HttpRouteError(
        403,
        'TEACHER_SIGNUP_DISABLED',
        'Teacher sign-up is currently disabled. Contact an existing Teacher Admin.'
      );
    }

    if (currentCount >= MAX_TEACHER_ACCOUNTS) {
      throw new HttpRouteError(
        403,
        'TEACHER_LIMIT_REACHED',
        'The maximum limit of 3 Teacher Admin accounts has already been reached.'
      );
    }

    const nextCount = currentCount + 1;
    const existingUids: string[] = Array.isArray(counterSnap.data()?.uids)
      ? (counterSnap.data()?.uids as string[])
      : [];
    const nextUids = Array.from(new Set([...existingUids, user.uid]));

    tx.set(teacherRef, {
      uid: user.uid,
      email: user.email,
      normalizedEmail: user.email,
      displayName: user.displayName,
      role: 'TEACHER_ADMIN',
      active: true,
      createdAt: now,
      updatedAt: now,
    });

    tx.set(
      userRef,
      {
        uid: user.uid,
        email: user.email,
        normalizedEmail: user.email,
        displayName: user.displayName,
        role: 'TEACHER_ADMIN',
        emailVerified: true,
        createdAt: userSnap.exists
          ? userSnap.data()?.createdAt || now
          : now,
        updatedAt: now,
      },
      { merge: true }
    );

    tx.set(
      allowDocRef,
      {
        email: user.email,
        active: true,
        uid: user.uid,
        provisionedAt: now,
        updatedAt: now,
      },
      { merge: true }
    );

    tx.set(
      counterRef,
      {
        count: nextCount,
        maxTeachers: MAX_TEACHER_ACCOUNTS,
        uids: nextUids,
        updatedAt: now,
      },
      { merge: true }
    );

    const seatsFullAfter = nextCount >= MAX_TEACHER_ACCOUNTS;
    const nextSignupVisibility = seatsFullAfter
      ? false
      : typeof storedSetting === 'boolean'
        ? storedSetting
        : true;

    tx.set(
      settingsRef,
      {
        id: 'programme',
        programmeName: 'WEBDEV — Web Development Skill Acquisition Programme',
        teacherSignupEnabled: nextSignupVisibility,
        teacherSeatsFull: seatsFullAfter,
        updatedAt: now,
        updatedByUid: user.uid,
      },
      { merge: true }
    );

    const auditRef = db.collection('auditLogs').doc();
    tx.set(auditRef, {
      id: auditRef.id,
      action: 'TEACHER_ACCOUNT_PROVISIONED',
      actorUid: user.uid,
      actorEmail: user.email,
      newStatus: 'TEACHER_ADMIN',
      reason: `Provisioned Teacher Admin seat ${nextCount} of ${MAX_TEACHER_ACCOUNTS}`,
      timestamp: now,
    });

    return {
      uid: user.uid,
      role: 'TEACHER_ADMIN' as const,
      alreadyProvisioned: false,
      teacherCount: nextCount,
    };
  });

  try {
    await rtdb.ref(`authorizedTeachers/${user.uid}`).set(true);
  } catch {
    // Non-fatal if RTDB is temporarily unreachable
  }

  return txResult;
}

export async function handleUpdateTeacherSignupSetting(
  idToken: string,
  teacherSignupEnabled: boolean
): Promise<TeacherSignupStatusResponse & { updatedAt: string }> {
  const teacher = await verifyTeacherFromIdToken(idToken);
  if (!teacher.authorized || teacher.role !== 'TEACHER_ADMIN') {
    throw new HttpRouteError(
      403,
      'UNAUTHORIZED_TEACHER',
      'Only an authorized Teacher Admin can change teacher sign-up visibility.'
    );
  }

  const { db } = requireAdmin();
  const now = new Date().toISOString();

  const result = await db.runTransaction(async (tx) => {
    const settingsRef = db.collection('applicationSettings').doc('programme');
    const counterRef = db.collection('systemCounters').doc('teacherAccounts');

    const [settingsSnap, counterSnap, allTeachersSnap] = await Promise.all([
      tx.get(settingsRef),
      tx.get(counterRef),
      tx.get(db.collection('teacherProfiles')),
    ]);

    const currentCount = Math.max(
      allTeachersSnap.size,
      counterSnap.exists ? Number(counterSnap.data()?.count || 0) : 0
    );
    const seatsFull = currentCount >= MAX_TEACHER_ACCOUNTS;

    if (seatsFull && teacherSignupEnabled) {
      throw new HttpRouteError(
        409,
        'TEACHER_LIMIT_REACHED',
        'All 3 Teacher Admin accounts are already registered. Teacher sign-up cannot be re-enabled.'
      );
    }

    const previousState =
      settingsSnap.exists &&
      typeof settingsSnap.data()?.teacherSignupEnabled === 'boolean'
        ? Boolean(settingsSnap.data()?.teacherSignupEnabled)
        : currentCount === 0;

    const nextValue = seatsFull ? false : Boolean(teacherSignupEnabled);

    tx.set(
      settingsRef,
      {
        id: 'programme',
        programmeName: 'WEBDEV — Web Development Skill Acquisition Programme',
        teacherSignupEnabled: nextValue,
        teacherSeatsFull: seatsFull,
        updatedAt: now,
        updatedByUid: teacher.uid,
      },
      { merge: true }
    );

    const auditRef = db.collection('auditLogs').doc();
    tx.set(auditRef, {
      id: auditRef.id,
      action: nextValue ? 'TEACHER_SIGNUP_ENABLED' : 'TEACHER_SIGNUP_DISABLED',
      actorUid: teacher.uid,
      actorEmail: teacher.email,
      previousState,
      newState: nextValue,
      timestamp: now,
    });

    return {
      teacherSignupEnabled: nextValue,
      seatsFull,
      maxTeachers: MAX_TEACHER_ACCOUNTS,
      adminConfigured: true,
      updatedAt: now,
    };
  });

  return result;
}
