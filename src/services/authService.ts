import {
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, isFirebaseReady } from '../lib/firebase';
import { normalizeEmail } from '../config/accessControl';
import type { StudentAccountStatus, UserRole } from '../types/programme';
import { parseApiResponse } from '../utils/apiResponse';
import { AuthDomainError } from '../utils/firebaseErrors';

export interface ResolvedAccountState {
  role: UserRole;
  studentStatus: StudentAccountStatus | null;
  studentId?: string;
  statusReason?: string;
}

export interface TeacherSignupStatus {
  teacherSignupEnabled: boolean;
  seatsFull: boolean;
  maxTeachers: number;
  teacherCount?: number;
  adminConfigured: boolean;
}

function assertFirebaseInitialized() {
  if (!isFirebaseReady || !auth || !db) {
    throw new AuthDomainError(
      'firebase-not-ready',
      'Sign-in is temporarily unavailable. Please try again later.'
    );
  }
  return { auth, db };
}

export async function fetchTeacherSignupStatus(): Promise<TeacherSignupStatus> {
  try {
    const response = await fetch('/api/teacher/signup-status');
    const parsed = await parseApiResponse<TeacherSignupStatus>(response);
    if (parsed.ok && parsed.data) {
      return parsed.data;
    }
  } catch {
    // Fallback to public Firestore visibility doc when backend route is unreachable
  }

  if (db) {
    try {
      const snap = await getDoc(doc(db, 'applicationSettings', 'programme'));
      if (snap.exists()) {
        const data = snap.data();
        const seatsFull = data?.teacherSeatsFull === true;
        const stored = data?.teacherSignupEnabled;
        return {
          teacherSignupEnabled: seatsFull
            ? false
            : typeof stored === 'boolean'
              ? stored
              : true,
          seatsFull,
          maxTeachers: 3,
          adminConfigured: false,
        };
      }
    } catch {
      // Ignore if rules deny or document absent
    }
  }

  return {
    teacherSignupEnabled: true,
    seatsFull: false,
    maxTeachers: 3,
    adminConfigured: false,
  };
}

export async function updateTeacherSignupSetting(
  teacherSignupEnabled: boolean
): Promise<TeacherSignupStatus & { updatedAt: string }> {
  if (!auth?.currentUser) {
    throw new AuthDomainError(
      'not-authenticated',
      'Sign in as an authorized Teacher Admin first.'
    );
  }

  const idToken = await auth.currentUser.getIdToken(true);
  let parsed: {
    ok: boolean;
    data?: (TeacherSignupStatus & { updatedAt: string }) | null;
    code?: string;
    error?: string;
  };

  try {
    const response = await fetch('/api/teacher/signup-setting', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ teacherSignupEnabled }),
    });

    parsed = await parseApiResponse<
      TeacherSignupStatus & { updatedAt: string }
    >(response);
  } catch {
    parsed = {
      ok: false,
      code: 'API_UNAVAILABLE',
      error: 'Teacher setting endpoint unavailable.',
    };
  }

  if (parsed.ok && parsed.data) {
    return parsed.data;
  }

  if (
    (parsed.code === 'ADMIN_NOT_CONFIGURED' ||
      parsed.code === 'API_UNAVAILABLE') &&
    db
  ) {
    const settingsRef = doc(db, 'applicationSettings', 'programme');
    const existingSnap = await getDoc(settingsRef);
    const seatsFull =
      existingSnap.exists() && existingSnap.data()?.teacherSeatsFull === true;
    if (seatsFull && teacherSignupEnabled) {
      throw new AuthDomainError(
        'TEACHER_LIMIT_REACHED',
        'All 3 Teacher Admin accounts are already registered. Teacher sign-up cannot be re-enabled.'
      );
    }

    const now = new Date().toISOString();
    const nextValue = seatsFull ? false : Boolean(teacherSignupEnabled);
    await setDoc(
      settingsRef,
      {
        id: 'programme',
        programmeName: 'WEBDEV — Web Development Skill Acquisition Programme',
        teacherSignupEnabled: nextValue,
        updatedAt: now,
        updatedByUid: auth.currentUser.uid,
      },
      { merge: true }
    );

    return {
      teacherSignupEnabled: nextValue,
      seatsFull,
      maxTeachers: 3,
      adminConfigured: false,
      updatedAt: now,
    };
  }

  throw new AuthDomainError(
    parsed.code || 'teacher-setting-update-failed',
    parsed.error || 'Failed to update teacher sign-up visibility.'
  );
}

