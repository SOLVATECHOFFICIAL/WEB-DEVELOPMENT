import {
  getAdminConfigurationMessage,
  getAdminServices,
  getGlobalStorageServices,
} from './firebaseAdmin.js';
import {
  getCachedActiveTeachers,
  getCachedAllTeacherProfiles,
  getCachedAuthorizedTeachers,
  getCachedProgrammeSettings,
  getCachedStudentProfileByUid,
  invalidateActiveTeachersCache,
  invalidateAuthorizedTeachersCache,
  prependCachedAuditLog,
  signalLiveDashboardField,
  upsertCachedProgrammeSettings,
} from './firestoreCache.js';
import { HttpRouteError } from './registrationHandlers.js';
import {
  getResolvedServerFirestoreDatabaseId,
  getResolvedServerProjectId,
} from './repoServerConfig.js';
import {
  MAX_TEACHER_ACCOUNTS,
  SUPERTECH_OFFICIAL_EMAIL,
  getConfiguredTeacherEmails,
  isEmailAllowlisted,
  isSupertechOfficialEmail,
  verifyFirebaseUserFromIdToken,
  verifyTeacherFromIdToken,
} from './teacherAuth.js';

function requireAdmin() {
  const admin = getAdminServices();
  if (!admin) {
    throw new HttpRouteError(
      503,
      'ADMIN_NOT_CONFIGURED',
      getAdminConfigurationMessage()
    );
  }
  return admin;
}

function getAuditDb() {
  return getGlobalStorageServices()?.globalDb ?? requireAdmin().db;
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
    const [settingsRes, activeTeachers] = await Promise.all([
      getCachedProgrammeSettings(admin.db),
      getCachedActiveTeachers(admin.db),
    ]);

    const currentCount = activeTeachers.length;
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

    const storedSetting = settingsRes.exists
      ? settingsRes.data?.teacherSignupEnabled
      : undefined;

    // When 0 active teachers exist yet, keep first-admin onboarding open so the initial admin can sign in.
    const effectiveEnabled =
      currentCount === 0
        ? true
        : typeof storedSetting === 'boolean'
          ? storedSetting
          : false;

    return {
      teacherSignupEnabled: effectiveEnabled,
      seatsFull: false,
      maxTeachers: MAX_TEACHER_ACCOUNTS,
      teacherCount: currentCount,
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
  }

  return {
    teacherSignupEnabled: true,
    seatsFull: false,
    maxTeachers: MAX_TEACHER_ACCOUNTS,
    adminConfigured: false,
  };
}

const PASSWORD_LOWER = /[a-z]/;
const PASSWORD_UPPER = /[A-Z]/;
const PASSWORD_DIGIT = /\d/;

function validateTeacherPasswordInput(raw: unknown): string {
  if (typeof raw !== 'string' || !raw) {
    throw new HttpRouteError(
      400,
      'VALIDATION_ERROR',
      'Create a password to finish setting up your teacher account.'
    );
  }
  if (
    raw.length < 8 ||
    raw.length > 128 ||
    !PASSWORD_LOWER.test(raw) ||
    !PASSWORD_UPPER.test(raw) ||
    !PASSWORD_DIGIT.test(raw)
  ) {
    throw new HttpRouteError(
      400,
      'VALIDATION_ERROR',
      'Password must be at least 8 characters and include uppercase, lowercase, and a number.'
    );
  }
  return raw;
}

