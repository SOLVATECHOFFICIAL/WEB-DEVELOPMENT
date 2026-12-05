import { FirebaseError } from 'firebase/app';
import { doc, getDoc } from 'firebase/firestore';
import {
  getFirebaseConfigStatus,
  type FirebaseWebConfig,
} from '../config/firebaseConfig';
import { db, isFirebaseReady } from '../lib/firebase';
import { parseApiResponse } from '../utils/apiResponse';

export interface DiagnosticIssue {
  id: string;
  area:
    | 'client-config'
    | 'server-config'
    | 'auth-domain'
    | 'firestore-rules'
    | 'rtdb-rules'
    | 'api'
    | 'runtime';
  title: string;
  detail: string;
  action?: string;
}

export interface ServerDiagnosticsPayload {
  serverTimeIso: string;
  adminConfigured: boolean;
  adminError: string | null;
  supporterConfigured?: boolean;
  supporterActive?: boolean;
  supporterProjectId?: string | null;
  supporterDatabaseUrl?: string | null;
  supporterError?: string | null;
  missingServerEnv: string[];
  configuredProjectId: string | null;
  primaryEffectiveProjectId?: string | null;
  primaryServiceAccountProjectId?: string | null;
  primaryProjectIdMismatch?: boolean;
  primaryFirestoreDatabaseId?: string;
  primaryFirestoreTransport?: 'rest' | 'grpc' | null;
  emulatorHostSet?: boolean;
  configuredDatabaseUrl: string | null;
  configuredWebApiKey: boolean;
  authorizedTeacherEmailsSet: boolean;
  authorizedTeacherEmailsCount: number;
  checks: {
    firestore: {
      ok: boolean;
      docExists?: boolean;
      latencyMs?: number;
      databaseId?: string;
      transport?: 'rest' | 'grpc';
      code?: string;
      error?: string;
      restProbe?: {
        ok: boolean;
        status?: number;
        latencyMs?: number;
        tokenLatencyMs?: number;
        docExists?: boolean;
        error?: string;
      };
    };
    rtdb: {
      ok: boolean;
      latencyMs?: number;
      code?: string;
      error?: string;
    };
    auth: {
      ok: boolean;
      latencyMs?: number;
      code?: string;
      error?: string;
    };
    supporterFirestore?: {
      ok: boolean;
      latencyMs?: number;
      code?: string;
      error?: string;
    };
    supporterRtdb?: {
      ok: boolean;
      latencyMs?: number;
      code?: string;
      error?: string;
    };
  };
}

export interface SiteDiagnosticsReport {
  checkedAtIso: string;
  hostname: string;
  origin: string;
  inIframe: boolean;
  clientConfigured: boolean;
  missingClientVars: string[];
  server: ServerDiagnosticsPayload | null;
  issues: DiagnosticIssue[];
}

const CLIENT_FIELD_TO_ENV: Record<keyof FirebaseWebConfig, string> = {
  apiKey: 'VITE_FIREBASE_API_KEY',
  authDomain: 'VITE_FIREBASE_AUTH_DOMAIN',
  databaseURL: 'VITE_FIREBASE_DATABASE_URL',
  projectId: 'VITE_FIREBASE_PROJECT_ID',
  storageBucket: 'VITE_FIREBASE_STORAGE_BUCKET',
  messagingSenderId: 'VITE_FIREBASE_MESSAGING_SENDER_ID',
  appId: 'VITE_FIREBASE_APP_ID',
  measurementId: 'VITE_FIREBASE_MEASUREMENT_ID',
};

