import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getDatabase, type Database } from 'firebase-admin/database';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';

interface AdminServices {
  app: App;
  auth: Auth;
  db: Firestore;
  rtdb: Database;
  messaging: Messaging;
}

let cachedServices: AdminServices | null | undefined;

function loadServiceAccountFromEnv(): ServiceAccount | null {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson && rawJson.length > 0) {
    const candidates = [rawJson];
    if (
      (rawJson.startsWith('"') && rawJson.endsWith('"')) ||
      (rawJson.startsWith("'") && rawJson.endsWith("'"))
    ) {
      candidates.push(rawJson.slice(1, -1));
    }

    for (const candidate of candidates) {
      try {
        const parsed = JSON.parse(candidate) as {
          project_id?: string;
          projectId?: string;
          client_email?: string;
          clientEmail?: string;
          private_key?: string;
          privateKey?: string;
        };
        const projectId =
          parsed.project_id ||
          parsed.projectId ||
          process.env.FIREBASE_PROJECT_ID ||
          process.env.VITE_FIREBASE_PROJECT_ID ||
          'sap-webdevelopment';
        const clientEmail = parsed.client_email || parsed.clientEmail;
        const privateKey = (
          parsed.private_key ||
          parsed.privateKey ||
          ''
        ).replace(/\\n/g, '\n');

        if (projectId && clientEmail && privateKey) {
          return { projectId, clientEmail, privateKey };
        }
      } catch {
        // Try next candidate
      }
    }
    console.warn('[WEBDEV] FIREBASE_SERVICE_ACCOUNT_JSON could not be parsed.');
    return null;
  }

  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    'sap-webdevelopment';

  if (clientEmail && privateKey && projectId) {
    return { projectId, clientEmail, privateKey };
  }

  return null;
}

export function getAdminServices(): AdminServices | null {
  if (cachedServices !== undefined) {
    return cachedServices;
  }

  const serviceAccount = loadServiceAccountFromEnv();
  if (!serviceAccount) {
    cachedServices = null;
    return null;
  }

  try {
    const app =
      getApps().length > 0
        ? getApps()[0]
        : initializeApp({
            credential: cert(serviceAccount),
            databaseURL:
              process.env.VITE_FIREBASE_DATABASE_URL ||
              'https://sap-webdevelopment-default-rtdb.firebaseio.com',
          });

    cachedServices = {
      app,
      auth: getAuth(app),
      db: getFirestore(app),
      rtdb: getDatabase(app),
      messaging: getMessaging(app),
    };

    return cachedServices;
  } catch (error) {
    console.error('[WEBDEV] Firebase Admin initialization failed:', error);
    cachedServices = null;
    return null;
  }
}

export function isAdminConfigured(): boolean {
  return getAdminServices() !== null;
}
