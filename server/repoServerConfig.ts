import {
  GITHUB_REPO_PUBLIC_CONFIG,
  normalizeConfigString,
  resolveRepoFirstConfig,
} from '../shared/repoConfig.js';

/**
 * Server-side repository configuration defaults (non-secret values only).
 *
 * Checks committed repository (GitHub) constants first and merges/falls back
 * with Vercel server environment variables. Private Firebase Admin credentials
 * (FIREBASE_SERVICE_ACCOUNT_JSON, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY)
 * must stay strictly in Vercel Environment Variables and never be committed.
 */
export const GITHUB_REPO_SERVER_CONFIG = {
  FIREBASE_PROJECT_ID: GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_PROJECT_ID,
  FIREBASE_DATABASE_URL: GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_DATABASE_URL,
  FIREBASE_WEB_API_KEY: GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_API_KEY,
  SITE_URL: GITHUB_REPO_PUBLIC_CONFIG.VITE_SITE_URL,
  AUTHORIZED_TEACHER_EMAILS: 'solvatechofficial@gmail.com',
} as const;

export function getResolvedServerProjectId(): string {
  return resolveRepoFirstConfig(
    GITHUB_REPO_SERVER_CONFIG.FIREBASE_PROJECT_ID,
    process.env.FIREBASE_PROJECT_ID,
    process.env.VITE_FIREBASE_PROJECT_ID
  );
}

export function getResolvedServerDatabaseUrl(): string {
  return resolveRepoFirstConfig(
    GITHUB_REPO_SERVER_CONFIG.FIREBASE_DATABASE_URL,
    process.env.VITE_FIREBASE_DATABASE_URL,
    process.env.FIREBASE_DATABASE_URL
  );
}

export function getResolvedServerWebApiKey(): string {
  return resolveRepoFirstConfig(
    GITHUB_REPO_SERVER_CONFIG.FIREBASE_WEB_API_KEY,
    process.env.VITE_FIREBASE_API_KEY
  );
}

export function getResolvedServerSiteUrl(): string {
  return resolveRepoFirstConfig(
    GITHUB_REPO_SERVER_CONFIG.SITE_URL,
    process.env.VITE_SITE_URL
  );
}

export function resolveAuthorizedTeacherEmails(
  vercelEnvRaw?: string,
  maxAccounts = 3
): string[] {
  const repoEmails = normalizeConfigString(
    GITHUB_REPO_SERVER_CONFIG.AUTHORIZED_TEACHER_EMAILS
  )
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0 && entry.includes('@'));

  const envEmails = normalizeConfigString(vercelEnvRaw)
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0 && entry.includes('@'));

  return Array.from(new Set([...repoEmails, ...envEmails])).slice(
    0,
    maxAccounts
  );
}
