import {
  GITHUB_REPO_PUBLIC_CONFIG,
  normalizeConfigString,
  resolveEnvThenRepoConfig,
} from '../../shared/repoConfig';

function normalizeBaseUrl(raw?: string): string {
  const trimmed = normalizeConfigString(raw).replace(/\/+$/, '');
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function getSiteBaseUrl(): string {
  const configuredUrl = resolveEnvThenRepoConfig(
    [import.meta.env.VITE_SITE_URL],
    GITHUB_REPO_PUBLIC_CONFIG.VITE_SITE_URL
  );
  const normalizedConfigured = normalizeBaseUrl(configuredUrl);
  if (normalizedConfigured.length > 0) {
    return normalizedConfigured;
  }

  if (typeof window !== 'undefined') {
    const { origin } = window.location;
    if (/^https?:\/\//i.test(origin)) {
      return origin.replace(/\/+$/, '');
    }
  }

  return 'http://localhost:3000';
}

export const PRODUCTION_BASE_URL = getSiteBaseUrl();
export const DEFAULT_SOCIAL_TITLE =
  'WEBDEV - Smart Attendance Management System';
export const DEFAULT_SOCIAL_DESCRIPTION =
  'A modern digital platform for managing attendance, classes, students, teachers and attendance reports.';
export const DEFAULT_SOCIAL_IMAGE = `${PRODUCTION_BASE_URL}/og-image.png`;
