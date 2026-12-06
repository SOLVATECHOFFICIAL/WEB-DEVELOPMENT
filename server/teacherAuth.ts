import { createHash } from 'node:crypto';
import { getAdminServices } from './firebaseAdmin.js';
import {
  getCachedAllTeacherProfiles,
  isAuthorizedTeacherEmailCached,
} from './firestoreCache.js';
import {
  GITHUB_REPO_SERVER_CONFIG,
  getResolvedServerFirestoreDatabaseId,
  getResolvedServerProjectId,
  getResolvedServerWebApiKey,
  resolveAuthorizedTeacherEmails,
} from './repoServerConfig.js';

export const MAX_TEACHER_ACCOUNTS = 3;
export const SUPERTECH_OFFICIAL_EMAIL = 'solvatechofficial@gmail.com';
export const BOOTSTRAP_TEACHER_EMAIL =
  GITHUB_REPO_SERVER_CONFIG.AUTHORIZED_TEACHER_EMAILS;

const syncedRtdbTeacherUids = new Set<string>();
const TOKEN_CACHE_MAX_TTL_MS = 15_000;
const TOKEN_CACHE_MAX_ENTRIES = 500;

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  signInProvider?: string;
}

const verifiedTokenCache = new Map<
  string,
  { user: VerifiedFirebaseUser; expiresAt: number }
>();
const inFlightTokenVerifications = new Map<
  string,
  Promise<VerifiedFirebaseUser>
>();

export function isSupertechOfficialEmail(email: string | null | undefined): boolean {
  return (email ?? '').trim().toLowerCase() === SUPERTECH_OFFICIAL_EMAIL;
}

export interface TeacherVerificationResult {
  authorized: boolean;
  provisioned: boolean;
  canManageTeachers: boolean;
  role: 'TEACHER_ADMIN' | 'STUDENT';
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  signInProvider?: string;
}

export function getConfiguredTeacherEmails(): string[] {
  return resolveAuthorizedTeacherEmails(
    process.env.AUTHORIZED_TEACHER_EMAILS,
    MAX_TEACHER_ACCOUNTS
  );
}

export async function isEmailAllowlisted(
  normalizedEmail: string,
  idToken?: string
): Promise<boolean> {
  if (normalizedEmail === SUPERTECH_OFFICIAL_EMAIL) {
    return true;
  }

  const envAllowlist = getConfiguredTeacherEmails();
  if (envAllowlist.includes(normalizedEmail)) {
    return true;
  }

  const admin = getAdminServices();
  if (admin) {
    return isAuthorizedTeacherEmailCached(admin.db, normalizedEmail);
  }

  const projectId = getResolvedServerProjectId();
  if (idToken && projectId) {
    try {
      const databaseId = getResolvedServerFirestoreDatabaseId();
      const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(databaseId)}/documents/authorizedTeachers/${encodeURIComponent(
        normalizedEmail
      )}`;
      const response = await fetch(endpoint, {
        method: 'GET',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!response.ok) return false;
      const doc = (await response.json()) as {
        fields?: { active?: { booleanValue?: boolean } };
      };
      return doc.fields?.active?.booleanValue === true;
    } catch {
      return false;
    }
  }

  return false;
}

async function checkProvisionedTeacherProfile(
  uid: string,
  idToken?: string
): Promise<boolean> {
  const admin = getAdminServices();
  if (admin) {
    const teachers = await getCachedAllTeacherProfiles(admin.db);
    const match = teachers.find((item) => item.id === uid);
    return Boolean(
      match &&
        match.data?.active === true &&
        match.data?.role === 'TEACHER_ADMIN'
    );
  }

  const projectId = getResolvedServerProjectId();
  if (idToken && projectId) {
    try {
      const databaseId = getResolvedServerFirestoreDatabaseId();
      const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(databaseId)}/documents/teacherProfiles/${encodeURIComponent(uid)}`;
      const response = await fetch(endpoint, {
        method: 'GET',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!response.ok) return false;
      const doc = (await response.json()) as {
        fields?: {
          active?: { booleanValue?: boolean };
          role?: { stringValue?: string };
        };
      };
      return (
        doc.fields?.active?.booleanValue === true &&
        doc.fields?.role?.stringValue === 'TEACHER_ADMIN'
      );
    } catch {
      return false;
    }
  }

  return false;
}