export async function handleCheckTeacherEligibility(idToken: string): Promise<{
  eligible: true;
  alreadyProvisioned: boolean;
  email: string;
  displayName: string;
  teacherCount: number;
}> {
  const { db } = requireAdmin();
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
      'Teacher Admin verification requires Google Sign-In.'
    );
  }

  const allowlisted = await isEmailAllowlisted(user.email, idToken);
  if (!allowlisted) {
    throw new HttpRouteError(
      403,
      'UNAUTHORIZED_TEACHER',
      'This Google account is not authorized as a teacher account.'
    );
  }

  const [studentRes, userSnap, settingsRes, allTeachers] =
    await Promise.all([
      getCachedStudentProfileByUid(db, user.uid),
      db.collection('users').doc(user.uid).get(),
      getCachedProgrammeSettings(db),
      getCachedAllTeacherProfiles(db),
    ]);

  if (
    studentRes.exists ||
    (userSnap.exists && userSnap.data()?.role === 'STUDENT')
  ) {
    throw new HttpRouteError(
      403,
      'STUDENT_CANNOT_BECOME_TEACHER',
      'This Gmail account belongs to a registered student, not a teacher account.'
    );
  }

  const activeTeacherDocs = allTeachers.filter(
    (docItem) => docItem.data?.active === true
  );
  const teacherDoc = allTeachers.find((docItem) => docItem.id === user.uid);
  const currentCount = activeTeacherDocs.length;
  const alreadyProvisioned = Boolean(
    teacherDoc && teacherDoc.data?.active === true
  );

  if (alreadyProvisioned) {
    return {
      eligible: true,
      alreadyProvisioned: true,
      email: user.email,
      displayName: user.displayName,
      teacherCount: currentCount,
    };
  }

  const storedSetting = settingsRes.exists
    ? settingsRes.data?.teacherSignupEnabled
    : undefined;

  const effectiveSignupEnabled =
    currentCount === 0
      ? true
      : typeof storedSetting === 'boolean'
        ? storedSetting
        : false;

  if (!effectiveSignupEnabled) {
    throw new HttpRouteError(
      403,
      'TEACHER_SIGNUP_DISABLED',
      'Instructor registration is currently closed. Please contact the primary administrator to enable onboarding.'
    );
  }

  const activeEmails = new Set(
    activeTeacherDocs
      .map((docItem) => {
        const d = docItem.data;
        const raw =
          typeof d?.normalizedEmail === 'string'
            ? d.normalizedEmail
            : typeof d?.email === 'string'
              ? d.email
              : '';
        return raw.trim().toLowerCase();
      })
      .filter(Boolean)
  );
  const primarySeatReserved = !activeEmails.has(SUPERTECH_OFFICIAL_EMAIL) ? 1 : 0;
  const effectiveOccupiedSeats =
    user.email === SUPERTECH_OFFICIAL_EMAIL
      ? currentCount
      : currentCount + primarySeatReserved;

  if (effectiveOccupiedSeats >= MAX_TEACHER_ACCOUNTS) {
    throw new HttpRouteError(
      403,
      'TEACHER_LIMIT_REACHED',
      'All instructor seats are already allocated.'
    );
  }

  return {
    eligible: true,
    alreadyProvisioned: false,
    email: user.email,
    displayName: user.displayName,
    teacherCount: currentCount,
  };
}

