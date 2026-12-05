import { FirebaseError } from 'firebase/app';

export class AuthDomainError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AuthDomainError';
    this.code = code;
  }
}

function getCurrentHostLabel(): string {
  if (typeof window === 'undefined') return 'this domain';
  return window.location.hostname || window.location.origin || 'this domain';
}

export function getReadableAuthError(error: unknown): string {
  const host = getCurrentHostLabel();

  if (error instanceof AuthDomainError) {
    console.warn('[WEBDEV AuthDomainError]', error.code, error.message);
    if (error.message.includes(error.code)) {
      return error.message;
    }
    return `[${error.code}] ${error.message}`;
  }

  if (error instanceof FirebaseError) {
    console.error('[WEBDEV FirebaseError]', error.code, error.message);
    switch (error.code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return `[${error.code}] Incorrect email or password (${error.message}).`;
      case 'auth/invalid-email':
        return `[${error.code}] Enter a valid email address.`;
      case 'auth/user-disabled':
        return `[${error.code}] This account is disabled in Firebase Authentication.`;
      case 'auth/email-already-in-use':
        return `[${error.code}] An account with this email already exists. Try signing in.`;
      case 'auth/weak-password':
        return `[${error.code}] Choose a stronger password (at least 8 characters).`;
      case 'auth/too-many-requests':
        return `[${error.code}] Too many attempts (${error.message}). Wait a moment and try again.`;
      case 'auth/network-request-failed':
        return `[${error.code}] Network request failed while contacting Firebase (${error.message}).`;
      case 'auth/popup-closed-by-user':
        return `[${error.code}] Google sign-in popup was closed before finishing sign-in.`;
      case 'auth/cancelled-popup-request':
        return `[${error.code}] Previous Google sign-in popup was cancelled because another popup was opened.`;
      case 'auth/popup-blocked':
        return `[${error.code}] Google sign-in popup was blocked by the browser or embedded iframe. Allow popups or open ${typeof window !== 'undefined' ? window.location.origin : 'this URL'} directly in a new tab.`;
      case 'auth/unauthorized-domain':
        return `[${error.code}] Domain "${host}" is not authorized in Firebase Authentication. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains.`;
      case 'auth/operation-not-allowed':
        return `[${error.code}] Sign-in provider is not enabled in Firebase Authentication → Sign-in method (enable Google and Email/Password).`;
      case 'auth/configuration-not-found':
        return `[${error.code}] Firebase Authentication is not configured for this project. Enable Authentication in Firebase Console.`;
      case 'auth/internal-error':
        return `[${error.code}] Firebase Auth internal error (${error.message}). Check: (1) "${host}" is in Authorized domains, (2) Google sign-in is enabled, (3) cookies/popups are not blocked in this iframe.`;
      case 'auth/invalid-api-key':
        return `[${error.code}] Invalid VITE_FIREBASE_API_KEY (${error.message}).`;
      case 'auth/app-not-authorized':
        return `[${error.code}] App/domain "${host}" is not authorized for this Firebase API key. Check Firebase Console → Authentication → Settings → Authorized domains and API key restrictions.`;
      case 'auth/web-storage-unsupported':
        return `[${error.code}] Browser storage or third-party cookies are blocked in this iframe/browser. Enable cookies/storage or open the direct app URL in a new tab.`;
      case 'auth/account-exists-with-different-credential':
        return `[${error.code}] This email is already registered with another sign-in method (e.g. email/password).`;
      case 'auth/credential-already-in-use':
        return `[${error.code}] This Google account is already linked to another user.`;
      case 'auth/admin-restricted-operation':
        return `[${error.code}] This account operation is restricted by Firebase Auth settings.`;
      case 'auth/operation-not-supported-in-this-environment':
        return `[${error.code}] Sign-in popup/storage is not supported in this browser/iframe environment. Open the app directly in a full browser tab.`;
      case 'auth/requires-recent-login':
        return `[${error.code}] Please sign in again to continue.`;
      case 'auth/argument-error':
        return `[${error.code}] Invalid Firebase Auth argument or missing popupRedirectResolver (${error.message}).`;
      case 'permission-denied':
        return `[permission-denied] Firestore Security Rules rejected this request: ${error.message}. Deploy firestore.rules or check user/teacher permissions.`;
      case 'failed-precondition':
        return `[failed-precondition] ${error.message}. (Check Firestore indexes or ensure Cloud Firestore database exists.)`;
      case 'not-found':
        return `[not-found] Requested document or collection was not found: ${error.message}`;
      case 'already-exists':
        return `[already-exists] This record already exists: ${error.message}`;
      case 'unavailable':
        return `[unavailable] Firebase service unavailable: ${error.message}`;
      default:
        return `[${error.code}] ${error.message}`;
    }
  }

  if (error instanceof Error) {
    console.error('[WEBDEV Error]', error);
    const maybeCode =
      'code' in error && typeof (error as { code?: unknown }).code === 'string'
        ? `[${(error as { code: string }).code}] `
        : '';
    return `${maybeCode}${error.message || error.name}`;
  }

  if (typeof error === 'string' && error.trim()) {
    return error;
  }

  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}