const runtimeIssuesMap = new Map<string, DiagnosticIssue>();
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeRuntimeIssues(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getRuntimeIssues(): DiagnosticIssue[] {
  return Array.from(runtimeIssuesMap.values());
}

export function clearRuntimeIssues(): void {
  runtimeIssuesMap.clear();
  notifyListeners();
}

export function reportRuntimeIssue(
  key: string,
  area: DiagnosticIssue['area'],
  title: string,
  error: unknown,
  action?: string
): void {
  let detail: string;
  if (error instanceof FirebaseError) {
    detail = `[${error.code}] ${error.message}`;
  } else if (error instanceof Error) {
    const code =
      'code' in error && typeof (error as { code?: unknown }).code === 'string'
        ? `[${(error as { code: string }).code}] `
        : '';
    detail = `${code}${error.message}`;
  } else {
    detail = String(error ?? 'Unknown error');
  }

  runtimeIssuesMap.set(key, {
    id: `runtime:${key}`,
    area,
    title,
    detail,
    action,
  });
  notifyListeners();
}

export async function collectSiteDiagnostics(): Promise<SiteDiagnosticsReport> {
  const checkedAtIso = new Date().toISOString();
  const hostname =
    typeof window !== 'undefined' ? window.location.hostname : 'unknown-host';
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'unknown-origin';
  const inIframe =
    typeof window !== 'undefined'
      ? (() => {
          try {
            return window.self !== window.top;
          } catch {
            return true;
          }
        })()
      : false;

  const clientStatus = getFirebaseConfigStatus();
  const missingClientVars = clientStatus.missingFields.map(
    (field) => CLIENT_FIELD_TO_ENV[field]
  );

  const isOnline =
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  const isLocalHost =
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';

  const issues: DiagnosticIssue[] = [];

  if (!isOnline) {
    issues.push({
      id: 'browser-offline',
      area: 'runtime',
      title: 'Browser reports no internet connection (offline)',
      detail: 'navigator.onLine is false.',
      action:
        'Reconnect to the internet (this PWA loaded cached files offline), then click Re-check.',
    });
  }

  if (!clientStatus.configured || !isFirebaseReady) {
    issues.push({
      id: 'client-firebase-missing',
      area: 'client-config',
      title: 'Missing client Firebase Web configuration (VITE_FIREBASE_*)',
      detail: `Missing environment variable(s): ${missingClientVars.join(', ')}.`,
      action:
        'Set all VITE_FIREBASE_* variables from Firebase Console → Project Settings → Your apps (Web app) and restart/rebuild.',
    });
  }

  if (clientStatus.configured && isFirebaseReady && db) {
    try {
      await getDoc(doc(db, 'applicationSettings', 'programme'));
    } catch (error) {
      if (error instanceof FirebaseError) {
        if (error.code === 'permission-denied') {
          issues.push({
            id: 'client-firestore-rules',
            area: 'firestore-rules',
            title: 'Firestore Security Rules blocked client read',
            detail: `[${error.code}] Failed to read applicationSettings/programme: ${error.message}`,
            action:
              'Deploy firestore.rules to your Firebase project so applicationSettings/programme allows public get, and verify user/teacher rules.',
          });
        } else if (error.code === 'unavailable') {
          issues.push({
            id: 'client-firestore-error',
            area: 'firestore-rules',
            title: 'Client Firestore connection failed',
            detail: `[${error.code}] ${error.message}`,
            action: isOnline
              ? 'Check if a VPN, firewall, or adblocker is blocking firestore.googleapis.com, or confirm Cloud Firestore is created in your Firebase project.'
              : 'Your browser is offline. Reconnect to the internet and click Re-check.',
          });
        } else {
          issues.push({
            id: 'client-firestore-error',
            area: 'firestore-rules',
            title: 'Client Firestore connection failed',
            detail: `[${error.code}] ${error.message}`,
            action:
              'Check that Cloud Firestore is created in your Firebase project and VITE_FIREBASE_PROJECT_ID matches.',
          });
        }
      } else {
        issues.push({
          id: 'client-firestore-error',
          area: 'firestore-rules',
          title: 'Client Firestore read failed',
          detail: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  let server: ServerDiagnosticsPayload | null = null;
  try {
    const res = await fetch('/api/diagnostics', { cache: 'no-store' });
    const parsed = await parseApiResponse<ServerDiagnosticsPayload>(res);
    if (parsed.ok && parsed.data) {
      server = parsed.data;
    } else {
      issues.push({
        id: 'api-diagnostics-error',
        area: 'api',
        title: `Backend /api/diagnostics returned HTTP ${res.status}`,
        detail: parsed.error || 'Unable to parse /api/diagnostics response.',
        action: isLocalHost
          ? 'Verify the Express server (server.ts) is running and /api/* routes are not returning index.html.'
          : `Check Render service logs for ${origin}/api/diagnostics and verify server environment variables.`,
      });
    }
  } catch (error) {
    issues.push({
      id: 'api-diagnostics-unreachable',
      area: 'api',
      title: 'Backend API server is unreachable',
      detail: error instanceof Error ? error.message : String(error),
      action: isLocalHost
        ? 'Ensure the Node/Express dev server is running on port 3000.'
        : !isOnline
          ? 'Your browser is offline. Reconnect to the internet and click Re-check.'
          : `Unable to reach ${origin}/api/diagnostics. Check your internet connection, VPN/adblocker, or hard-refresh to clear an old Service Worker cache.`,
    });
  }

  if (server) {
    if (!server.adminConfigured) {
      issues.push({
        id: 'server-admin-missing',
        area: 'server-config',
        title: 'Firebase Admin SDK is not configured on the backend server',
        detail:
          server.adminError ||
          `Missing server environment variable(s): ${server.missingServerEnv.join(', ')}`,
        action:
          'Set FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) and FIREBASE_PROJECT_ID in server environment variables.',
      });
    }

    if (!server.authorizedTeacherEmailsSet) {
      issues.push({
        id: 'server-teacher-emails-missing',
        area: 'server-config',
        title: 'AUTHORIZED_TEACHER_EMAILS is empty on the server',
        detail:
          'No pre-authorized teacher Gmail addresses are configured in AUTHORIZED_TEACHER_EMAILS.',
        action:
          'Set AUTHORIZED_TEACHER_EMAILS (comma-separated Gmail addresses, up to 3) so Teacher Admins can sign up and sign in.',
      });
    }

    if (server.primaryProjectIdMismatch) {
      issues.push({
        id: 'server-project-id-mismatch',
        area: 'server-config',
        title: 'Primary FIREBASE_PROJECT_ID mismatches service account JSON',
        detail: `FIREBASE_PROJECT_ID is "${server.configuredProjectId || 'unset'}" while FIREBASE_SERVICE_ACCOUNT_JSON specifies "${server.primaryServiceAccountProjectId || 'unknown'}".`,
        action:
          'Ensure FIREBASE_PROJECT_ID, VITE_FIREBASE_PROJECT_ID, and FIREBASE_SERVICE_ACCOUNT_JSON belong to the same Primary Firebase project.',
      });
    }

    if (server.emulatorHostSet) {
      issues.push({
        id: 'server-firestore-emulator-host',
        area: 'server-config',
        title: 'FIRESTORE_EMULATOR_HOST is set on the backend server',
        detail:
          'Firebase Admin Firestore routes all requests to FIRESTORE_EMULATOR_HOST when defined.',
        action:
          'Remove FIRESTORE_EMULATOR_HOST from production Render environment variables.',
      });
    }

    if (server.adminConfigured && !server.checks.firestore.ok) {
      const fsCheck = server.checks.firestore;
      const probeDetail = fsCheck.restProbe
        ? fsCheck.restProbe.ok
          ? ` (REST probe succeeded in ${fsCheck.restProbe.latencyMs ?? '?'}ms)`
          : ` (REST probe: ${fsCheck.restProbe.error || `HTTP ${fsCheck.restProbe.status ?? 'error'}`})`
        : '';
      issues.push({
        id: 'server-firestore-check',
        area: 'firestore-rules',
        title: 'Backend Admin Firestore check failed',
        detail: `${fsCheck.code ? `[${fsCheck.code}] ` : ''}${fsCheck.error || 'Unknown Firestore error'} [db=${fsCheck.databaseId || server.primaryFirestoreDatabaseId || '(default)'}, transport=${fsCheck.transport || server.primaryFirestoreTransport || 'unknown'}]${probeDetail}`,
        action:
          'Confirm Cloud Firestore (Native mode) is created in the Primary Firebase project, FIREBASE_FIRESTORE_DATABASE_ID matches (default unless named), and the service account has Cloud Datastore / Firestore access.',
      });
    }

    if (server.adminConfigured && !server.checks.rtdb.ok) {
      issues.push({
        id: 'server-rtdb-check',
        area: 'rtdb-rules',
        title: 'Backend Realtime Database (RTDB) check failed',
        detail: `${server.checks.rtdb.code ? `[${server.checks.rtdb.code}] ` : ''}${server.checks.rtdb.error || 'Unknown RTDB error'}`,
        action:
          'Confirm Realtime Database is created in Firebase Console, FIREBASE_DATABASE_URL / VITE_FIREBASE_DATABASE_URL is correct, and database.rules.json is deployed.',
      });
    }

    if (server.adminConfigured && !server.checks.auth.ok) {
      issues.push({
        id: 'server-auth-check',
        area: 'server-config',
        title: 'Backend Firebase Auth Admin check failed',
        detail: `${server.checks.auth.code ? `[${server.checks.auth.code}] ` : ''}${server.checks.auth.error || 'Unknown Auth error'}`,
        action:
          'Confirm Firebase Authentication is enabled in Firebase Console and the service account has Firebase Auth Admin permissions.',
      });
    }
  }

  for (const runtimeIssue of runtimeIssuesMap.values()) {
    issues.push(runtimeIssue);
  }

  return {
    checkedAtIso,
    hostname,
    origin,
    inIframe,
    clientConfigured: clientStatus.configured,
    missingClientVars,
    server,
    issues,
  };
}