export async function handleProvisionTeacher(
  idToken: string,
  options?: { password?: unknown }
): Promise<{
  uid: string;
  role: 'TEACHER_ADMIN';
  alreadyProvisioned: boolean;
  teacherCount: number;
  passwordConfigured: boolean;
}> {
  const { auth, db, rtdb } = requireAdmin();
  const user = await verifyFirebaseUserFromIdToken(idToken);
  const validatedPassword =
    options && options.password !== undefined
      ? validateTeacherPasswordInput(options.password)
      : null;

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
      'Teacher Admin access requires Google Sign-In.'
    );
  }

  const allowlisted = await isEmailAllowlisted(user.email, idToken);
  if (!allowlisted) {
    throw new HttpRouteError(
      403,
      'UNAUTHORIZED_TEACHER',
      'This Google account is not authorized as a teacher account.'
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
      allTeachersSnap,
    ] = await Promise.all([
      tx.get(teacherRef),
      tx.get(studentRef),
      tx.get(userRef),
      tx.get(settingsRef),
      tx.get(db.collection('teacherProfiles')),
    ]);

    if (
      studentSnap.exists ||
      (userSnap.exists && userSnap.data()?.role === 'STUDENT')
    ) {
      throw new HttpRouteError(
        403,
        'STUDENT_CANNOT_BECOME_TEACHER',
        'This Gmail account belongs to a registered student, not a teacher account.'
      );
    }

    const activeTeacherDocs = allTeachersSnap.docs.filter(
      (docSnap) => docSnap.data()?.active === true
    );
    const currentCount = activeTeacherDocs.length;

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
      currentCount === 0
        ? true
        : typeof storedSetting === 'boolean'
          ? storedSetting
          : false;

    if (!effectiveSignupEnabled) {
      throw new HttpRouteError(
        403,
        'TEACHER_SIGNUP_DISABLED',
        'Instructor registration is currently closed. Please contact the primary administrator to enable onboarding.'
      );
    }

    const activeEmails = new Set(
      activeTeacherDocs
        .map((docSnap) => {
          const d = docSnap.data();
          const raw =
            typeof d?.normalizedEmail === 'string'
              ? d.normalizedEmail
              : typeof d?.email === 'string'
                ? d.email
                : '';
          return raw.trim().toLowerCase();
        })
        .filter(Boolean)
    );
    const primarySeatReserved = !activeEmails.has(SUPERTECH_OFFICIAL_EMAIL) ? 1 : 0;
    const effectiveOccupiedSeats =
      user.email === SUPERTECH_OFFICIAL_EMAIL
        ? currentCount
        : currentCount + primarySeatReserved;

    if (effectiveOccupiedSeats >= MAX_TEACHER_ACCOUNTS) {
      throw new HttpRouteError(
        403,
        'TEACHER_LIMIT_REACHED',
        'All instructor seats are already allocated.'
      );
    }

    const nextUids = Array.from(
      new Set([...activeTeacherDocs.map((docSnap) => docSnap.id), user.uid])
    );
    const nextCount = nextUids.length;

    tx.set(teacherRef, {
      uid: user.uid,
      email: user.email,
      normalizedEmail: user.email,
      displayName: user.displayName,
      role: 'TEACHER_ADMIN',
      active: true,
      createdAt: teacherSnap.exists
        ? teacherSnap.data()?.createdAt || now
        : now,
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

    return {
      uid: user.uid,
      role: 'TEACHER_ADMIN' as const,
      alreadyProvisioned: false,
      teacherCount: nextCount,
    };
  });

  if (!txResult.alreadyProvisioned) {
    const auditRef = getAuditDb().collection('auditLogs').doc();
    const auditEntry: Record<string, unknown> = {
      id: auditRef.id,
      action: 'TEACHER_ACCOUNT_PROVISIONED',
      actorUid: user.uid,
      actorEmail: user.email,
      newStatus: 'TEACHER_ADMIN',
      reason: `Provisioned Teacher Admin seat ${txResult.teacherCount} of ${MAX_TEACHER_ACCOUNTS}`,
      timestamp: now,
    };
    await auditRef.set(auditEntry).catch(() => undefined);
    prependCachedAuditLog(auditRef.id, auditEntry);
    invalidateActiveTeachersCache();
    invalidateAuthorizedTeachersCache();
    upsertCachedProgrammeSettings(
      {
        ...(txResult.teacherCount >= MAX_TEACHER_ACCOUNTS
          ? { teacherSignupEnabled: false }
          : {}),
        teacherSeatsFull: txResult.teacherCount >= MAX_TEACHER_ACCOUNTS,
        updatedAt: now,
        updatedByUid: user.uid,
      },
      true
    );
    signalLiveDashboardField(rtdb, { settingsUpdatedAt: Date.now() });
  }

  if (validatedPassword) {
    await auth.updateUser(user.uid, { password: validatedPassword });
  }

  try {
    await rtdb.ref(`authorizedTeachers/${user.uid}`).set(true);
  } catch {
    // Non-fatal if RTDB is temporarily unreachable
  }

  return {
    ...txResult,
    passwordConfigured: Boolean(validatedPassword),
  };
}

