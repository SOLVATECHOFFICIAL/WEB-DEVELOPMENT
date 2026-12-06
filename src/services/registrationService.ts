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
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { findProgrammePlacement } from '../constants/academicCatalogue';
import { getFirebaseConfigStatus } from '../config/firebaseConfig';
import { auth, db, isFirebaseReady } from '../lib/firebase';
import { normalizeEmail } from '../config/accessControl';
import type {
  AuditLogRecord,
  StudentProfile,
} from '../types/programme';
import { parseApiResponse } from '../utils/apiResponse';
import { AuthDomainError } from '../utils/firebaseErrors';
import { emitAppRefreshEvent } from './apiSubscription';
import { reportRuntimeIssue } from './diagnosticsService';

const REGISTRATION_CACHE_TTL_MS = 15_000;
const MAINTENANCE_CACHE_TTL_MS = 15_000;
const STATUS_VISIBILITY_THROTTLE_MS = 15_000;

let registrationFetchCache: {
  value: { registrationOpen: boolean; adminConfigured: boolean };
  fetchedAt: number;
} | null = null;
let registrationFetchInFlight: Promise<{
  registrationOpen: boolean;
  adminConfigured: boolean;
}> | null = null;

let maintenanceFetchCache: {
  value: {
    maintenanceMode: boolean;
    updatedAt?: string;
    updatedByEmail?: string;
    adminConfigured: boolean;
  };
  fetchedAt: number;
} | null = null;
let maintenanceFetchInFlight: Promise<{
  maintenanceMode: boolean;
  updatedAt?: string;
  updatedByEmail?: string;
  adminConfigured: boolean;
}> | null = null;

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

type ProgrammeSettingsListenerEntry = {
  onSnap: (data: Record<string, unknown> | null) => void;
  onErr: (err: Error) => void;
};

const programmeSettingsSubscribers = new Set<ProgrammeSettingsListenerEntry>();
let sharedProgrammeSettingsUnsub: Unsubscribe | null = null;
let hasLatestProgrammeSettings = false;
let latestProgrammeSettingsData: Record<string, unknown> | null = null;

function subscribeSharedProgrammeSettingsDoc(
  onSnap: (data: Record<string, unknown> | null) => void,
  onErr: (err: Error) => void
): Unsubscribe {
  if (!db) {
    return () => {};
  }

  const entry: ProgrammeSettingsListenerEntry = { onSnap, onErr };
  programmeSettingsSubscribers.add(entry);

  if (hasLatestProgrammeSettings) {
    onSnap(latestProgrammeSettingsData);
  }

  if (!sharedProgrammeSettingsUnsub) {
    sharedProgrammeSettingsUnsub = onSnapshot(
      doc(db, 'applicationSettings', 'programme'),
      (snapshot) => {
        hasLatestProgrammeSettings = true;
        latestProgrammeSettingsData = snapshot.exists()
          ? (snapshot.data() as Record<string, unknown>)
          : null;
        for (const sub of programmeSettingsSubscribers) {
          sub.onSnap(latestProgrammeSettingsData);
        }
      },
      (err) => {
        for (const sub of programmeSettingsSubscribers) {
          sub.onErr(err);
        }
      }
    );
  }

  return () => {
    programmeSettingsSubscribers.delete(entry);
    if (programmeSettingsSubscribers.size === 0 && sharedProgrammeSettingsUnsub) {
      sharedProgrammeSettingsUnsub();
      sharedProgrammeSettingsUnsub = null;
      hasLatestProgrammeSettings = false;
      latestProgrammeSettingsData = null;
    }
  };
}

