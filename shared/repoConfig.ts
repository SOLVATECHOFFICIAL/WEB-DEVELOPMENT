/**
 * Shared public/non-secret Firebase & site repository configuration for WEBDEV.
 *
 * Resolution strategy:
 * - Reads runtime/build environment variables (Netlify / local .env) first,
 *   then falls back to committed repository defaults when an env var is unset.
 * - Never store private server secrets (such as FIREBASE_SERVICE_ACCOUNT_JSON,
 *   FIREBASE_PRIVATE_KEY, or FIREBASE_CLIENT_EMAIL) in this file.
 */
export const GITHUB_REPO_PUBLIC_CONFIG = {
  VITE_FIREBASE_API_KEY: 'AIzaSyDnPX2z9JXmveRnUQwM8r9144wtOp2Hex4',
  VITE_FIREBASE_AUTH_DOMAIN: 'sap-webdevelopment.firebaseapp.com',
  VITE_FIREBASE_DATABASE_URL:
    'https://sap-webdevelopment-default-rtdb.firebaseio.com',
  VITE_FIREBASE_PROJECT_ID: 'sap-webdevelopment',
  VITE_FIREBASE_STORAGE_BUCKET: 'sap-webdevelopment.firebasestorage.app',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '539783657589',
  VITE_FIREBASE_APP_ID: '1:539783657589:web:08ca66c21b976a8bd1e03c',
  VITE_FIREBASE_MEASUREMENT_ID: '',
  VITE_FIREBASE_VAPID_KEY: '',
  VITE_GOOGLE_SITE_VERIFICATION: '',
  VITE_SITE_URL: '',
} as const;

export function normalizeConfigString(value: unknown): string {
  if (typeof value !== 'string') return '';
  let trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower === 'undefined' || lower === 'null') {
    return '';
  }
  return trimmed;
}

/**
 * Checks committed repository (GitHub) defaults first, then falls back
 * to deployment environment values when absent.
 */
export function resolveRepoFirstConfig(
  githubValue: unknown,
  ...envValues: unknown[]
): string {
  const fromRepo = normalizeConfigString(githubValue);
  if (fromRepo) {
    return fromRepo;
  }

  for (const envValue of envValues) {
    const normalized = normalizeConfigString(envValue);
    if (normalized) {
      return normalized;
    }
  }

  return '';
}

/**
 * Checks deployment environment overrides (Netlify / Vite) first and falls
 * back to the committed repository (GitHub) default when absent.
 */
export function resolveEnvThenRepoConfig(
  envValues: unknown[],
  githubFallback: unknown
): string {
  for (const envValue of envValues) {
    const normalized = normalizeConfigString(envValue);
    if (normalized) {
      return normalized;
    }
  }

  return normalizeConfigString(githubFallback);
}
