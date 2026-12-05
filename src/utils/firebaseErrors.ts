import { FirebaseError } from 'firebase/app';

export class AuthDomainError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AuthDomainError';
    this.code = code;
  }
}

export function getReadableAuthError(error: unknown): string {
  if (error instanceof AuthDomainError) {
    console.warn('[WEBDEV AuthDomainError]', error.code, error.message);
    return error.message;
  }

  if (error instanceof FirebaseError) {
    console.error('[WEBDEV FirebaseError]', error.code, error.message);
    switch (error.code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Incorrect email address or password. Please check your credentials and try again.';
      case 'auth/invalid-email':
        return 'Please enter a valid email address.';
      case 'auth/user-disabled':
        return 'This account has been disabled. Please contact your programme administrator.';
      case 'auth/email-already-in-use':
        return 'An account with this email address already exists. Please sign in instead.';
      case 'auth/weak-password':
        return 'Please choose a stronger password with at least 8 characters.';
      case 'auth/too-many-requests':
        return 'Too many sign-in attempts were made. Please wait a moment and try again.';
      case 'auth/network-request-failed':
        return 'A network error occurred while connecting. Please check your internet connection and try again.';
      case 'auth/popup-closed-by-user':
        return 'The sign-in window was closed before authentication completed.';
      case 'auth/cancelled-popup-request':
        return 'The previous sign-in window was superseded by a newer request.';
      case 'auth/popup-blocked':
        return 'The sign-in window was blocked by your browser. Please allow popups for this site and try again.';
      case 'auth/unauthorized-domain':
      case 'auth/app-not-authorized':
        return 'This domain is not yet authorized for authentication. Please contact your programme administrator.';
      case 'auth/operation-not-allowed':
      case 'auth/configuration-not-found':
      case 'auth/invalid-api-key':
        return 'Authentication is temporarily unavailable while portal configuration completes. Please try again shortly.';
      case 'auth/internal-error':
        return 'Unable to complete sign-in right now. Please allow cookies and popups or try again in a standard browser tab.';
      case 'auth/web-storage-unsupported':
        return 'Browser storage or cookies appear to be disabled. Please enable storage/cookies or open the portal in a standard browser tab.';
      case 'auth/account-exists-with-different-credential':
        return 'This email address is already registered with a different sign-in method.';
      case 'auth/credential-already-in-use':
        return 'This Google account is already linked to another user.';
      case 'auth/admin-restricted-operation':
        return 'This account action is currently restricted.';
      case 'auth/operation-not-supported-in-this-environment':
        return 'This sign-in method is not supported in the current browser view. Please open the portal in a standard browser tab.';
      case 'auth/requires-recent-login':
        return 'For your security, please sign out and sign back in before completing this action.';
      case 'auth/argument-error':
        return 'Unable to start sign-in. Please refresh the page and try again.';
      case 'permission-denied':
        return 'You do not have permission to perform this action.';
      case 'failed-precondition':
        return 'This request could not be completed right now. Please refresh and try again.';
      case 'not-found':
        return 'The requested record could not be found.';
      case 'already-exists':
        return 'This record already exists.';
      case 'unavailable':
        return 'The service is temporarily unavailable. Please try again shortly.';
      default:
        return 'An unexpected error occurred. Please try again shortly.';
    }
  }

  if (error instanceof Error) {
    console.error('[WEBDEV Error]', error);
    return error.message || 'An unexpected error occurred. Please try again.';
  }

  if (typeof error === 'string' && error.trim()) {
    return error;
  }

  return 'An unexpected error occurred. Please try again.';
}