export async function fetchRegistrationStatus(
  force = false
): Promise<{
  registrationOpen: boolean;
  adminConfigured: boolean;
}> {
  const now = Date.now();
  if (
    !force &&
    registrationFetchCache &&
    now - registrationFetchCache.fetchedAt < REGISTRATION_CACHE_TTL_MS
  ) {
    return registrationFetchCache.value;
  }

  if (registrationFetchInFlight) {
    return registrationFetchInFlight;
  }

  registrationFetchInFlight = (async () => {
    try {
      const response = await fetch('/api/registration/status', {
        cache: 'no-store',
      });
      const parsed = await parseApiResponse<{
        registrationOpen: boolean;
        adminConfigured: boolean;
      }>(response);
      if (parsed.ok && parsed.data) {
        registrationFetchCache = { value: parsed.data, fetchedAt: Date.now() };
        return parsed.data;
      }
      reportRuntimeIssue(
        'registration-status-api',
        'api',
        'GET /api/registration/status failed',
        parsed.error || `HTTP ${parsed.status}`,
        'Check server.ts /api/registration/status and Firebase Admin configuration.'
      );
    } catch (err) {
      reportRuntimeIssue(
        'registration-status-api',
        'api',
        'GET /api/registration/status network error',
        err
      );
    }

    if (db) {
      try {
        const settingsSnap = await getDoc(
          doc(db, 'applicationSettings', 'programme')
        );
        if (settingsSnap.exists()) {
          const val = {
            registrationOpen: settingsSnap.data()?.registrationOpen !== false,
            adminConfigured: false,
          };
          registrationFetchCache = { value: val, fetchedAt: Date.now() };
          return val;
        }
        const val = { registrationOpen: true, adminConfigured: false };
        registrationFetchCache = { value: val, fetchedAt: Date.now() };
        return val;
      } catch (err) {
        reportRuntimeIssue(
          'registration-status-firestore',
          'firestore-rules',
          'Firestore read failed on applicationSettings/programme',
          err,
          'Deploy firestore.rules allowing public get on applicationSettings/programme and verify Cloud Firestore is enabled.'
        );
      }
    }

    return { registrationOpen: false, adminConfigured: false };
  })().finally(() => {
    registrationFetchInFlight = null;
  });

  return registrationFetchInFlight;
}

export function subscribeToRegistrationStatus(
  onUpdate: (status: { registrationOpen: boolean; resolved: boolean }) => void
): Unsubscribe {
  let active = true;
  let fallbackUnsub: Unsubscribe | null = null;
  let lastFetchAt = 0;

  const refreshFromApi = (force = false) => {
    void fetchRegistrationStatus(force)
      .then((status) => {
        if (!active) return;
        lastFetchAt = Date.now();
        onUpdate({ registrationOpen: status.registrationOpen, resolved: true });
        if (!status.adminConfigured && db && !fallbackUnsub) {
          fallbackUnsub = subscribeSharedProgrammeSettingsDoc(
            (data) => {
              if (!active) return;
              onUpdate({
                registrationOpen: data ? data.registrationOpen !== false : true,
                resolved: true,
              });
            },
            () => {
              if (!active) return;
              onUpdate({ registrationOpen: false, resolved: true });
            }
          );
        }
      })
      .catch((err) => {
        if (!active) return;
        reportRuntimeIssue(
          'registration-status-fetch',
          'runtime',
          'Failed to fetch registration status',
          err
        );
        onUpdate({ registrationOpen: false, resolved: true });
      });
  };

  const handleSettingsUpdated = () => {
    registrationFetchCache = null;
    refreshFromApi(true);
  };

  const handleVisibility = () => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      Date.now() - lastFetchAt >= STATUS_VISIBILITY_THROTTLE_MS
    ) {
      refreshFromApi(true);
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('webdev-settings-updated', handleSettingsUpdated);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }

  refreshFromApi(false);

  return () => {
    active = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener(
        'webdev-settings-updated',
        handleSettingsUpdated
      );
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
    if (fallbackUnsub) {
      fallbackUnsub();
      fallbackUnsub = null;
    }
  };
}

export interface MaintenanceStatusSnapshot {
  maintenanceMode: boolean;
  updatedAt?: string;
  updatedByEmail?: string;
  resolved: boolean;
}

