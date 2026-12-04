import {
  GITHUB_REPO_PUBLIC_CONFIG,
  resolveEnvThenRepoConfig,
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
 * Reads Netlify / Vite VITE_FIREBASE_* environment variables first, falling back
 * to committed public repository defaults when absent. Never store server
 * secrets in frontend files.
 */
export const firebaseConfig: FirebaseWebConfig = {
  apiKey: resolveEnvThenRepoConfig(
    [import.meta.env.VITE_FIREBASE_API_KEY],
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_API_KEY
  ),
  authDomain: resolveEnvThenRepoConfig(
    [import.meta.env.VITE_FIREBASE_AUTH_DOMAIN],
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_AUTH_DOMAIN
  ),
  databaseURL: resolveEnvThenRepoConfig(
    [import.meta.env.VITE_FIREBASE_DATABASE_URL],
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_DATABASE_URL
  ),
  projectId: resolveEnvThenRepoConfig(
    [import.meta.env.VITE_FIREBASE_PROJECT_ID],
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_PROJECT_ID
  ),
  storageBucket: resolveEnvThenRepoConfig(
    [import.meta.env.VITE_FIREBASE_STORAGE_BUCKET],
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_STORAGE_BUCKET
  ),
  messagingSenderId: resolveEnvThenRepoConfig(
    [import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID],
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_MESSAGING_SENDER_ID
  ),
  appId: resolveEnvThenRepoConfig(
    [import.meta.env.VITE_FIREBASE_APP_ID],
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_APP_ID
  ),
  measurementId: resolveEnvThenRepoConfig(
    [import.meta.env.VITE_FIREBASE_MEASUREMENT_ID],
    GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_MEASUREMENT_ID
  ),
};

export const firebaseVapidKey: string = resolveEnvThenRepoConfig(
  [import.meta.env.VITE_FIREBASE_VAPID_KEY],
  GITHUB_REPO_PUBLIC_CONFIG.VITE_FIREBASE_VAPID_KEY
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
