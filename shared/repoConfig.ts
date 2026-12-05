/**
 * Shared public configuration defaults for WEBDEV.
 *
 * Firebase web credentials are loaded strictly from runtime/build environment
 * variables (VITE_FIREBASE_*). Public site URL is locked to the canonical
 * Render production URL. Never store credentials, secrets, or hardcoded keys here.
 */
export const CANONICAL_SITE_URL = 'https://web-development-y1ab.onrender.com';

export const GITHUB_REPO_PUBLIC_CONFIG = {
  VITE_FIREBASE_API_KEY: '',
  VITE_FIREBASE_AUTH_DOMAIN: '',
  VITE_FIREBASE_DATABASE_URL: '',
  VITE_FIREBASE_PROJECT_ID: '',
  VITE_FIREBASE_STORAGE_BUCKET: '',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '',
  VITE_FIREBASE_APP_ID: '',
  VITE_FIREBASE_MEASUREMENT_ID: '',
  VITE_FIREBASE_VAPID_KEY: '',
  VITE_GOOGLE_SITE_VERIFICATION: '',
  VITE_SITE_URL: CANONICAL_SITE_URL,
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
 * Checks deployment environment overrides (Render / Vite) first and falls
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
