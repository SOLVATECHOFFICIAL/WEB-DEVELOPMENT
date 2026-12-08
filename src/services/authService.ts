import {
  EmailAuthProvider,
  GoogleAuthProvider,
  browserPopupRedirectResolver,
  deleteUser,
  linkWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { auth, db, isFirebaseReady } from '../lib/firebase';
import { getFirebaseConfigStatus } from '../config/firebaseConfig';
import { normalizeEmail } from '../config/accessControl';
import type { StudentAccountStatus, UserRole } from '../types/programme';
import { parseApiResponse } from '../utils/apiResponse';
import { AuthDomainError } from '../utils/firebaseErrors';
import { reportRuntimeIssue } from './diagnosticsService';

let teacherAuthFlowActive = false;

export function isTeacherAuthFlowActive(): boolean {
  return teacherAuthFlowActive;
}

async function fetchWithAbortTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 5_000
): Promise<Response> {
  const controller = new AbortController();
  const timer =
    typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    if (typeof window !== 'undefined') {
      window.clearTimeout(timer);
    } else {
      clearTimeout(timer);
    }
  }
}

async function withPromiseTimeout<T>(
  promise: Promise<T>,
  timeoutMs = 5_000,
  label = 'operation'
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

async function cleanupUnauthorizedTeacherGoogleAccount(
  firebaseUser: User,
  fallbackMessage: string
): Promise<never> {
  const { auth: firebaseAuth, db: firestore } = assertFirebaseInitialized();
  let hasExistingStudentRecord: boolean;

  try {
    const [userSnap, studentSnap] = await Promise.all([
      getDoc(doc(firestore, 'users', firebaseUser.uid)),
      getDoc(doc(firestore, 'studentProfiles', firebaseUser.uid)),
    ]);
    hasExistingStudentRecord = userSnap.exists() || studentSnap.exists();
  } catch {
    hasExistingStudentRecord = false;
  }

  if (hasExistingStudentRecord) {
    await signOut(firebaseAuth).catch(() => undefined);
    throw new AuthDomainError(
      'unauthorized-teacher',
      'This Gmail account is registered as a student, not an authorized teacher account. Use Student Sign In instead.'
    );
  }

  try {
    await deleteUser(firebaseUser);
  } catch {
    // Fall back to signOut if deleteUser fails
  }
  await signOut(firebaseAuth).catch(() => undefined);

  throw new AuthDomainError('unauthorized-teacher', fallbackMessage);
}

export interface ResolvedAccountState {
  role: UserRole;
  canManageTeachers: boolean;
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

export interface TeacherAdminEntry {
  uid?: string;
  email: string;
  displayName?: string;
  status: 'ACTIVE' | 'PENDING';
  source: 'ENV' | 'DASHBOARD';
  isSelf: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface TeacherAdminsResponse {
  maxTeachers: number;
  activeTeacherCount: number;
  reservedSeatsCount: number;
  remainingSeats: number;
  teacherSignupEnabled: boolean;
  envEmails: string[];
  admins: TeacherAdminEntry[];
}

function assertFirebaseInitialized() {
  if (!isFirebaseReady || !auth || !db) {
    const missing = getFirebaseConfigStatus().missingFields;
    throw new AuthDomainError(
      'firebase-not-ready',
      missing.length > 0
        ? `Firebase client SDK is not initialized. Missing config fields: ${missing.join(', ')}.`
        : 'Firebase client SDK failed to initialize.'
    );
  }
  return { auth, db };
}

export async function fetchTeacherSignupStatus(): Promise<TeacherSignupStatus> {
  try {
    const response = await fetchWithAbortTimeout(
      '/api/teacher/signup-status',
      {},
      5_000
    );
    const parsed = await parseApiResponse<TeacherSignupStatus>(response);
    if (parsed.ok && parsed.data) {
      return parsed.data;
    }
    reportRuntimeIssue(
      'teacher-signup-status-api',
      'api',
      'GET /api/teacher/signup-status failed',
      parsed.error || `HTTP ${parsed.status}`
    );
  } catch (err) {
    reportRuntimeIssue(
      'teacher-signup-status-api',
      'api',
      'GET /api/teacher/signup-status network error',
      err
    );
  }

  if (db) {
    try {
      const snap = await withPromiseTimeout(
        getDoc(doc(db, 'applicationSettings', 'programme')),
        5_000,
        'applicationSettings read'
      );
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
    } catch (err) {
      reportRuntimeIssue(
        'teacher-signup-status-firestore',
        'firestore-rules',
        'Firestore read failed on applicationSettings/programme',
        err,
        'Deploy firestore.rules or check Cloud Firestore database setup.'
      );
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

  throw new AuthDomainError(
    parsed.code || 'teacher-setting-update-failed',
    parsed.error || 'Failed to update instructor registration visibility.'
  );
}

export async function fetchTeacherAdmins(): Promise<TeacherAdminsResponse> {
  if (!auth?.currentUser) {
    throw new AuthDomainError(
      'not-authenticated',
      'Sign in as an authorized Teacher Admin first.'
    );
  }

  const idToken = await auth.currentUser.getIdToken(true);
  const response = await fetch('/api/teacher/admins', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  const parsed = await parseApiResponse<TeacherAdminsResponse>(response);
  if (parsed.ok && parsed.data) {
    return parsed.data;
  }

  throw new AuthDomainError(
    parsed.code || 'teacher-admins-fetch-failed',
    parsed.error || 'Failed to load Teacher Admin list.'
  );
}

export async function mutateTeacherAdminEmail(params: {
  action: 'ADD' | 'REMOVE';
  email: string;
}): Promise<TeacherAdminsResponse> {
  if (!auth?.currentUser) {
    throw new AuthDomainError(
      'not-authenticated',
      'Sign in as an authorized Teacher Admin first.'
    );
  }

  const idToken = await auth.currentUser.getIdToken(true);
  const response = await fetch('/api/teacher/admins', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action: params.action,
      email: normalizeEmail(params.email),
    }),
  });

  const parsed = await parseApiResponse<TeacherAdminsResponse>(response);
  if (parsed.ok && parsed.data) {
    return parsed.data;
  }

  throw new AuthDomainError(
    parsed.code || 'teacher-admin-update-failed',
    parsed.error || 'Failed to update Teacher Admin list.'
  );
}

export interface TeacherAuthorizationStatus {
  authorized: boolean;
  canManageTeachers: boolean;
}

export async function verifyTeacherAuthorization(
  firebaseUser: User,
  options?: { skipApi?: boolean }
): Promise<TeacherAuthorizationStatus> {
  if (!firebaseUser.emailVerified) {
    return { authorized: false, canManageTeachers: false };
  }

  if (!options?.skipApi) {
    try {
      const idToken = await withPromiseTimeout(
        firebaseUser.getIdToken(true),
        4_500,
        'getIdToken'
      );
      const response = await fetchWithAbortTimeout(
        '/api/auth/verify-teacher',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
        },
        5_000
      );

      const parsed = await parseApiResponse<{
        authorized?: boolean;
        provisioned?: boolean;
        canManageTeachers?: boolean;
        role?: string;
      }>(response);

      if (parsed.ok && parsed.data) {
        const authorized =
          parsed.data.authorized === true &&
          parsed.data.provisioned === true &&
          parsed.data.role === 'TEACHER_ADMIN';
        return {
          authorized,
          canManageTeachers: authorized && parsed.data.canManageTeachers === true,
        };
      }

      reportRuntimeIssue(
        'verify-teacher-api',
        'api',
        'POST /api/auth/verify-teacher failed',
        parsed.error || `HTTP ${parsed.status}`
      );
    } catch (err) {
      reportRuntimeIssue(
        'verify-teacher-api',
        'api',
        'POST /api/auth/verify-teacher request failed',
        err
      );
    }
  }

  if (db && firebaseUser.email) {
    try {
      const email = normalizeEmail(firebaseUser.email);
      const [teacherAllowDoc, teacherProfileDoc] = await withPromiseTimeout(
        Promise.all([
          getDoc(doc(db, 'authorizedTeachers', email)),
          getDoc(doc(db, 'teacherProfiles', firebaseUser.uid)),
        ]),
        5_000,
        'teacher verification Firestore fallback'
      );
      if (
        teacherAllowDoc.exists() &&
        teacherAllowDoc.data()?.active === true &&
        teacherProfileDoc.exists() &&
        teacherProfileDoc.data()?.active === true &&
        teacherProfileDoc.data()?.role === 'TEACHER_ADMIN'
      ) {
        return { authorized: true, canManageTeachers: false };
      }
    } catch (err) {
      reportRuntimeIssue(
        'verify-teacher-firestore',
        'firestore-rules',
        'Firestore teacher verification read failed',
        err,
        'Verify permissions for authorizedTeachers and teacherProfiles collections.'
      );
      return { authorized: false, canManageTeachers: false };
    }
  }

  return { authorized: false, canManageTeachers: false };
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
    const [userSnap, studentSnap] = await withPromiseTimeout(
      Promise.all([getDoc(userRef), getDoc(studentRef)]),
      5_000,
      'student profile verification read'
    );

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
        const appSnap = await withPromiseTimeout(
          getDoc(applicationRef),
          5_000,
          'application sync read'
        );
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
  firebaseUser: User,
  forceTokenRefresh = false
): Promise<ResolvedAccountState> {
  let apiBackendUnavailable = false;
  try {
    let idToken = await withPromiseTimeout(
      firebaseUser.getIdToken(forceTokenRefresh),
      4_500,
      'getIdToken'
    );
    let response = await fetchWithAbortTimeout(
      '/api/auth/session',
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
        cache: 'no-store',
      },
      5_000
    );

    if (response.status === 401) {
      idToken = await withPromiseTimeout(
        firebaseUser.getIdToken(true),
        4_500,
        'getIdToken refresh'
      );
      response = await fetchWithAbortTimeout(
        '/api/auth/session',
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
          cache: 'no-store',
        },
        5_000
      );
    }

    let parsed = await parseApiResponse<{
      role?: 'TEACHER_ADMIN' | 'STUDENT' | 'NONE';
      canManageTeachers?: boolean;
      studentStatus?: string | null;
      studentId?: string | null;
      statusReason?: string | null;
    }>(response);

    if (
      parsed.ok &&
      parsed.data &&
      parsed.data.role === 'STUDENT' &&
      parsed.data.studentStatus === 'EMAIL_VERIFICATION_PENDING' &&
      firebaseUser.emailVerified &&
      !forceTokenRefresh
    ) {
      idToken = await withPromiseTimeout(
        firebaseUser.getIdToken(true),
        4_500,
        'getIdToken verification sync'
      );
      const syncedResponse = await fetchWithAbortTimeout(
        '/api/auth/session',
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
          cache: 'no-store',
        },
        5_000
      );
      const syncedParsed = await parseApiResponse<{
        role?: 'TEACHER_ADMIN' | 'STUDENT' | 'NONE';
        canManageTeachers?: boolean;
        studentStatus?: string | null;
        studentId?: string | null;
        statusReason?: string | null;
      }>(syncedResponse);
      if (syncedParsed.ok && syncedParsed.data) {
        parsed = syncedParsed;
      }
    }

    if (parsed.ok && parsed.data) {
      if (parsed.data.role === 'TEACHER_ADMIN') {
        return {
          role: 'TEACHER_ADMIN',
          canManageTeachers: parsed.data.canManageTeachers === true,
          studentStatus: null,
        };
      }

      const fallbackStatus: StudentAccountStatus = firebaseUser.emailVerified
        ? 'AWAITING_APPROVAL'
        : 'EMAIL_VERIFICATION_PENDING';
      const rawStatus = parsed.data.studentStatus;
      const resolvedStatus =
        rawStatus &&
        rawStatus !== 'NONE' &&
        !(firebaseUser.emailVerified && rawStatus === 'EMAIL_VERIFICATION_PENDING')
          ? (rawStatus as StudentAccountStatus)
          : fallbackStatus;

      return {
        role: 'STUDENT',
        canManageTeachers: false,
        studentStatus: resolvedStatus,
        studentId: parsed.data.studentId || undefined,
        statusReason: parsed.data.statusReason || undefined,
      };
    }

    if (
      parsed.code === 'API_UNAVAILABLE' ||
      parsed.code === 'ADMIN_NOT_CONFIGURED' ||
      response.status >= 500
    ) {
      apiBackendUnavailable = true;
    }
  } catch {
    // Fall back directly to Firestore verification below
    apiBackendUnavailable = true;
  }

  const teacherAuth = await verifyTeacherAuthorization(firebaseUser, {
    skipApi: apiBackendUnavailable,
  });
  if (teacherAuth.authorized) {
    return {
      role: 'TEACHER_ADMIN',
      canManageTeachers: teacherAuth.canManageTeachers,
      studentStatus: null,
    };
  }

  const { studentStatus, studentId, statusReason } =
    await syncStudentVerificationState(firebaseUser);

  return {
    role: 'STUDENT',
    canManageTeachers: false,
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

  return resolveAccountState(credential.user);
}

