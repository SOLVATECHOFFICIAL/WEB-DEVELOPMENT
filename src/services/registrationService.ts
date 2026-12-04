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
  onSnapshot,
  orderBy,
  query,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, isFirebaseReady } from '../lib/firebase';
import { normalizeEmail } from '../config/accessControl';
import type {
  AuditLogRecord,
  StudentProfile,
} from '../types/programme';
import { parseApiResponse } from '../utils/apiResponse';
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
  let apiSucceeded = false;
  let apiResult: { registrationOpen: boolean; adminConfigured: boolean } | null =
    null;

  try {
    const response = await fetch('/api/registration/status');
    const parsed = await parseApiResponse<{
      registrationOpen: boolean;
      adminConfigured: boolean;
    }>(response);
    if (parsed.ok && parsed.data) {
      apiSucceeded = true;
      apiResult = parsed.data;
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
        const firestoreOpen = settingsSnap.data()?.registrationOpen !== false;
        return {
          registrationOpen:
            apiSucceeded && apiResult
              ? apiResult.registrationOpen && firestoreOpen
              : firestoreOpen,
          adminConfigured: apiResult?.adminConfigured ?? false,
        };
      }
      return apiResult ?? { registrationOpen: true, adminConfigured: false };
    } catch {
      // Fall through to API result or fail-closed
    }
  }

  if (apiSucceeded && apiResult) {
    return apiResult;
  }

  return { registrationOpen: false, adminConfigured: false };
}

export function subscribeToRegistrationStatus(
  onUpdate: (status: { registrationOpen: boolean; resolved: boolean }) => void
): Unsubscribe {
  let active = true;
  let firestoreKnown = false;
  let firestoreOpen = true;
  let apiKnown = false;
  let apiOpen = true;

  const emit = () => {
    if (!active) return;
    if (!firestoreKnown && !apiKnown) return;
    const resolvedOpen =
      (firestoreKnown ? firestoreOpen : true) && (apiKnown ? apiOpen : true);
    onUpdate({ registrationOpen: resolvedOpen, resolved: true });
  };

  void fetchRegistrationStatus()
    .then((status) => {
      apiKnown = true;
      apiOpen = status.registrationOpen;
      emit();
    })
    .catch(() => {
      apiKnown = true;
      apiOpen = false;
      emit();
    });

  if (!db) {
    return () => {
      active = false;
    };
  }

  const unsub = onSnapshot(
    doc(db, 'applicationSettings', 'programme'),
    (snapshot) => {
      firestoreKnown = true;
      firestoreOpen = snapshot.exists()
        ? snapshot.data()?.registrationOpen !== false
        : true;
      emit();
    },
    () => {
      firestoreKnown = true;
      firestoreOpen = false;
      emit();
    }
  );

  return () => {
    active = false;
    unsub();
  };
}

export async function submitStudentRegistration(
  input: StudentRegistrationInput
): Promise<{ uid: string; accountStatus: string }> {
  const statusCheck = await fetchRegistrationStatus();
  if (!statusCheck.registrationOpen) {
    throw new AuthDomainError(
      'registration-closed',
      'The student registration form has been closed.'
    );
  }

  if (!isFirebaseReady || !auth) {
    throw new AuthDomainError(
      'firebase-not-ready',
      'Registration is temporarily unavailable. Please try again later.'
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

    const parsed = await parseApiResponse<{
      uid: string;
      accountStatus: string;
    }>(response);

    if (!parsed.ok || !parsed.data) {
      // Roll back newly created Firebase Auth user so orphaned unbacked accounts are not left behind
      try {
        await deleteUser(credential.user);
      } catch {
        // Best-effort cleanup
      }
      throw new AuthDomainError(
        parsed.code || 'registration-submit-failed',
        parsed.error ||
          'Unable to submit your registration right now. Please try again.'
      );
    }

    return parsed.data;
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

  const parsed = await parseApiResponse<{
    studentUid: string;
    accountStatus: string;
    studentId?: string;
  }>(response);

  if (!parsed.ok || !parsed.data) {
    throw new AuthDomainError(
      parsed.code || 'decision-failed',
      parsed.error || 'Failed to process administrative decision.'
    );
  }

  return parsed.data;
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

  const parsed = await parseApiResponse<{
    registrationOpen: boolean;
    updatedAt: string;
  }>(response);

  if (parsed.ok && parsed.data) {
    return parsed.data;
  }

  if (
    (parsed.code === 'ADMIN_NOT_CONFIGURED' ||
      parsed.code === 'API_UNAVAILABLE') &&
    db
  ) {
    const now = new Date().toISOString();
    await setDoc(
      doc(db, 'applicationSettings', 'programme'),
      {
        id: 'programme',
        programmeName: 'WEBDEV — Web Development Skill Acquisition Programme',
        registrationOpen: Boolean(registrationOpen),
        updatedAt: now,
        updatedByUid: auth.currentUser.uid,
      },
      { merge: true }
    );
    return {
      registrationOpen: Boolean(registrationOpen),
      updatedAt: now,
    };
  }

  throw new AuthDomainError(
    parsed.code || 'setting-update-failed',
    parsed.error || 'Failed to update registration availability setting.'
  );
}