export async function fetchMaintenanceStatus(force = false): Promise<{
  maintenanceMode: boolean;
  updatedAt?: string;
  updatedByEmail?: string;
  adminConfigured: boolean;
}> {
  const now = Date.now();
  if (
    !force &&
    maintenanceFetchCache &&
    now - maintenanceFetchCache.fetchedAt < MAINTENANCE_CACHE_TTL_MS
  ) {
    return maintenanceFetchCache.value;
  }

  if (maintenanceFetchInFlight) {
    return maintenanceFetchInFlight;
  }

  maintenanceFetchInFlight = (async () => {
    try {
      const response = await fetch('/api/maintenance/status', {
        cache: 'no-store',
      });
      const parsed = await parseApiResponse<{
        maintenanceMode: boolean;
        updatedAt?: string;
        updatedByEmail?: string;
        adminConfigured: boolean;
      }>(response);
      if (parsed.ok && parsed.data) {
        maintenanceFetchCache = { value: parsed.data, fetchedAt: Date.now() };
        return parsed.data;
      }
    } catch {
      // Non-fatal fallback to Firestore read below
    }

    if (db) {
      try {
        const settingsSnap = await getDoc(
          doc(db, 'applicationSettings', 'programme')
        );
        if (settingsSnap.exists()) {
          const data = settingsSnap.data();
          const val = {
            maintenanceMode: data?.maintenanceMode === true,
            updatedAt:
              typeof data?.maintenanceUpdatedAt === 'string'
                ? data.maintenanceUpdatedAt
                : undefined,
            updatedByEmail:
              typeof data?.maintenanceUpdatedByEmail === 'string'
                ? data.maintenanceUpdatedByEmail
                : undefined,
            adminConfigured: false,
          };
          maintenanceFetchCache = { value: val, fetchedAt: Date.now() };
          return val;
        }
        const val = { maintenanceMode: false, adminConfigured: false };
        maintenanceFetchCache = { value: val, fetchedAt: Date.now() };
        return val;
      } catch {
        // Fall back to default below if rules/network blocked direct read
      }
    }

    return { maintenanceMode: false, adminConfigured: false };
  })().finally(() => {
    maintenanceFetchInFlight = null;
  });

  return maintenanceFetchInFlight;
}