export async function verifyFirebaseUserFromIdToken(
  idToken: string
): Promise<VerifiedFirebaseUser> {
  const tokenHash = createHash('sha256').update(idToken).digest('hex');
  const now = Date.now();
  const cached = verifiedTokenCache.get(tokenHash);
  if (cached && cached.expiresAt > now) {
    return cached.user;
  }
  if (cached) {
    verifiedTokenCache.delete(tokenHash);
  }

  const existingInFlight = inFlightTokenVerifications.get(tokenHash);
  if (existingInFlight) {
    return existingInFlight;
  }

  const verifyPromise = (async (): Promise<VerifiedFirebaseUser> => {
    const admin = getAdminServices();
    if (admin) {
      const decoded = await Promise.race([
        admin.auth.verifyIdToken(idToken),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error('Firebase ID token verification timed out.')),
            7_000
          )
        ),
      ]);
      if (!decoded.uid || !decoded.email) {
        throw new Error('Authenticated account details were not found.');
      }
      const verified: VerifiedFirebaseUser = {
        uid: decoded.uid,
        email: decoded.email.trim().toLowerCase(),
        displayName:
          typeof decoded.name === 'string' && decoded.name.trim().length > 0
            ? decoded.name.trim()
            : 'WEBDEV Instructor',
        emailVerified: decoded.email_verified === true,
        signInProvider: decoded.firebase?.sign_in_provider,
      };
      const expMs =
        typeof decoded.exp === 'number' ? decoded.exp * 1000 : now + 60_000;
      const ttlMs = Math.min(
        TOKEN_CACHE_MAX_TTL_MS,
        Math.max(1_000, expMs - Date.now() - 5_000)
      );
      if (verifiedTokenCache.size >= TOKEN_CACHE_MAX_ENTRIES) {
        const oldestKey = verifiedTokenCache.keys().next().value;
        if (typeof oldestKey === 'string') {
          verifiedTokenCache.delete(oldestKey);
        }
      }
      verifiedTokenCache.set(tokenHash, {
        user: verified,
        expiresAt: Date.now() + ttlMs,
      });
      return verified;
    }

    const webApiKey = getResolvedServerWebApiKey();
    if (!webApiKey) {
      throw new Error('Firebase server credentials are not configured.');
    }

    const lookupUrl = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
      webApiKey
    )}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7_000);
    let lookupRes: Response;
    try {
      lookupRes = await fetch(lookupUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!lookupRes.ok) {
      throw new Error('Unable to verify Firebase authentication token.');
    }

    const lookupData = (await lookupRes.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        displayName?: string;
        emailVerified?: boolean;
        providerUserInfo?: Array<{ providerId?: string }>;
      }>;
    };

    const account = lookupData.users?.[0];
    if (!account || !account.localId || !account.email) {
      throw new Error('Authenticated account details were not found.');
    }

    const hasGoogleProvider = account.providerUserInfo?.some(
      (item) => item.providerId === 'google.com'
    );

    const verified: VerifiedFirebaseUser = {
      uid: account.localId,
      email: account.email.trim().toLowerCase(),
      displayName: account.displayName?.trim() || 'WEBDEV Instructor',
      emailVerified: account.emailVerified === true,
      signInProvider: hasGoogleProvider ? 'google.com' : undefined,
    };

    if (verifiedTokenCache.size >= TOKEN_CACHE_MAX_ENTRIES) {
      const oldestKey = verifiedTokenCache.keys().next().value;
      if (typeof oldestKey === 'string') {
        verifiedTokenCache.delete(oldestKey);
      }
    }
    verifiedTokenCache.set(tokenHash, {
      user: verified,
      expiresAt: Date.now() + TOKEN_CACHE_MAX_TTL_MS,
    });
    return verified;
  })().finally(() => {
    inFlightTokenVerifications.delete(tokenHash);
  });

  inFlightTokenVerifications.set(tokenHash, verifyPromise);
  return verifyPromise;
}

/**
 * Verifies an existing provisioned Teacher Admin account.
 * Never creates a new teacher profile on login or session checks.
 */
export async function verifyTeacherFromIdToken(
  idToken: string
): Promise<TeacherVerificationResult> {
  const user = await verifyFirebaseUserFromIdToken(idToken);

  if (!user.emailVerified) {
    return {
      authorized: false,
      provisioned: false,
      canManageTeachers: false,
      role: 'STUDENT',
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
      emailVerified: false,
      signInProvider: user.signInProvider,
    };
  }

  const allowlisted = await isEmailAllowlisted(user.email, idToken);
  if (!allowlisted) {
    return {
      authorized: false,
      provisioned: false,
      canManageTeachers: false,
      role: 'STUDENT',
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
      emailVerified: true,
      signInProvider: user.signInProvider,
    };
  }

  const provisioned = await checkProvisionedTeacherProfile(user.uid, idToken);
  const authorized = allowlisted && provisioned;
  const canManageTeachers = authorized && isSupertechOfficialEmail(user.email);

  if (authorized && !syncedRtdbTeacherUids.has(user.uid)) {
    const admin = getAdminServices();
    if (admin) {
      try {
        await admin.rtdb.ref(`authorizedTeachers/${user.uid}`).set(true);
        syncedRtdbTeacherUids.add(user.uid);
      } catch {
        // Non-fatal if RTDB is temporarily unreachable
      }
    }
  }

  return {
    authorized,
    provisioned,
    canManageTeachers,
    role: authorized ? 'TEACHER_ADMIN' : 'STUDENT',
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    emailVerified: true,
    signInProvider: user.signInProvider,
  };
}
