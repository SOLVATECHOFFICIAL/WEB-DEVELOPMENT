import {
  GITHUB_REPO_PUBLIC_CONFIG,
  normalizeConfigString,
  resolveRepoFirstConfig,
} from '../../shared/repoConfig';

const FALLBACK_SITE_URL = GITHUB_REPO_PUBLIC_CONFIG.VITE_SITE_URL;

function normalizeBaseUrl(raw?: string): string {
  const trimmed = normalizeConfigString(raw).replace(/\/+$/, '');
  if (!trimmed) return FALLBACK_SITE_URL;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function getSiteBaseUrl(): string {
  const configuredUrl = resolveRepoFirstConfig(
    GITHUB_REPO_PUBLIC_CONFIG.VITE_SITE_URL,
    import.meta.env.VITE_SITE_URL
  );
  if (configuredUrl.length > 0) {
    return normalizeBaseUrl(configuredUrl);
  }
  if (typeof window !== 'undefined') {
    const { origin, hostname } = window.location;
    const isLocalOrPreview =
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname.endsWith('.run.app');
    if (!isLocalOrPreview && /^https?:\/\//i.test(origin)) {
      return origin.replace(/\/+$/, '');
    }
  }
  return FALLBACK_SITE_URL;
}

export const PRODUCTION_BASE_URL = getSiteBaseUrl();
export const DEFAULT_SOCIAL_TITLE =
  'WEBDEV - Smart Attendance Management System';
export const DEFAULT_SOCIAL_DESCRIPTION =
  'A modern digital platform for managing attendance, classes, students, teachers and attendance reports.';
export const DEFAULT_SOCIAL_IMAGE = `${PRODUCTION_BASE_URL}/og-image.png`;