export const loginWithEmailPassword = loginStudentWithEmail;

const TEACHER_REJECTION_CODES = new Set([
  'UNAUTHORIZED_TEACHER',
  'STUDENT_CANNOT_BECOME_TEACHER',
  'TEACHER_SIGNUP_DISABLED',
  'TEACHER_LIMIT_REACHED',
  'EMAIL_NOT_VERIFIED',
  'GOOGLE_SIGNIN_REQUIRED',
]);

async function completeTeacherGoogleSignIn(
  firebaseUser: User
): Promise<ResolvedAccountState> {
  const { auth: firebaseAuth } = assertFirebaseInitialized();

  const alreadyAuthorized = await verifyTeacherAuthorization(firebaseUser);
  if (alreadyAuthorized.authorized) {
    return {
      role: 'TEACHER_ADMIN',
      canManageTeachers: alreadyAuthorized.canManageTeachers,
      studentStatus: null,
    };
  }

  let parsed: {
    ok: boolean;
    status: number;
    code?: string;
    error?: string;
  };

  try {
    const idToken = await firebaseUser.getIdToken(true);
    const response = await fetch('/api/teacher/provision', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
    });
    const resParsed = await parseApiResponse<unknown>(response);
    parsed = {
      ok: resParsed.ok,
      status: resParsed.status,
      code: resParsed.code,
      error: resParsed.error,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    parsed = {
      ok: false,
      status: 0,
      code: 'API_UNAVAILABLE',
      error: `Unable to reach the administrator verification service: ${msg}`,
    };
  }

  if (parsed.ok) {
    const verified = await verifyTeacherAuthorization(firebaseUser);
    return {
      role: 'TEACHER_ADMIN',
      canManageTeachers: verified.canManageTeachers,
      studentStatus: null,
    };
  }

  if (parsed.code && TEACHER_REJECTION_CODES.has(parsed.code)) {
    const rejectionMessage =
      parsed.code === 'UNAUTHORIZED_TEACHER'
        ? 'This Gmail account is not authorized as an instructor account. Temporary session details have been cleared.'
        : parsed.code === 'STUDENT_CANNOT_BECOME_TEACHER'
          ? 'This Gmail account is registered as a student, not an authorized instructor account. Please sign in as a student.'
          : parsed.error ||
            'This Gmail account could not access the instructor dashboard.';

    await cleanupUnauthorizedTeacherGoogleAccount(firebaseUser, rejectionMessage);
  }

  const fallbackAuthorized = await verifyTeacherAuthorization(firebaseUser);
  if (fallbackAuthorized.authorized) {
    return {
      role: 'TEACHER_ADMIN',
      canManageTeachers: fallbackAuthorized.canManageTeachers,
      studentStatus: null,
    };
  }

  await signOut(firebaseAuth).catch(() => undefined);
  throw new AuthDomainError(
    parsed.code || 'API_UNAVAILABLE',
    parsed.error ||
      `Instructor verification could not be completed (status ${parsed.status}).`
  );
}