export async function handleUpdateTeacherSignupSetting(
  idToken: string,
  teacherSignupEnabled: boolean
): Promise<TeacherSignupStatusResponse & { updatedAt: string }> {
  const { db, rtdb } = requireAdmin();
  const teacher = await verifyTeacherFromIdToken(idToken);
  if (
    !teacher.authorized ||
    teacher.role !== 'TEACHER_ADMIN' ||
    !isSupertechOfficialEmail(teacher.email)
  ) {
    throw new HttpRouteError(
      403,
      'FORBIDDEN_TEACHER_MANAGEMENT',
      'Only the primary administrator can change instructor registration visibility.'
    );
  }
  const now = new Date().toISOString();

  const result = await db.runTransaction(async (tx) => {
    const settingsRef = db.collection('applicationSettings').doc('programme');
    const counterRef = db.collection('systemCounters').doc('teacherAccounts');

    const [settingsSnap, allTeachersSnap] = await Promise.all([
      tx.get(settingsRef),
      tx.get(db.collection('teacherProfiles')),
    ]);

    const activeTeacherDocs = allTeachersSnap.docs.filter(
      (docSnap) => docSnap.data()?.active === true
    );
    const currentCount = activeTeacherDocs.length;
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
      counterRef,
      {
        count: currentCount,
        maxTeachers: MAX_TEACHER_ACCOUNTS,
        uids: activeTeacherDocs.map((docSnap) => docSnap.id),
        updatedAt: now,
      },
      { merge: true }
    );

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

    return {
      previousState,
      response: {
        teacherSignupEnabled: nextValue,
        seatsFull,
        maxTeachers: MAX_TEACHER_ACCOUNTS,
        teacherCount: currentCount,
        adminConfigured: true,
        updatedAt: now,
      },
    };
  });

  const auditRef = getAuditDb().collection('auditLogs').doc();
  const auditEntry: Record<string, unknown> = {
    id: auditRef.id,
    action: result.response.teacherSignupEnabled
      ? 'TEACHER_SIGNUP_ENABLED'
      : 'TEACHER_SIGNUP_DISABLED',
    actorUid: teacher.uid,
    actorEmail: teacher.email,
    previousState: result.previousState,
    newState: result.response.teacherSignupEnabled,
    timestamp: now,
  };
  await auditRef.set(auditEntry).catch(() => undefined);
  prependCachedAuditLog(auditRef.id, auditEntry);
  invalidateActiveTeachersCache();
  upsertCachedProgrammeSettings(
    {
      teacherSignupEnabled: result.response.teacherSignupEnabled,
      teacherSeatsFull: result.response.seatsFull,
      updatedAt: now,
      updatedByUid: teacher.uid,
    },
    true
  );
  signalLiveDashboardField(rtdb, { settingsUpdatedAt: Date.now() });
  return result.response;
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

