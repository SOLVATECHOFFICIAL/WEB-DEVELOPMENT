import {
  cert,
  getApps,
  initializeApp,
  type App,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getDatabase, type Database } from 'firebase-admin/database';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import { normalizeConfigString } from '../shared/repoConfig.js';
import {
  getResolvedServerDatabaseUrl,
  getResolvedServerProjectId,
} from './repoServerConfig.js';

interface AdminServices {
  app: App;
  auth: Auth;
  db: Firestore;
  rtdb: Database;
  messaging: Messaging;
}

interface RawServiceAccountShape {
  project_id?: string;
  projectId?: string;
  client_email?: string;
  clientEmail?: string;
  private_key?: string;
  privateKey?: string;
}

let cachedServices: AdminServices | null | undefined;
let warnedMissingOrInvalidAdmin = false;

function escapeControlCharsInsideJsonStrings(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === '"') {
        out += ch;
        inString = false;
        continue;
      }
      if (ch === '\n') {
        out += '\\n';
        continue;
      }
      if (ch === '\r') {
        out += '\\r';
        continue;
      }
      if (ch === '\t') {
        out += '\\t';
        continue;
      }
      out += ch;
      continue;
    }

    if (ch === '"') {
      inString = true;
    }
    out += ch;
  }

  return out;
}

function normalizePrivateKey(rawKey?: string): string {
  if (typeof rawKey !== 'string') return '';
  let trimmed = rawKey.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1);
  }
  return trimmed.replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim();
}

function tryParseServiceAccountCandidate(
  candidate: string
): RawServiceAccountShape | null {
  const attempts = [candidate, escapeControlCharsInsideJsonStrings(candidate)];
  for (const attempt of attempts) {
    try {
      const parsed = JSON.parse(attempt) as unknown;
      if (typeof parsed === 'string') {
        const inner = JSON.parse(
          escapeControlCharsInsideJsonStrings(parsed)
        ) as unknown;
        if (inner && typeof inner === 'object') {
          return inner as RawServiceAccountShape;
        }
      }
      if (parsed && typeof parsed === 'object') {
        return parsed as RawServiceAccountShape;
      }
    } catch {
      // Try next variant
    }
  }
  return null;
}

function loadServiceAccountFromEnv(): ServiceAccount | null {
  const defaultProjectId = getResolvedServerProjectId();

  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson && rawJson.length > 0) {
    const candidates: string[] = [rawJson];
    if (
      (rawJson.startsWith('"') && rawJson.endsWith('"')) ||
      (rawJson.startsWith("'") && rawJson.endsWith("'")) ||
      (rawJson.startsWith('`') && rawJson.endsWith('`'))
    ) {
      candidates.push(rawJson.slice(1, -1).trim());
    }
    if (rawJson.includes('\\"')) {
      candidates.push(rawJson.replace(/\\"/g, '"'));
    }
    if (!rawJson.trimStart().startsWith('{')) {
      try {
        const decoded = Buffer.from(rawJson, 'base64').toString('utf8').trim();
        if (decoded.startsWith('{')) {
          candidates.push(decoded);
        }
      } catch {
        // Not base64
      }
    }

    for (const candidate of candidates) {
      const parsed = tryParseServiceAccountCandidate(candidate);
      if (!parsed) continue;

      const projectId =
        normalizeConfigString(parsed.project_id || parsed.projectId) ||
        defaultProjectId;
      const clientEmail = normalizeConfigString(
        parsed.client_email || parsed.clientEmail
      );
      const privateKey = normalizePrivateKey(
        parsed.private_key || parsed.privateKey
      );

      if (projectId && clientEmail && privateKey) {
        return { projectId, clientEmail, privateKey };
      }
    }

    if (!warnedMissingOrInvalidAdmin) {
      console.warn(
        '[WEBDEV] FIREBASE_SERVICE_ACCOUNT_JSON could not be parsed; checking individual credential variables.'
      );
    }
  }

  const clientEmail = normalizeConfigString(process.env.FIREBASE_CLIENT_EMAIL);
  const privateKey = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY);

  if (clientEmail && privateKey && defaultProjectId) {
    return { projectId: defaultProjectId, clientEmail, privateKey };
  }

  return null;
}

export function getAdminServices(): AdminServices | null {
  if (cachedServices) {
    return cachedServices;
  }

  const serviceAccount = loadServiceAccountFromEnv();
  if (!serviceAccount) {
    if (!warnedMissingOrInvalidAdmin) {
      warnedMissingOrInvalidAdmin = true;
    }
    cachedServices = null;
    return null;
  }

  const databaseURL = getResolvedServerDatabaseUrl();

  try {
    const app =
      getApps().length > 0
        ? getApps()[0]
        : initializeApp({
            credential: cert(serviceAccount),
            databaseURL,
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