export interface TeacherEligibilityResult {
  eligible: true;
  alreadyProvisioned: boolean;
  email: string;
  displayName: string;
  teacherCount: number;
}

/**
 * Step 1 of Teacher Sign-Up:
 * Opens Google Sign-In, checks that the email is allowlisted, not a student,
 * and seats are available, keeping teacherAuthFlowActive=true until Step 2
 * (password setup) finishes or is cancelled.
 */
export async function verifyTeacherGoogleEligibility(): Promise<TeacherEligibilityResult> {
  const { auth: firebaseAuth } = assertFirebaseInitialized();

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  teacherAuthFlowActive = true;
  let firebaseUser: User | null = null;
  try {
    const credential = await signInWithPopup(
      firebaseAuth,
      provider,
      browserPopupRedirectResolver
    );
    firebaseUser = credential.user;

    const idToken = await firebaseUser.getIdToken(true);
    const response = await fetch('/api/teacher/check-eligibility', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
    });
    const parsed = await parseApiResponse<TeacherEligibilityResult>(response);

    if (parsed.ok && parsed.data) {
      return parsed.data;
    }

    if (parsed.code && TEACHER_REJECTION_CODES.has(parsed.code)) {
      const rejectionMessage =
        parsed.code === 'UNAUTHORIZED_TEACHER'
          ? 'This Gmail account is not an authorized teacher account. All sign-in details for this attempt have been cleared so you can register as a student later.'
          : parsed.code === 'STUDENT_CANNOT_BECOME_TEACHER'
            ? 'This Gmail account is registered as a student, not an authorized teacher account.'
            : parsed.error ||
              'This Gmail account is not eligible for Teacher Admin access.';
      await cleanupUnauthorizedTeacherGoogleAccount(
        firebaseUser,
        rejectionMessage
      );
    }

    await signOut(firebaseAuth).catch(() => undefined);
    throw new AuthDomainError(
      parsed.code || 'API_UNAVAILABLE',
      parsed.error ||
        `Teacher eligibility check failed (HTTP ${parsed.status}).`
    );
  } catch (err) {
    if (!(err instanceof AuthDomainError)) {
      teacherAuthFlowActive = false;
      if (firebaseUser) {
        await signOut(firebaseAuth).catch(() => undefined);
      }
      throw err;
    }
    teacherAuthFlowActive = false;
    throw err;
  }
}