const ADMIN_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function handleListTeacherAdmins(
  idToken: string
): Promise<TeacherAdminsResponse> {
  const { db } = requireAdmin();
  const caller = await verifyTeacherFromIdToken(idToken);
  if (
    !caller.authorized ||
    caller.role !== 'TEACHER_ADMIN' ||
    !isSupertechOfficialEmail(caller.email)
  ) {
    throw new HttpRouteError(
      403,
      'FORBIDDEN_TEACHER_MANAGEMENT',
      'Only the primary administrator can view instructor access settings.'
    );
  }

  const [teacherProfilesDocs, authorizedDocs, settingsRes] = await Promise.all([
    getCachedAllTeacherProfiles(db),
    getCachedAuthorizedTeachers(db),
    getCachedProgrammeSettings(db),
  ]);

  const envEmails = Array.from(
    new Set([SUPERTECH_OFFICIAL_EMAIL, ...getConfiguredTeacherEmails()])
  );
  const envSet = new Set(envEmails);
  const entryMap = new Map<string, TeacherAdminEntry>();

  let activeTeacherCount = 0;

  for (const docItem of teacherProfilesDocs) {
    const data = docItem.data;
    if (data?.active !== true) continue;
    const rawEmail =
      typeof data.normalizedEmail === 'string'
        ? data.normalizedEmail
        : typeof data.email === 'string'
          ? data.email
          : '';
    const email = rawEmail.trim().toLowerCase();
    if (!email) continue;

    activeTeacherCount += 1;
    entryMap.set(email, {
      uid: docItem.id,
      email,
      displayName:
        typeof data.displayName === 'string' && data.displayName.trim()
          ? data.displayName.trim()
          : undefined,
      status: 'ACTIVE',
      source: envSet.has(email) ? 'ENV' : 'DASHBOARD',
      isSelf: email === caller.email,
      createdAt:
        typeof data.createdAt === 'string' ? data.createdAt : undefined,
      updatedAt:
        typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
    });
  }

  for (const docItem of authorizedDocs) {
    const data = docItem.data;
    if (data?.active !== true) continue;
    const email = (
      typeof data.email === 'string' ? data.email : docItem.id
    )
      .trim()
      .toLowerCase();
    if (!email || entryMap.has(email)) continue;

    entryMap.set(email, {
      email,
      status: 'PENDING',
      source: envSet.has(email) ? 'ENV' : 'DASHBOARD',
      isSelf: email === caller.email,
      updatedAt:
        typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
    });
  }

  for (const email of envEmails) {
    if (!entryMap.has(email)) {
      entryMap.set(email, {
        email,
        status: 'PENDING',
        source: 'ENV',
        isSelf: email === caller.email,
      });
    }
  }

  const admins = Array.from(entryMap.values()).sort((a, b) => {
    const aMs = Date.parse(a.createdAt || a.updatedAt || '');
    const bMs = Date.parse(b.createdAt || b.updatedAt || '');
    const safeAMs = Number.isNaN(aMs) ? 0 : aMs;
    const safeBMs = Number.isNaN(bMs) ? 0 : bMs;
    if (safeBMs !== safeAMs) return safeBMs - safeAMs;
    if (a.status !== b.status) return a.status === 'ACTIVE' ? -1 : 1;
    return a.email.localeCompare(b.email);
  });

  const reservedSeatsCount = admins.length;
  const remainingSeats = Math.max(0, MAX_TEACHER_ACCOUNTS - reservedSeatsCount);

  const storedSetting = settingsRes.exists
    ? settingsRes.data?.teacherSignupEnabled
    : undefined;
  const teacherSignupEnabled =
    activeTeacherCount >= MAX_TEACHER_ACCOUNTS
      ? false
      : activeTeacherCount === 0
        ? true
        : typeof storedSetting === 'boolean'
          ? storedSetting
          : false;

  return {
    maxTeachers: MAX_TEACHER_ACCOUNTS,
    activeTeacherCount,
    reservedSeatsCount,
    remainingSeats,
    teacherSignupEnabled,
    envEmails,
    admins,
  };
}

