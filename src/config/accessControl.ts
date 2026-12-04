/**
 * Access Control Policy Constants
 *
 * Security notes:
 * - No Platform Owner role exists.
 * - Maximum of 3 equal Teacher Admin accounts are supported.
 * - Teacher authorization is verified through trusted backend logic and
 *   Firebase Security Rules. Do NOT store or expose the teacher email allowlist
 *   in public frontend code.
 */

export const MAX_TEACHER_ADMINS = 3;

export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}
