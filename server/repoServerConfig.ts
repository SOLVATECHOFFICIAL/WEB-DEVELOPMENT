import {
  GITHUB_REPO_PUBLIC_CONFIG,
  normalizeConfigString,
  resolveEnvThenRepoConfig,
} from '../shared/repoConfig.js';

/**
 * Server-side configuration defaults (non-secret values only).
 *
 * Reads Netlify / Node server environment variables first and falls back to
 * committed public defaults when absent. Private Firebase Admin credentials
 * (FIREBASE_SERVICE_ACCOUNT_JSON, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY)
 * must be provided strictly via server environment variables.
 */
export const GITHUB_REPO_SERVER_CONFIG = {
  FIREBASE_PROJECT_ID: GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_PROJECT_ID,
  FIREBASE_DATABASE_URL: GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_DATABASE_URL,
  FIREBASE_WEB_API_KEY: GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_API_KEY,
  SITE_URL: GITHUB_REPO_PUBLIC_CONFIG.VITE_SITE_URL,
  AUTHORIZED_TEACHER_EMAILS: 'solvatechofficial@gmail.com',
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

export function getResolvedServerWebApiKey(): string {
  return resolveEnvThenRepoConfig(
    [process.env.VITE_FIREBASE_API_KEY],
    GITHUB_REPO_SERVER_CONFIG.FIREBASE_WEB_API_KEY
  );
}

export function getResolvedServerSiteUrl(): string {
  return resolveEnvThenRepoConfig(
    [process.env.VITE_SITE_URL, process.env.URL, process.env.DEPLOY_PRIME_URL],
    GITHUB_REPO_SERVER_CONFIG.SITE_URL
  );
}

export function resolveAuthorizedTeacherEmails(
  envRaw?: string,
  maxAccounts = 3
): string[] {
  const envEmails = normalizeConfigString(envRaw)
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0 && entry.includes('@'));

  const repoEmails = normalizeConfigString(
    GITHUB_REPO_SERVER_CONFIG.AUTHORIZED_TEACHER_EMAILS
  )
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0 && entry.includes('@'));

  return Array.from(new Set([...envEmails, ...repoEmails])).slice(
    0,
    maxAccounts
  );
}

export interface ServerEnvDiagnostics {
  configured: boolean;
  missingRequired: string[];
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

  return {
    configured: !missingRequired.includes('FIREBASE_SERVICE_ACCOUNT_JSON'),
    missingRequired,
  };
}