export async function handleMutateTeacherAdmin(
  idToken: string,
  payload: { action?: unknown; email?: unknown }
): Promise<TeacherAdminsResponse> {
  const { db, rtdb } = requireAdmin();
  const caller = await verifyTeacherFromIdToken(idToken);
  if (
    !caller.authorized ||
    caller.role !== 'TEACHER_ADMIN' ||
    !isSupertechOfficialEmail(caller.email)
  ) {
    throw new HttpRouteError(
      403,
      'FORBIDDEN_TEACHER_MANAGEMENT',
      'Only the primary administrator can manage instructor access.'
    );
  }

  const action =
    payload.action === 'ADD' || payload.action === 'REMOVE'
      ? payload.action
      : null;
  const email =
    typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';

  if (!action) {
    throw new HttpRouteError(400, 'VALIDATION_ERROR', 'Invalid administrative action.');
  }

  if (!email || !ADMIN_EMAIL_REGEX.test(email)) {
    throw new HttpRouteError(
      400,
      'VALIDATION_ERROR',
      'Enter a valid Google email address.'
    );
  }

  const envEmails = Array.from(
    new Set([SUPERTECH_OFFICIAL_EMAIL, ...getConfiguredTeacherEmails()])
  );
  const now = new Date().toISOString();

  if (action === 'ADD') {
    const studentMatches = await db
      .collection('studentProfiles')
      .where('normalizedEmail', '==', email)
      .limit(1)
      .get();

    if (!studentMatches.empty) {
      throw new HttpRouteError(
        409,
        'STUDENT_CANNOT_BECOME_TEACHER',
        'This email is already registered as a student account and cannot be added as a Teacher Admin.'
      );
    }

    await db.runTransaction(async (tx) => {
      const [allTeachersSnap, allAuthorizedSnap, targetAllowSnap] =
        await Promise.all([
          tx.get(db.collection('teacherProfiles')),
          tx.get(db.collection('authorizedTeachers')),
          tx.get(db.collection('authorizedTeachers').doc(email)),
        ]);

      const activeTeacherEmails = new Set<string>();
      for (const docSnap of allTeachersSnap.docs) {
        const data = docSnap.data();
        if (data?.active !== true) continue;
        const docEmail = (
          typeof data.normalizedEmail === 'string'
            ? data.normalizedEmail
            : typeof data.email === 'string'
              ? data.email
              : ''
        )
          .trim()
          .toLowerCase();
        if (docEmail) activeTeacherEmails.add(docEmail);
      }

      if (activeTeacherEmails.has(email)) {
        throw new HttpRouteError(
          409,
          'ALREADY_ADMIN',
          'This email is already an active Teacher Admin.'
        );
      }

      const reservedEmails = new Set<string>(activeTeacherEmails);
      for (const docSnap of allAuthorizedSnap.docs) {
        const data = docSnap.data();
        if (data?.active !== true) continue;
        const docEmail = (
          typeof data.email === 'string' ? data.email : docSnap.id
        )
          .trim()
          .toLowerCase();
        if (docEmail) reservedEmails.add(docEmail);
      }
      for (const envEmail of envEmails) {
        reservedEmails.add(envEmail);
      }

      if (reservedEmails.has(email)) {
        throw new HttpRouteError(
          409,
          'ALREADY_AUTHORIZED',
          'This email is already in the authorized Teacher Admin list.'
        );
      }

      if (reservedEmails.size >= MAX_TEACHER_ACCOUNTS) {
        throw new HttpRouteError(
          409,
          'TEACHER_LIMIT_REACHED',
          'All 3 Teacher Admin seats are currently allocated. Remove an existing admin or pending email first.'
        );
      }

      tx.set(
        db.collection('authorizedTeachers').doc(email),
        {
          email,
          active: true,
          addedByUid: caller.uid,
          addedByEmail: caller.email,
          createdAt: targetAllowSnap.exists
            ? targetAllowSnap.data()?.createdAt || now
            : now,
          updatedAt: now,
        },
        { merge: true }
      );
    });

    const auditRef = getAuditDb().collection('auditLogs').doc();
    const auditEntry: Record<string, unknown> = {
      id: auditRef.id,
      action: 'TEACHER_ADMIN_EMAIL_ADDED',
      actorUid: caller.uid,
      actorEmail: caller.email,
      targetEmail: email,
      timestamp: now,
    };
    await auditRef.set(auditEntry).catch(() => undefined);
    prependCachedAuditLog(auditRef.id, auditEntry);
    invalidateAuthorizedTeachersCache();
    signalLiveDashboardField(rtdb, { settingsUpdatedAt: Date.now() });

    return handleListTeacherAdmins(idToken);
  }

  // action === 'REMOVE'
  if (email === caller.email || isSupertechOfficialEmail(email)) {
    throw new HttpRouteError(
      400,
      'CANNOT_REMOVE_SELF',
      'The primary administrator account cannot be removed.'
    );
  }

  if (envEmails.includes(email)) {
    throw new HttpRouteError(
      400,
      'ENV_ALLOWLIST_LOCKED',
      'This email is configured in server environment settings and cannot be removed here.'
    );
  }

  const removedUid = await db.runTransaction(async (tx) => {
    const allowRef = db.collection('authorizedTeachers').doc(email);
    const counterRef = db.collection('systemCounters').doc('teacherAccounts');
    const settingsRef = db.collection('applicationSettings').doc('programme');

    const [allowSnap, allTeachersSnap] = await Promise.all([
      tx.get(allowRef),
      tx.get(db.collection('teacherProfiles')),
    ]);

    const activeTeachers = allTeachersSnap.docs.filter(
      (docSnap) => docSnap.data()?.active === true
    );
    const matchingTeacherDoc = activeTeachers.find((docSnap) => {
      const data = docSnap.data();
      const docEmail = (
        typeof data.normalizedEmail === 'string'
          ? data.normalizedEmail
          : typeof data.email === 'string'
            ? data.email
            : ''
      )
        .trim()
        .toLowerCase();
      return docEmail === email;
    });

    const isPendingAllowlisted =
      allowSnap.exists && allowSnap.data()?.active === true;

    if (!matchingTeacherDoc && !isPendingAllowlisted) {
      throw new HttpRouteError(
        404,
        'ADMIN_NOT_FOUND',
        'That Teacher Admin email was not found in the active list.'
      );
    }

    if (matchingTeacherDoc && activeTeachers.length <= 1) {
      throw new HttpRouteError(
        409,
        'LAST_ADMIN_PROTECTED',
        'At least one active Teacher Admin account must remain.'
      );
    }

    tx.set(
      allowRef,
      {
        email,
        active: false,
        removedByUid: caller.uid,
        removedByEmail: caller.email,
        updatedAt: now,
      },
      { merge: true }
    );

    if (matchingTeacherDoc) {
      const targetUid = matchingTeacherDoc.id;
      const remainingUids = activeTeachers
        .filter((docSnap) => docSnap.id !== targetUid)
        .map((docSnap) => docSnap.id);

      tx.set(
        db.collection('teacherProfiles').doc(targetUid),
        {
          active: false,
          removedByUid: caller.uid,
          updatedAt: now,
        },
        { merge: true }
      );

      tx.set(
        db.collection('users').doc(targetUid),
        {
          role: 'REMOVED_TEACHER',
          updatedAt: now,
        },
        { merge: true }
      );

      tx.set(
        counterRef,
        {
          count: remainingUids.length,
          maxTeachers: MAX_TEACHER_ACCOUNTS,
          uids: remainingUids,
          updatedAt: now,
        },
        { merge: true }
      );

      tx.set(
        settingsRef,
        {
          teacherSeatsFull: remainingUids.length >= MAX_TEACHER_ACCOUNTS,
          updatedAt: now,
          updatedByUid: caller.uid,
        },
        { merge: true }
      );
    }

    return matchingTeacherDoc ? matchingTeacherDoc.id : null;
  });

  const auditRef = getAuditDb().collection('auditLogs').doc();
  const auditEntry: Record<string, unknown> = {
    id: auditRef.id,
    action: 'TEACHER_ADMIN_EMAIL_REMOVED',
    actorUid: caller.uid,
    actorEmail: caller.email,
    targetEmail: email,
    timestamp: now,
  };
  await auditRef.set(auditEntry).catch(() => undefined);
  prependCachedAuditLog(auditRef.id, auditEntry);
  invalidateActiveTeachersCache();
  invalidateAuthorizedTeachersCache();
  signalLiveDashboardField(rtdb, { settingsUpdatedAt: Date.now() });

  if (removedUid) {
    try {
      await rtdb.ref(`authorizedTeachers/${removedUid}`).remove();
    } catch {
      // Non-fatal if RTDB is temporarily unreachable
    }
  }

  return handleListTeacherAdmins(idToken);
}