export async function verifyTeacherAuthorization(
  firebaseUser: User
): Promise<boolean> {
  if (!firebaseUser.emailVerified) {
    return false;
  }

  try {
    const idToken = await firebaseUser.getIdToken(true);
    const response = await fetch('/api/auth/verify-teacher', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
    });

    const parsed = await parseApiResponse<{
      authorized?: boolean;
      provisioned?: boolean;
      role?: string;
    }>(response);

    if (parsed.ok && parsed.data) {
      return (
        parsed.data.authorized === true &&
        parsed.data.provisioned === true &&
        parsed.data.role === 'TEACHER_ADMIN'
      );
    }
  } catch {
    // Fall through to Firestore check if API is unreachable
  }

  if (db && firebaseUser.email) {
    try {
      const email = normalizeEmail(firebaseUser.email);
      const [teacherAllowDoc, teacherProfileDoc] = await Promise.all([
        getDoc(doc(db, 'authorizedTeachers', email)),
        getDoc(doc(db, 'teacherProfiles', firebaseUser.uid)),
      ]);
      if (
        teacherAllowDoc.exists() &&
        teacherAllowDoc.data()?.active === true &&
        teacherProfileDoc.exists() &&
        teacherProfileDoc.data()?.active === true &&
        teacherProfileDoc.data()?.role === 'TEACHER_ADMIN'
      ) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

async function syncStudentVerificationState(
  firebaseUser: User
): Promise<{
  studentStatus: StudentAccountStatus;
  studentId?: string;
  statusReason?: string;
}> {
  const { db: firestore } = assertFirebaseInitialized();
  const now = new Date().toISOString();

  const userRef = doc(firestore, 'users', firebaseUser.uid);
  const studentRef = doc(firestore, 'studentProfiles', firebaseUser.uid);
  const applicationRef = doc(firestore, 'applications', firebaseUser.uid);

  try {
    const [userSnap, studentSnap] = await Promise.all([
      getDoc(userRef),
      getDoc(studentRef),
    ]);

    const existingStatus = studentSnap.exists()
      ? (studentSnap.data()?.accountStatus as StudentAccountStatus | undefined)
      : (userSnap.data()?.accountStatus as StudentAccountStatus | undefined);

    const existingStudentId = studentSnap.exists()
      ? (studentSnap.data()?.studentId as string | undefined)
      : undefined;

    const statusReason = studentSnap.exists()
      ? (studentSnap.data()?.statusReason as string | undefined)
      : undefined;

    let resolvedStatus: StudentAccountStatus =
      existingStatus ??
      (firebaseUser.emailVerified
        ? 'AWAITING_APPROVAL'
        : 'EMAIL_VERIFICATION_PENDING');

    // Never automatically override REJECTED, SUSPENDED, or APPROVED on login.
    // Only promote EMAIL_VERIFICATION_PENDING -> AWAITING_APPROVAL once verified.
    if (
      firebaseUser.emailVerified &&
      resolvedStatus === 'EMAIL_VERIFICATION_PENDING'
    ) {
      resolvedStatus = 'AWAITING_APPROVAL';

      if (userSnap.exists()) {
        await updateDoc(userRef, {
          emailVerified: true,
          accountStatus: 'AWAITING_APPROVAL',
          updatedAt: now,
        });
      }
      if (studentSnap.exists()) {
        await updateDoc(studentRef, {
          accountStatus: 'AWAITING_APPROVAL',
          updatedAt: now,
        });
      }
      try {
        const appSnap = await getDoc(applicationRef);
        if (appSnap.exists() && appSnap.data()?.status === 'EMAIL_VERIFICATION_PENDING') {
          await updateDoc(applicationRef, {
            status: 'AWAITING_APPROVAL',
            updatedAt: now,
          });
        }
      } catch {
        // Application sync best-effort
      }
    }

    return {
      studentStatus: resolvedStatus,
      studentId: existingStudentId,
      statusReason,
    };
  } catch {
    return {
      studentStatus: firebaseUser.emailVerified
        ? 'AWAITING_APPROVAL'
        : 'EMAIL_VERIFICATION_PENDING',
    };
  }
}

export async function resolveAccountState(
  firebaseUser: User
): Promise<ResolvedAccountState> {
  const isAuthorizedTeacher = await verifyTeacherAuthorization(firebaseUser);
  if (isAuthorizedTeacher) {
    return {
      role: 'TEACHER_ADMIN',
      studentStatus: null,
    };
  }

  const { studentStatus, studentId, statusReason } =
    await syncStudentVerificationState(firebaseUser);

  return {
    role: 'STUDENT',
    studentStatus,
    studentId,
    statusReason,
  };
}

export async function loginStudentWithEmail(
  email: string,
  password: string
): Promise<ResolvedAccountState> {
  const { auth: firebaseAuth } = assertFirebaseInitialized();
  const credential = await signInWithEmailAndPassword(
    firebaseAuth,
    normalizeEmail(email),
    password
  );

  const isTeacher = await verifyTeacherAuthorization(credential.user);
  if (isTeacher) {
    return { role: 'TEACHER_ADMIN', studentStatus: null };
  }

  const { studentStatus, studentId, statusReason } =
    await syncStudentVerificationState(credential.user);

  return {
    role: 'STUDENT',
    studentStatus,
    studentId,
    statusReason,
  };
}

/**
 * Authenticates an already-provisioned Teacher Admin via Google Sign-In.
 * Never creates a new teacher profile.
 */
export async function loginTeacherWithGoogle(): Promise<ResolvedAccountState> {
  const { auth: firebaseAuth } = assertFirebaseInitialized();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  const credential = await signInWithPopup(firebaseAuth, provider);
  const authorized = await verifyTeacherAuthorization(credential.user);

  if (!authorized) {
    await signOut(firebaseAuth);
    throw new AuthDomainError(
      'unauthorized-teacher',
      'This Google account does not have an active Teacher Admin account or is not authorized.'
    );
  }

  return {
    role: 'TEACHER_ADMIN',
    studentStatus: null,
  };
}

/**
 * Registers an allowlisted Teacher Admin through the trusted backend provisioning endpoint
 * when teacherSignupEnabled is true and seats remain (< 3).
 */
export async function signupTeacherWithGoogle(): Promise<ResolvedAccountState> {
  const { auth: firebaseAuth } = assertFirebaseInitialized();

  const status = await fetchTeacherSignupStatus();
  if (!status.teacherSignupEnabled || status.seatsFull) {
    throw new AuthDomainError(
      'teacher-signup-disabled',
      status.seatsFull
        ? 'All 3 Teacher Admin seats are filled. New teacher sign-up is disabled.'
        : 'Teacher sign-up is currently disabled.'
    );
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  const credential = await signInWithPopup(firebaseAuth, provider);
  try {
    const idToken = await credential.user.getIdToken(true);
    const response = await fetch('/api/teacher/provision', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
    });

    const parsed = await parseApiResponse<unknown>(response);
    if (!parsed.ok) {
      await signOut(firebaseAuth);
      throw new AuthDomainError(
        parsed.code || 'teacher-provision-failed',
        parsed.error || 'Teacher Admin registration could not be completed.'
      );
    }

    return {
      role: 'TEACHER_ADMIN',
      studentStatus: null,
    };
  } catch (error) {
    if (error instanceof AuthDomainError) {
      throw error;
    }
    try {
      await signOut(firebaseAuth);
    } catch {
      // Ignore cleanup error
    }
    throw error;
  }
}

export async function resendVerificationEmail(): Promise<void> {
  const { auth: firebaseAuth } = assertFirebaseInitialized();
  if (!firebaseAuth.currentUser) {
    throw new AuthDomainError(
      'no-current-user',
      'Sign in first before requesting another verification email.'
    );
  }
  await sendEmailVerification(firebaseAuth.currentUser);
}

export async function refreshVerificationStatus(): Promise<{
  emailVerified: boolean;
  accountState: ResolvedAccountState | null;
}> {
  const { auth: firebaseAuth } = assertFirebaseInitialized();
  const currentUser = firebaseAuth.currentUser;
  if (!currentUser) {
    return { emailVerified: false, accountState: null };
  }

  await currentUser.reload();
  const refreshedUser = firebaseAuth.currentUser;
  if (!refreshedUser) {
    return { emailVerified: false, accountState: null };
  }

  const accountState = await resolveAccountState(refreshedUser);
  return {
    emailVerified: refreshedUser.emailVerified,
    accountState,
  };
}

export async function sendStudentPasswordReset(email: string): Promise<void> {
  const { auth: firebaseAuth } = assertFirebaseInitialized();
  await sendPasswordResetEmail(firebaseAuth, normalizeEmail(email));
}
