import {
  createUserWithEmailAndPassword,
  deleteUser,
  sendEmailVerification,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
} from 'firebase/firestore';
import { auth, db, isFirebaseReady } from '../lib/firebase';
import { normalizeEmail } from '../config/accessControl';
import type {
  AuditLogRecord,
  StudentProfile,
} from '../types/programme';
import { AuthDomainError } from '../utils/firebaseErrors';

export interface StudentRegistrationInput {
  firstName: string;
  middleName?: string;
  surname: string;
  whatsappNumber: string;
  email: string;
  password: string;
  collegeId: string;
  departmentId: string;
  programmeId: string;
}

export type TeacherDecisionAction =
  | 'APPROVE'
  | 'REJECT'
  | 'REVERSE_REJECTION'
  | 'SUSPEND'
  | 'RESTORE';

export async function fetchRegistrationStatus(): Promise<{
  registrationOpen: boolean;
  adminConfigured: boolean;
}> {
  try {
    const response = await fetch('/api/registration/status');
    if (response.ok) {
      return (await response.json()) as {
        registrationOpen: boolean;
        adminConfigured: boolean;
      };
    }
  } catch {
    // Fall back to Firestore direct read when available
  }

  if (db) {
    try {
      const settingsSnap = await getDoc(
        doc(db, 'applicationSettings', 'programme')
      );
      if (settingsSnap.exists()) {
        return {
          registrationOpen: settingsSnap.data()?.registrationOpen !== false,
          adminConfigured: false,
        };
      }
    } catch {
      // Ignore if rules deny or document absent
    }
  }

  return { registrationOpen: true, adminConfigured: false };
}

export async function submitStudentRegistration(
  input: StudentRegistrationInput
): Promise<{ uid: string; accountStatus: string }> {
  if (!isFirebaseReady || !auth) {
    throw new AuthDomainError(
      'firebase-not-ready',
      'Registration is temporarily unavailable. Please try again later.'
    );
  }

  const statusCheck = await fetchRegistrationStatus();
  if (!statusCheck.registrationOpen) {
    throw new AuthDomainError(
      'registration-closed',
      'Registration is currently closed. Please check back later.'
    );
  }

  const normalizedEmail = normalizeEmail(input.email);
  const fullName = [
    input.firstName.trim(),
    input.middleName?.trim() || '',
    input.surname.trim(),
  ]
    .filter(Boolean)
    .join(' ');

  const credential = await createUserWithEmailAndPassword(
    auth,
    normalizedEmail,
    input.password
  );

  try {
    await updateProfile(credential.user, { displayName: fullName });
    await sendEmailVerification(credential.user);
    const idToken = await credential.user.getIdToken(true);

    const response = await fetch('/api/registration/submit', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        firstName: input.firstName.trim(),
        middleName: input.middleName?.trim() || '',
        surname: input.surname.trim(),
        whatsappNumber: input.whatsappNumber.trim(),
        email: normalizedEmail,
        collegeId: input.collegeId,
        departmentId: input.departmentId,
        programmeId: input.programmeId,
      }),
    });

    if (!response.ok) {
      const errorBody = (await response.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
      };
      // Roll back newly created Firebase Auth user so orphaned unbacked accounts are not left behind
      try {
        await deleteUser(credential.user);
      } catch {
        // Best-effort cleanup
      }
      throw new AuthDomainError(
        errorBody.code || 'registration-submit-failed',
        errorBody.error ||
          'Unable to submit your registration right now. Please try again.'
      );
    }

    return (await response.json()) as { uid: string; accountStatus: string };
  } catch (error) {
    if (error instanceof AuthDomainError) {
      throw error;
    }
    try {
      await deleteUser(credential.user);
    } catch {
      // Best-effort cleanup
    }
    throw error;
  }
}

export async function fetchStudentProfile(
  uid: string
): Promise<StudentProfile | null> {
  if (!db) return null;
  const snap = await getDoc(doc(db, 'studentProfiles', uid));
  if (!snap.exists()) return null;
  return snap.data() as StudentProfile;
}

export async function fetchAllStudentProfiles(): Promise<StudentProfile[]> {
  if (!db) return [];
  const q = query(
    collection(db, 'studentProfiles'),
    orderBy('createdAt', 'desc')
  );
  const snapshot = await getDocs(q);
  return snapshot.docs.map((docSnap) => docSnap.data() as StudentProfile);
}

export async function fetchRecentAuditLogs(): Promise<AuditLogRecord[]> {
  if (!db) return [];
  const q = query(
    collection(db, 'auditLogs'),
    orderBy('timestamp', 'desc'),
    limit(25)
  );
  const snapshot = await getDocs(q);
  return snapshot.docs.map((docSnap) => docSnap.data() as AuditLogRecord);
}

export async function submitTeacherDecision(params: {
  studentUid: string;
  action: TeacherDecisionAction;
  reason?: string;
}): Promise<{
  studentUid: string;
  accountStatus: string;
  studentId?: string;
}> {
  if (!auth?.currentUser) {
    throw new AuthDomainError(
      'not-authenticated',
      'Sign in as an authorized Teacher Admin first.'
    );
  }

  const idToken = await auth.currentUser.getIdToken(true);
  const response = await fetch('/api/teacher/decision', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });

  if (!response.ok) {
    const errorBody = (await response.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
    };
    throw new AuthDomainError(
      errorBody.code || 'decision-failed',
      errorBody.error || 'Failed to process administrative decision.'
    );
  }

  return (await response.json()) as {
    studentUid: string;
    accountStatus: string;
    studentId?: string;
  };
}

export async function updateRegistrationSetting(
  registrationOpen: boolean
): Promise<{ registrationOpen: boolean; updatedAt: string }> {
  if (!auth?.currentUser) {
    throw new AuthDomainError(
      'not-authenticated',
      'Sign in as an authorized Teacher Admin first.'
    );
  }

  const idToken = await auth.currentUser.getIdToken(true);
  const response = await fetch('/api/teacher/registration-setting', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ registrationOpen }),
  });

  if (!response.ok) {
    const errorBody = (await response.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
    };
    throw new AuthDomainError(
      errorBody.code || 'setting-update-failed',
      errorBody.error || 'Failed to update registration availability setting.'
    );
  }

  return (await response.json()) as {
    registrationOpen: boolean;
    updatedAt: string;
  };
}
