import {
  GITHUB_REPO_PUBLIC_CONFIG,
  resolveRepoFirstConfig,
} from '../../shared/repoConfig';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  databaseURL: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
}

/**
 * WEBDEV Firebase Web Configuration
 *
 * Checks the committed repository (GitHub) configuration first, then falls
 * back to Vercel VITE_FIREBASE_* environment variables when any field is
 * absent or empty. Never store Firebase Admin secrets in frontend files.
 */
export const firebaseConfig: FirebaseWebConfig = {
  apiKey: resolveRepoFirstConfig(
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_API_KEY,
    import.meta.env.VITE_FIREBASE_API_KEY
  ),
  authDomain: resolveRepoFirstConfig(
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_AUTH_DOMAIN,
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN
  ),
  databaseURL: resolveRepoFirstConfig(
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_DATABASE_URL,
    import.meta.env.VITE_FIREBASE_DATABASE_URL
  ),
  projectId: resolveRepoFirstConfig(
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_PROJECT_ID,
    import.meta.env.VITE_FIREBASE_PROJECT_ID
  ),
  storageBucket: resolveRepoFirstConfig(
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_STORAGE_BUCKET,
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET
  ),
  messagingSenderId: resolveRepoFirstConfig(
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_MESSAGING_SENDER_ID,
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID
  ),
  appId: resolveRepoFirstConfig(
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_APP_ID,
    import.meta.env.VITE_FIREBASE_APP_ID
  ),
  measurementId: resolveRepoFirstConfig(
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_MEASUREMENT_ID,
    import.meta.env.VITE_FIREBASE_MEASUREMENT_ID
  ),
};

export const firebaseVapidKey: string = resolveRepoFirstConfig(
  GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_VAPID_KEY,
  import.meta.env.VITE_FIREBASE_VAPID_KEY
);

const REQUIRED_FIELDS: Array<keyof FirebaseWebConfig> = [
  'apiKey',
  'authDomain',
  'databaseURL',
  'projectId',
  'storageBucket',
  'messagingSenderId',
  'appId',
];

export interface FirebaseConfigStatus {
  configured: boolean;
  missingFields: Array<keyof FirebaseWebConfig>;
}

export function getFirebaseConfigStatus(): FirebaseConfigStatus {
  const missingFields = REQUIRED_FIELDS.filter((field) => {
    const value = firebaseConfig[field];
    return typeof value !== 'string' || value.trim().length === 0;
  });

  return {
    configured: missingFields.length === 0,
    missingFields,
  };
}

export function isFirebaseConfigured(): boolean {
  return getFirebaseConfigStatus().configured;
}
