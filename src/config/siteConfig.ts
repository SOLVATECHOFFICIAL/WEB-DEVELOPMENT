import { CANONICAL_SITE_URL } from '../../shared/repoConfig';

export function getSiteBaseUrl(): string {
  return CANONICAL_SITE_URL;
}

export const PRODUCTION_BASE_URL = CANONICAL_SITE_URL;
export const DEFAULT_SOCIAL_TITLE =
  'WEBDEV - Smart Attendance Management System';
export const DEFAULT_SOCIAL_DESCRIPTION =
  'A modern digital platform for managing attendance, classes, students, teachers and attendance reports.';
export const DEFAULT_SOCIAL_IMAGE = `${PRODUCTION_BASE_URL}/og-image.png`;
