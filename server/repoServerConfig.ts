import {
  CANONICAL_SITE_URL,
  GITHUB_REPO_PUBLIC_CONFIG,
  normalizeConfigString,
  resolveEnvThenRepoConfig,
} from '../shared/repoConfig.js';

/**
 * Server-side configuration defaults (non-secret values only).
 *
 * Reads Render / Node server environment variables first and falls back to
 * committed public defaults when absent. Private Firebase Admin credentials
 * (FIREBASE_SERVICE_ACCOUNT_JSON, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY)
 * must be provided strictly via server environment variables.
 */
export const GITHUB_REPO_SERVER_CONFIG = {
  FIREBASE_PROJECT_ID: GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_PROJECT_ID,
  FIREBASE_DATABASE_URL: GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_DATABASE_URL,
  FIREBASE_WEB_API_KEY: GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_API_KEY,
  SITE_URL: CANONICAL_SITE_URL,
  AUTHORIZED_TEACHER_EMAILS: '',
} as const;

export function getResolvedServerProjectId(): string {
  return resolveEnvThenRepoConfig(
    [process.env.FIREBASE_PROJECT_ID, process.env.VITE_FIREBASE_PROJECT_ID],
    GITHUB_REPO_SERVER_CONFIG.FIREBASE_PROJECT_ID
  );
}

export function getResolvedServerDatabaseUrl(): string {
  return resolveEnvThenRepoConfig(
    [process.env.FIREBASE_DATABASE_URL, process.env.VITE_FIREBASE_DATABASE_URL],
    GITHUB_REPO_SERVER_CONFIG.FIREBASE_DATABASE_URL
  );
}

export function getResolvedServerFirestoreDatabaseId(): string {
  return (
    normalizeConfigString(
      process.env.FIREBASE_FIRESTORE_DATABASE_ID ||
        process.env.FIRESTORE_DATABASE_ID
    ) || '(default)'
  );
}

export function getResolvedServerFirestorePreferRest(): boolean {
  const raw = normalizeConfigString(
    process.env.FIREBASE_FIRESTORE_PREFER_REST ??
      process.env.FIRESTORE_PREFER_REST
  ).toLowerCase();

  if (raw === 'false' || raw === '0' || raw === 'grpc') {
    return false;
  }
  if (raw === 'true' || raw === '1' || raw === 'rest') {
    return true;
  }
  // Backend handlers do not use Firestore .onSnapshot() listeners, so HTTP/1.1 REST
  // avoids gRPC HTTP/2 channel stalls and 60s silent retry loops in cloud containers.
  return true;
}

export function getResolvedServerWebApiKey(): string {
  return resolveEnvThenRepoConfig(
    [process.env.VITE_FIREBASE_API_KEY],
    GITHUB_REPO_SERVER_CONFIG.FIREBASE_WEB_API_KEY
  );
}

export function getResolvedServerSiteUrl(): string {
  return CANONICAL_SITE_URL;
}

export function resolveAuthorizedTeacherEmails(
  envRaw?: string,
  maxAccounts = 3
): string[] {
  const envEmails = normalizeConfigString(envRaw)
    .split(/[\s,;]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0 && entry.includes('@'));

  const repoEmails = normalizeConfigString(
    GITHUB_REPO_SERVER_CONFIG.AUTHORIZED_TEACHER_EMAILS
  )
    .split(/[\s,;]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0 && entry.includes('@'));

  return Array.from(new Set([...envEmails, ...repoEmails])).slice(
    0,
    maxAccounts
  );
}

export function getResolvedSupporterProjectId(): string {
  return normalizeConfigString(process.env.SUPPORTER_FIREBASE_PROJECT_ID);
}

export function getResolvedSupporterDatabaseUrl(): string {
  return normalizeConfigString(process.env.SUPPORTER_FIREBASE_DATABASE_URL);
}

export interface ServerEnvDiagnostics {
  configured: boolean;
  missingRequired: string[];
  supporterConfigured: boolean;
}

export function getServerEnvDiagnostics(): ServerEnvDiagnostics {
  const missingRequired: string[] = [];

  const hasServiceAccountJson =
    normalizeConfigString(process.env.FIREBASE_SERVICE_ACCOUNT_JSON).length > 0;
  const hasIndividualCreds =
    normalizeConfigString(process.env.FIREBASE_CLIENT_EMAIL).length > 0 &&
    normalizeConfigString(process.env.FIREBASE_PRIVATE_KEY).length > 0;

  if (!hasServiceAccountJson && !hasIndividualCreds) {
    missingRequired.push('FIREBASE_SERVICE_ACCOUNT_JSON');
  }

  if (normalizeConfigString(process.env.FIREBASE_PROJECT_ID).length === 0) {
    missingRequired.push('FIREBASE_PROJECT_ID');
  }

  if (
    normalizeConfigString(process.env.AUTHORIZED_TEACHER_EMAILS).length === 0
  ) {
    missingRequired.push('AUTHORIZED_TEACHER_EMAILS');
  }

  const hasSupporterJson =
    normalizeConfigString(process.env.SUPPORTER_FIREBASE_SERVICE_ACCOUNT_JSON)
      .length > 0;
  const hasSupporterSplit =
    normalizeConfigString(process.env.SUPPORTER_FIREBASE_CLIENT_EMAIL).length >
      0 &&
    normalizeConfigString(process.env.SUPPORTER_FIREBASE_PRIVATE_KEY).length >
      0;

  return {
    configured: !missingRequired.includes('FIREBASE_SERVICE_ACCOUNT_JSON'),
    missingRequired,
    supporterConfigured: hasSupporterJson || hasSupporterSplit,
  };
}