/**
 * Step 2 of Teacher Sign-Up:
 * Provisions the Teacher Admin account and sets their email/password login credentials.
 */
export async function completeTeacherSignupWithPassword(
  password: string
): Promise<ResolvedAccountState> {
  const { auth: firebaseAuth } = assertFirebaseInitialized();
  const firebaseUser = firebaseAuth.currentUser;
  if (!firebaseUser || !firebaseUser.email) {
    teacherAuthFlowActive = false;
    throw new AuthDomainError(
      'not-authenticated',
      'Verify your authorized Teacher Gmail first.'
    );
  }

  const email = normalizeEmail(firebaseUser.email);
  teacherAuthFlowActive = true;

  try {
    const idToken = await firebaseUser.getIdToken(true);
    const response = await fetch('/api/teacher/provision', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ password }),
    });
    const parsed = await parseApiResponse<{
      passwordConfigured?: boolean;
    }>(response);

    if (!parsed.ok) {
      if (parsed.code && TEACHER_REJECTION_CODES.has(parsed.code)) {
        await cleanupUnauthorizedTeacherGoogleAccount(
          firebaseUser,
          parsed.error || 'Teacher account setup was rejected.'
        );
      }
      throw new AuthDomainError(
        parsed.code || 'API_UNAVAILABLE',
        parsed.error || `Teacher provisioning failed (HTTP ${parsed.status}).`
      );
    }

    if (!parsed.data?.passwordConfigured) {
      const hasPasswordProvider = firebaseUser.providerData.some(
        (p) => p.providerId === 'password'
      );
      if (hasPasswordProvider) {
        await updatePassword(firebaseUser, password);
      } else {
        await linkWithCredential(
          firebaseUser,
          EmailAuthProvider.credential(email, password)
        );
      }
    }

    // Re-authenticate cleanly using the new email + password credentials
    const signedIn = await signInWithEmailAndPassword(firebaseAuth, email, password);
    const verified = await verifyTeacherAuthorization(signedIn.user);

    return {
      role: 'TEACHER_ADMIN',
      canManageTeachers: verified.canManageTeachers,
      studentStatus: null,
    };
  } finally {
    teacherAuthFlowActive = false;
  }
}

