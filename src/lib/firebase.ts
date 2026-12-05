import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { getDatabase, type Database } from 'firebase/database';
import { getMessaging, isSupported, type Messaging } from 'firebase/messaging';
import { firebaseConfig, isFirebaseConfigured } from '../config/firebaseConfig';

let firebaseApp: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let rtdb: Database | null = null;

if (isFirebaseConfigured()) {
  firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

  try {
    auth = initializeAuth(firebaseApp, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    auth = getAuth(firebaseApp);
    void setPersistence(auth, browserLocalPersistence).catch(() => undefined);
  }

  try {
    db = initializeFirestore(firebaseApp, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
      experimentalAutoDetectLongPolling: true,
    });
  } catch {
    db = getFirestore(firebaseApp);
  }

  rtdb = getDatabase(firebaseApp);
}

export const isFirebaseReady = Boolean(firebaseApp && auth && db && rtdb);

export async function getMessagingClient(): Promise<Messaging | null> {
  if (!firebaseApp || typeof window === 'undefined') {
    return null;
  }
  try {
    const supported = await isSupported();
    if (!supported) {
      return null;
    }
    return getMessaging(firebaseApp);
  } catch {
    return null;
  }
}

export { firebaseApp, auth, db, rtdb };