export function subscribeToMaintenanceStatus(
  onUpdate: (status: MaintenanceStatusSnapshot) => void
): Unsubscribe {
  let active = true;
  let fallbackUnsub: Unsubscribe | null = null;
  let lastFetchAt = 0;

  const refreshFromApi = (force = false) => {
    void fetchMaintenanceStatus(force)
      .then((status) => {
        if (!active) return;
        lastFetchAt = Date.now();
        onUpdate({
          maintenanceMode: status.maintenanceMode,
          updatedAt: status.updatedAt,
          updatedByEmail: status.updatedByEmail,
          resolved: true,
        });
        if (!status.adminConfigured && db && !fallbackUnsub) {
          fallbackUnsub = subscribeSharedProgrammeSettingsDoc(
            (data) => {
              if (!active) return;
              onUpdate({
                maintenanceMode: data?.maintenanceMode === true,
                updatedAt:
                  typeof data?.maintenanceUpdatedAt === 'string'
                    ? data.maintenanceUpdatedAt
                    : undefined,
                updatedByEmail:
                  typeof data?.maintenanceUpdatedByEmail === 'string'
                    ? data.maintenanceUpdatedByEmail
                    : undefined,
                resolved: true,
              });
            },
            () => {
              if (!active) return;
              onUpdate({ maintenanceMode: false, resolved: true });
            }
          );
        }
      })
      .catch(() => {
        if (!active) return;
        onUpdate({ maintenanceMode: false, resolved: true });
      });
  };

  const handleSettingsUpdated = () => {
    maintenanceFetchCache = null;
    refreshFromApi(true);
  };

  const handleVisibility = () => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      Date.now() - lastFetchAt >= STATUS_VISIBILITY_THROTTLE_MS
    ) {
      refreshFromApi(true);
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('webdev-settings-updated', handleSettingsUpdated);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }

  refreshFromApi(false);

  return () => {
    active = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener(
        'webdev-settings-updated',
        handleSettingsUpdated
      );
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
    if (fallbackUnsub) {
      fallbackUnsub();
      fallbackUnsub = null;
    }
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
    const missing = getFirebaseConfigStatus().missingFields;
    throw new AuthDomainError(
      'firebase-not-ready',
      missing.length > 0
        ? `Firebase client SDK is not initialized. Missing config fields: ${missing.join(', ')}.`
        : 'Firebase client SDK failed to initialize.'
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

    let parsed: {
      ok: boolean;
      data?: { uid: string; accountStatus: string } | null;
      code?: string;
      error?: string;
    };

    try {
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

      parsed = await parseApiResponse<{
        uid: string;
        accountStatus: string;
      }>(response);
    } catch {
      parsed = {
        ok: false,
        code: 'API_UNAVAILABLE',
        error: 'Registration endpoint unavailable.',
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
      const placement = findProgrammePlacement(
        input.collegeId,
        input.departmentId,
        input.programmeId
      );
      if (!placement) {
        throw new AuthDomainError(
          'INVALID_CATALOGUE_SELECTION',
          'Select a valid college, department, and programme from the academic catalogue.'
        );
      }

      const uid = credential.user.uid;
      const now = new Date().toISOString();
      const initialStatus = credential.user.emailVerified
        ? 'AWAITING_APPROVAL'
        : 'EMAIL_VERIFICATION_PENDING';
      const firstName = input.firstName.trim();
      const middleName = input.middleName?.trim() || '';
      const surname = input.surname.trim();
      const whatsappNumber = input.whatsappNumber.trim();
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

      const batch = writeBatch(db);
      batch.set(
        doc(db, 'users', uid),
        {
          uid,
          email: normalizedEmail,
          normalizedEmail,
          displayName: fullName,
          role: 'STUDENT',
          accountStatus: initialStatus,
          emailVerified: Boolean(credential.user.emailVerified),
          createdAt: now,
          updatedAt: now,
        },
        { merge: true }
      );
      batch.set(doc(db, 'studentProfiles', uid), {
        uid,
        firstName,
        middleName,
        surname,
        fullName,
        whatsappNumber,
        email: normalizedEmail,
        normalizedEmail,
        academic: academicPayload,
        accountStatus: initialStatus,
        createdAt: now,
        updatedAt: now,
      });
      batch.set(doc(db, 'applications', uid), {
        id: uid,
        studentUid: uid,
        firstName,
        middleName,
        surname,
        fullName,
        whatsappNumber,
        email: normalizedEmail,
        normalizedEmail,
        academic: academicPayload,
        status: initialStatus,
        submittedAt: now,
        updatedAt: now,
      });
      await batch.commit();

      return { uid, accountStatus: initialStatus };
    }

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

export async function fetchAllStudentProfiles(
  forceRefresh = false
): Promise<StudentProfile[]> {
  if (auth?.currentUser) {
    try {
      const idToken = await auth.currentUser.getIdToken();
      const response = await fetch(
        forceRefresh ? '/api/teacher/students?refresh=1' : '/api/teacher/students',
        {
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
          cache: 'no-store',
        }
      );
      const parsed = await parseApiResponse<{
        students?: StudentProfile[];
      }>(response);
      if (parsed.ok && Array.isArray(parsed.data?.students)) {
        return parsed.data.students;
      }
    } catch {
      // Fall through to bounded Firestore fallback below
    }
  }
  if (!db) return [];
  const snapshot = await getDocs(
    query(collection(db, 'studentProfiles'), limit(400))
  );
  const items = snapshot.docs.map((docSnap) => ({
    ...(docSnap.data() as StudentProfile),
    uid: docSnap.id,
  }));
  items.sort((a, b) => {
    const tsA = Date.parse(a.createdAt || a.updatedAt || '') || 0;
    const tsB = Date.parse(b.createdAt || b.updatedAt || '') || 0;
    if (tsB !== tsA) return tsB - tsA;
    return (b.createdAt || b.updatedAt || '').localeCompare(
      a.createdAt || a.updatedAt || ''
    );
  });
  return items;
}

export async function fetchRecentAuditLogs(
  forceRefresh = false
): Promise<AuditLogRecord[]> {
  if (auth?.currentUser) {
    try {
      const idToken = await auth.currentUser.getIdToken();
      const response = await fetch(
        forceRefresh
          ? '/api/teacher/audit-logs?refresh=1'
          : '/api/teacher/audit-logs',
        {
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
          cache: 'no-store',
        }
      );
      const parsed = await parseApiResponse<{
        logs?: AuditLogRecord[];
      }>(response);
      if (parsed.ok && Array.isArray(parsed.data?.logs)) {
        const items = [...parsed.data.logs];
        items.sort((a, b) => {
          const tsA = Date.parse(a.timestamp || '') || 0;
          const tsB = Date.parse(b.timestamp || '') || 0;
          if (tsB !== tsA) return tsB - tsA;
          return (b.timestamp || '').localeCompare(a.timestamp || '');
        });
        return items;
      }
    } catch {
      // Fall through to bounded Firestore fallback below
    }
  }
  if (!db) return [];
  const q = query(
    collection(db, 'auditLogs'),
    orderBy('timestamp', 'desc'),
    limit(50)
  );
  const snapshot = await getDocs(q);
  const items = snapshot.docs.map((docSnap) => ({
    ...(docSnap.data() as AuditLogRecord),
    id: docSnap.id,
  }));
  items.sort((a, b) => {
    const tsA = Date.parse(a.timestamp || '') || 0;
    const tsB = Date.parse(b.timestamp || '') || 0;
    if (tsB !== tsA) return tsB - tsA;
    return (b.timestamp || '').localeCompare(a.timestamp || '');
  });
  return items;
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
  let parsed: {
    ok: boolean;
    data?: {
      studentUid: string;
      accountStatus: string;
      studentId?: string;
    } | null;
    code?: string;
    error?: string;
  };

  try {
    const response = await fetch('/api/teacher/decision', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params),
    });

    parsed = await parseApiResponse<{
      studentUid: string;
      accountStatus: string;
      studentId?: string;
    }>(response);
  } catch {
    parsed = {
      ok: false,
      code: 'API_UNAVAILABLE',
      error: 'Decision endpoint unavailable.',
    };
  }

  if (parsed.ok && parsed.data) {
    emitAppRefreshEvent('webdev-students-updated');
    emitAppRefreshEvent('webdev-audit-logs-updated');
    return parsed.data;
  }

  if (
    (parsed.code === 'ADMIN_NOT_CONFIGURED' ||
      parsed.code === 'API_UNAVAILABLE') &&
    db
  ) {
    const studentRef = doc(db, 'studentProfiles', params.studentUid);
    const userRef = doc(db, 'users', params.studentUid);
    const appRef = doc(db, 'applications', params.studentUid);

    const [studentSnap, appSnap] = await Promise.all([
      getDoc(studentRef),
      getDoc(appRef),
    ]);

    if (!studentSnap.exists()) {
      throw new AuthDomainError(
        'STUDENT_NOT_FOUND',
        'Student profile record was not found.'
      );
    }

    const studentData = studentSnap.data() as StudentProfile;
    const currentStatus = studentData.accountStatus;
    const reason = (params.reason || '').trim();

    if (
      (params.action === 'REJECT' ||
        params.action === 'REVERSE_REJECTION' ||
        params.action === 'SUSPEND') &&
      reason.length < 3
    ) {
      throw new AuthDomainError(
        'REASON_REQUIRED',
        'Provide a clear administrative reason for this action.'
      );
    }

    let nextStatus = currentStatus;
    let assignedStudentId = studentData.studentId;

    switch (params.action) {
      case 'APPROVE': {
        if (currentStatus !== 'AWAITING_APPROVAL') {
          throw new AuthDomainError(
            'INVALID_TRANSITION',
            'Only applications awaiting approval after email verification can be approved directly.'
          );
        }
        nextStatus = 'APPROVED';
        if (!assignedStudentId) {
          const latestStudentsSnap = await getDocs(
            query(
              collection(db, 'studentProfiles'),
              orderBy('studentId', 'desc'),
              limit(5)
            )
          );
          let maxSequence = 0;
          for (const docSnap of latestStudentsSnap.docs) {
            const idVal = docSnap.data()?.studentId;
            if (typeof idVal === 'string') {
              const match = /^WEBDEV-(\d+)$/i.exec(idVal.trim());
              if (match) {
                const num = Number(match[1]);
                if (Number.isFinite(num) && num > maxSequence) {
                  maxSequence = num;
                }
              }
            }
          }
          assignedStudentId = `WEBDEV-${String(maxSequence + 1).padStart(5, '0')}`;
        }
        break;
      }
      case 'REJECT':
        if (currentStatus !== 'AWAITING_APPROVAL') {
          throw new AuthDomainError(
            'INVALID_TRANSITION',
            'Only applications awaiting approval can be rejected.'
          );
        }
        nextStatus = 'REJECTED';
        break;
      case 'REVERSE_REJECTION':
        if (currentStatus !== 'REJECTED') {
          throw new AuthDomainError(
            'INVALID_TRANSITION',
            'Only rejected applications can undergo rejection reversal.'
          );
        }
        nextStatus = 'AWAITING_APPROVAL';
        break;
      case 'SUSPEND':
        if (currentStatus !== 'APPROVED') {
          throw new AuthDomainError(
            'INVALID_TRANSITION',
            'Only approved student participants can be suspended.'
          );
        }
        nextStatus = 'SUSPENDED';
        break;
      case 'RESTORE':
        if (currentStatus !== 'SUSPENDED') {
          throw new AuthDomainError(
            'INVALID_TRANSITION',
            'Only suspended student accounts can be restored.'
          );
        }
        nextStatus = 'APPROVED';
        break;
    }

    const now = new Date().toISOString();
    const statusReasonValue =
      params.action === 'APPROVE' || params.action === 'RESTORE' ? '' : reason;

    const batch = writeBatch(db);
    batch.set(
      studentRef,
      {
        accountStatus: nextStatus,
        ...(assignedStudentId ? { studentId: assignedStudentId } : {}),
        statusReason: statusReasonValue,
        reviewedByUid: auth.currentUser.uid,
        reviewedAt: now,
        updatedAt: now,
      },
      { merge: true }
    );
    batch.set(
      userRef,
      {
        accountStatus: nextStatus,
        ...(assignedStudentId ? { studentId: assignedStudentId } : {}),
        updatedAt: now,
      },
      { merge: true }
    );
    if (appSnap.exists()) {
      batch.set(
        appRef,
        {
          status: nextStatus,
          ...(assignedStudentId ? { studentId: assignedStudentId } : {}),
          reviewNotes: statusReasonValue,
          reviewedByUid: auth.currentUser.uid,
          reviewedAt: now,
          updatedAt: now,
        },
        { merge: true }
      );
    }

    const noteRef = doc(collection(db, 'notifications'));
    const statusNotificationCopy: Record<
      TeacherDecisionAction,
      { title: string; body: string; route: string }
    > = {
      APPROVE: {
        title: 'Application Approved — Welcome to WEBDEV',
        body: assignedStudentId
          ? `Your WEBDEV account is now active. Assigned Student ID: ${assignedStudentId}.`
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
    const info = statusNotificationCopy[params.action];
    batch.set(noteRef, {
      id: noteRef.id,
      userId: params.studentUid,
      title: info.title,
      body: info.body,
      category: 'application',
      eventType: `application_${params.action.toLowerCase()}`,
      actionRoute: info.route,
      dedupeKey: `app_decision_${params.action}_${params.studentUid}_${now}`,
      read: false,
      createdAt: now,
    });

    await batch.commit();

    emitAppRefreshEvent('webdev-students-updated');
    emitAppRefreshEvent('webdev-audit-logs-updated');
    return {
      studentUid: params.studentUid,
      accountStatus: nextStatus,
      studentId: assignedStudentId,
    };
  }

  throw new AuthDomainError(
    parsed.code || 'decision-failed',
    parsed.error || 'Failed to process administrative decision.'
  );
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
    registrationFetchCache = {
      value: { registrationOpen: parsed.data.registrationOpen, adminConfigured: true },
      fetchedAt: Date.now(),
    };
    emitAppRefreshEvent('webdev-settings-updated');
    emitAppRefreshEvent('webdev-audit-logs-updated');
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
    registrationFetchCache = null;
    emitAppRefreshEvent('webdev-settings-updated');
    emitAppRefreshEvent('webdev-audit-logs-updated');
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

export async function updateMaintenanceSetting(
  maintenanceMode: boolean
): Promise<{
  maintenanceMode: boolean;
  updatedAt: string;
  updatedByEmail?: string;
}> {
  if (!auth?.currentUser) {
    throw new AuthDomainError(
      'not-authenticated',
      'Sign in as an authorized Teacher Admin first.'
    );
  }

  const idToken = await auth.currentUser.getIdToken(true);
  let parsed: {
    ok: boolean;
    data?: {
      maintenanceMode: boolean;
      updatedAt: string;
      updatedByEmail?: string;
    } | null;
    code?: string;
    error?: string;
  };

  try {
    const response = await fetch('/api/teacher/maintenance-setting', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ maintenanceMode: Boolean(maintenanceMode) }),
    });

    parsed = await parseApiResponse<{
      maintenanceMode: boolean;
      updatedAt: string;
      updatedByEmail?: string;
    }>(response);
  } catch {
    parsed = {
      ok: false,
      code: 'API_UNAVAILABLE',
      error: 'Maintenance setting endpoint unavailable.',
    };
  }

  if (parsed.ok && parsed.data) {
    maintenanceFetchCache = {
      value: {
        maintenanceMode: parsed.data.maintenanceMode,
        updatedAt: parsed.data.updatedAt,
        updatedByEmail: parsed.data.updatedByEmail,
        adminConfigured: true,
      },
      fetchedAt: Date.now(),
    };
    emitAppRefreshEvent('webdev-settings-updated');
    emitAppRefreshEvent('webdev-audit-logs-updated');
    return parsed.data;
  }

  if (
    (parsed.code === 'ADMIN_NOT_CONFIGURED' ||
      parsed.code === 'API_UNAVAILABLE') &&
    db
  ) {
    const now = new Date().toISOString();
    const actorEmail = auth.currentUser.email?.trim().toLowerCase() || '';
    await setDoc(
      doc(db, 'applicationSettings', 'programme'),
      {
        id: 'programme',
        programmeName: 'WEBDEV — Web Development Skill Acquisition Programme',
        maintenanceMode: Boolean(maintenanceMode),
        maintenanceUpdatedAt: now,
        maintenanceUpdatedByUid: auth.currentUser.uid,
        ...(actorEmail ? { maintenanceUpdatedByEmail: actorEmail } : {}),
        updatedAt: now,
        updatedByUid: auth.currentUser.uid,
      },
      { merge: true }
    );
    maintenanceFetchCache = null;
    emitAppRefreshEvent('webdev-settings-updated');
    emitAppRefreshEvent('webdev-audit-logs-updated');
    return {
      maintenanceMode: Boolean(maintenanceMode),
      updatedAt: now,
      ...(actorEmail ? { updatedByEmail: actorEmail } : {}),
    };
  }

  throw new AuthDomainError(
    parsed.code || 'maintenance-setting-update-failed',
    parsed.error || 'Failed to update maintenance mode.'
  );
}