export async function cancelTeacherSignupFlow(): Promise<void> {
  teacherAuthFlowActive = false;
  if (auth?.currentUser) {
    await signOut(auth).catch(() => undefined);
  }
}

/**
 * Authenticates an authorized Teacher Admin via Google Sign-In.
 * Maintained for compatibility; standard sign-in uses email & password on /login.
 */
export async function loginTeacherWithGoogle(): Promise<ResolvedAccountState> {
  const { auth: firebaseAuth } = assertFirebaseInitialized();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  teacherAuthFlowActive = true;
  try {
    const credential = await signInWithPopup(
      firebaseAuth,
      provider,
      browserPopupRedirectResolver
    );
    return await completeTeacherGoogleSignIn(credential.user);
  } finally {
    teacherAuthFlowActive = false;
  }
}

/**
 * Registers or signs in an allowlisted Teacher Admin through the trusted backend provisioning endpoint
 * when teacherSignupEnabled is true and seats remain (< 3).
 * Deletes the Firebase Auth record immediately if the Google account is not authorized.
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

  teacherAuthFlowActive = true;
  try {
    const credential = await signInWithPopup(
      firebaseAuth,
      provider,
      browserPopupRedirectResolver
    );
    return await completeTeacherGoogleSignIn(credential.user);
  } finally {
    teacherAuthFlowActive = false;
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

  const accountState = await resolveAccountState(
    refreshedUser,
    Boolean(refreshedUser.emailVerified)
  );
  return {
    emailVerified: refreshedUser.emailVerified,
    accountState,
  };
}

export async function sendStudentPasswordReset(email: string): Promise<void> {
  const { auth: firebaseAuth } = assertFirebaseInitialized();
  await sendPasswordResetEmail(firebaseAuth, normalizeEmail(email));
}
