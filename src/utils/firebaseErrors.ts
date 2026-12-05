import { FirebaseError } from 'firebase/app';

export class AuthDomainError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AuthDomainError';
    this.code = code;
  }
}

const TECHNICAL_TERM_REGEX =
  /firebase|firestore|realtime database|rtdb|service_account|admin sdk|googleapis|identitytoolkit/i;

export function getReadableAuthError(error: unknown): string {
  if (error instanceof AuthDomainError) {
    if (
      error.code === 'ADMIN_NOT_CONFIGURED' ||
      error.code === 'API_UNAVAILABLE' ||
      error.code === 'firebase-not-ready' ||
      TECHNICAL_TERM_REGEX.test(error.message)
    ) {
      console.warn('[WEBDEV Service Notice]', error.code, error.message);
      return 'This service is temporarily unavailable. Please try again later.';
    }
    return error.message;
  }

  if (error instanceof FirebaseError) {
    console.error('[WEBDEV Auth Error]', error.code, error.message);
    switch (error.code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Incorrect email or password. Please try again.';
      case 'auth/invalid-email':
        return 'Enter a valid email address.';
      case 'auth/user-disabled':
        return 'This account is disabled. Contact a programme instructor.';
      case 'auth/email-already-in-use':
        return 'An account with this email already exists. Try signing in.';
      case 'auth/weak-password':
        return 'Choose a stronger password (at least 8 characters).';
      case 'auth/too-many-requests':
        return 'Too many attempts. Please wait a moment and try again.';
      case 'auth/network-request-failed':
        return 'Check your internet connection and try again.';
      case 'auth/popup-closed-by-user':
      case 'auth/cancelled-popup-request':
        return 'Google sign-in was cancelled.';
      case 'auth/popup-blocked':
        return 'Popups are blocked in your browser. Allow popups and try again.';
      case 'auth/unauthorized-domain':
        return 'Sign-in is not enabled for this domain yet. Add this domain to Authorized domains in Firebase Authentication.';
      case 'auth/operation-not-allowed':
        return 'This sign-in method is not enabled in Firebase Authentication.';
      case 'auth/internal-error':
        return 'Google sign-in could not complete in this browser. Allow popups and try again.';
      case 'auth/invalid-api-key':
        return 'Authentication setup is invalid. Contact the site administrator.';
      case 'auth/app-not-authorized':
        return 'This web app is not authorized for sign-in yet. Check Authorized domains in Firebase Authentication.';
      case 'auth/web-storage-unsupported':
        return 'Browser storage or cookies are blocked. Enable site storage and try again.';
      case 'auth/account-exists-with-different-credential':
        return 'This Gmail account is already registered with email and password. Use Student Sign In instead.';
      case 'auth/credential-already-in-use':
        return 'This Google account is already linked to another account.';
      case 'auth/admin-restricted-operation':
        return 'This account operation is restricted.';
      case 'auth/operation-not-supported-in-this-environment':
        return 'Sign-in is not supported in this browser window. Open the site directly and try again.';
      case 'auth/requires-recent-login':
        return 'Please sign in again to continue.';
      case 'permission-denied':
        return 'You do not have permission to perform this action.';
      case 'failed-precondition':
        return 'This action cannot be completed right now. Refresh the page and try again.';
      case 'not-found':
        return 'The requested record was not found.';
      case 'already-exists':
        return 'This record already exists.';
      case 'unavailable':
        return 'Unable to connect right now. Check your connection and try again.';
      default:
        return 'Something went wrong. Please try again.';
    }
  }

  if (error instanceof Error) {
    console.error('[WEBDEV Unexpected Error]', error);
    if (error.message.toLowerCase().includes('network')) {
      return 'Check your internet connection and try again.';
    }
    if (
      error instanceof SyntaxError ||
      TECHNICAL_TERM_REGEX.test(error.message)
    ) {
      return 'Something went wrong. Please try again.';
    }
    return error.message;
  }

  return 'Something went wrong. Please try again.';
}
