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
 * Reads VITE_FIREBASE_* environment variables when present, with the
 * sap-webdevelopment Firebase web application configuration as defaults.
 * Never store Firebase Admin service-account credentials in frontend files.
 */
export const firebaseConfig: FirebaseWebConfig = {
  apiKey:
    import.meta.env.VITE_FIREBASE_API_KEY ||
    'AIzaSyDnPX2z9JXmveRnUQwM8r9144wtOp2Hex4',
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
    'sap-webdevelopment.firebaseapp.com',
  databaseURL:
    import.meta.env.VITE_FIREBASE_DATABASE_URL ||
    'https://sap-webdevelopment-default-rtdb.firebaseio.com',
  projectId:
    import.meta.env.VITE_FIREBASE_PROJECT_ID || 'sap-webdevelopment',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ||
    'sap-webdevelopment.firebasestorage.app',
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '539783657589',
  appId:
    import.meta.env.VITE_FIREBASE_APP_ID ||
    '1:539783657589:web:08ca66c21b976a8bd1e03c',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || '',
};

export const firebaseVapidKey: string = import.meta.env.VITE_FIREBASE_VAPID_KEY ?? '';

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
