import {
  cert,
  getApp,
  getApps,
  initializeApp,
  type App,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getDatabase, type Database } from 'firebase-admin/database';
import {
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase-admin/firestore';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import { normalizeConfigString } from '../shared/repoConfig.js';
import {
  getResolvedServerDatabaseUrl,
  getResolvedServerFirestoreDatabaseId,
  getResolvedServerFirestorePreferRest,
  getResolvedServerProjectId,
  getResolvedSupporterDatabaseUrl,
  getResolvedSupporterProjectId,
  getServerEnvDiagnostics,
} from './repoServerConfig.js';

export interface AdminServices {
  app: App;
  auth: Auth;
  db: Firestore;
  rtdb: Database;
  messaging: Messaging;
  projectId: string;
  serviceAccountProjectId: string | null;
  projectIdMismatch: boolean;
  databaseId: string;
  preferRest: boolean;
}

export interface SupporterAdminServices {
  app: App;
  db: Firestore;
  rtdb: Database | null;
  projectId: string;
}

export interface GlobalStorageServices {
  primary: AdminServices;
  globalDb: Firestore;
  supporterRtdb: Database | null;
  isSupporterActive: boolean;
  supporterProjectId: string | null;
}

interface RawServiceAccountShape {
  project_id?: string;
  projectId?: string;
  client_email?: string;
  clientEmail?: string;
  private_key?: string;
  privateKey?: string;
}

const SUPPORTER_APP_NAME = 'webdev-supporter';

let cachedServices: AdminServices | null | undefined;
let lastAdminConfigError: string | null = null;
let warnedMissingOrInvalidAdmin = false;

let cachedSupporterServices: SupporterAdminServices | null | undefined;
let lastSupporterConfigError: string | null = null;
let warnedInvalidSupporter = false;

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

function parseServiceAccountCredentials(options: {
  rawJson?: string;
  rawClientEmail?: string;
  rawPrivateKey?: string;
  explicitProjectId?: string;
  fallbackProjectId?: string;
  jsonEnvName: string;
}): {
  account: ServiceAccount | null;
  jsonProjectId: string | null;
  error: string | null;
} {
  const rawJson = options.rawJson?.trim();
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

      const jsonProjectId =
        normalizeConfigString(parsed.project_id || parsed.projectId) || null;
      const projectId =
        options.explicitProjectId ||
        jsonProjectId ||
        options.fallbackProjectId ||
        '';
      const clientEmail = normalizeConfigString(
        parsed.client_email || parsed.clientEmail
      );
      const privateKey = normalizePrivateKey(
        parsed.private_key || parsed.privateKey
      );

      if (projectId && clientEmail && privateKey) {
        return {
          account: { projectId, clientEmail, privateKey },
          jsonProjectId,
          error: null,
        };
      }
    }

    return {
      account: null,
      jsonProjectId: null,
      error: `Server environment variable ${options.jsonEnvName} is invalid or incomplete.`,
    };
  }

  const clientEmail = normalizeConfigString(options.rawClientEmail);
  const privateKey = normalizePrivateKey(options.rawPrivateKey);
  const projectId =
    options.explicitProjectId || options.fallbackProjectId || '';

  if (clientEmail && privateKey && projectId) {
    return {
      account: { projectId, clientEmail, privateKey },
      jsonProjectId: null,
      error: null,
    };
  }

  return { account: null, jsonProjectId: null, error: null };
}

function loadServiceAccountFromEnv(): {
  account: ServiceAccount;
  jsonProjectId: string | null;
  projectIdMismatch: boolean;
} | null {
  const resolvedProjectId = getResolvedServerProjectId();
  const explicitProjectId = normalizeConfigString(
    process.env.FIREBASE_PROJECT_ID
  );

  const parsed = parseServiceAccountCredentials({
    rawJson: process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    rawClientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    rawPrivateKey: process.env.FIREBASE_PRIVATE_KEY,
    explicitProjectId,
    fallbackProjectId: resolvedProjectId,
    jsonEnvName: 'FIREBASE_SERVICE_ACCOUNT_JSON',
  });

  if (parsed.account) {
    lastAdminConfigError = null;
    const projectIdMismatch = Boolean(
      explicitProjectId &&
        parsed.jsonProjectId &&
        explicitProjectId !== parsed.jsonProjectId
    );
    if (projectIdMismatch) {
      console.warn(
        `[WEBDEV] FIREBASE_PROJECT_ID (${explicitProjectId}) does not match FIREBASE_SERVICE_ACCOUNT_JSON project_id (${parsed.jsonProjectId}).`
      );
    }
    return {
      account: parsed.account,
      jsonProjectId: parsed.jsonProjectId,
      projectIdMismatch,
    };
  }

  if (parsed.error) {
    lastAdminConfigError = parsed.error;
    if (!warnedMissingOrInvalidAdmin) {
      console.warn(`[WEBDEV] ${lastAdminConfigError}`);
    }
    return null;
  }

  if (!lastAdminConfigError) {
    const diagnostics = getServerEnvDiagnostics();
    const missingLabel =
      diagnostics.missingRequired.length > 0
        ? diagnostics.missingRequired.join(', ')
        : 'FIREBASE_SERVICE_ACCOUNT_JSON';
    lastAdminConfigError = `Missing server environment variable(s): ${missingLabel}. Configure them in your Render service Environment settings.`;
  }

  return null;
}

function initPrimaryFirestore(
  app: App,
  databaseId: string,
  preferRest: boolean
): Firestore {
  try {
    return initializeFirestore(app, { preferRest }, databaseId);
  } catch {
    return databaseId === '(default)'
      ? getFirestore(app)
      : getFirestore(app, databaseId);
  }
}

function initSupporterFirestore(app: App, preferRest: boolean): Firestore {
  try {
    return initializeFirestore(app, { preferRest });
  } catch {
    return getFirestore(app);
  }
}

export function getAdminServices(): AdminServices | null {
  if (cachedServices) {
    return cachedServices;
  }

  const databaseId = getResolvedServerFirestoreDatabaseId();
  const preferRest = getResolvedServerFirestorePreferRest();
  const loaded = loadServiceAccountFromEnv();

  const defaultExisting = getApps().find((app) => app.name === '[DEFAULT]');
  if (defaultExisting) {
    const effectiveProjectId =
      defaultExisting.options.projectId ||
      loaded?.account.projectId ||
      getResolvedServerProjectId() ||
      '';
    cachedServices = {
      app: defaultExisting,
      auth: getAuth(defaultExisting),
      db: initPrimaryFirestore(defaultExisting, databaseId, preferRest),
      rtdb: getDatabase(defaultExisting),
      messaging: getMessaging(defaultExisting),
      projectId: effectiveProjectId,
      serviceAccountProjectId: loaded?.jsonProjectId ?? null,
      projectIdMismatch: loaded?.projectIdMismatch ?? false,
      databaseId,
      preferRest,
    };
    return cachedServices;
  }

  if (!loaded) {
    if (!warnedMissingOrInvalidAdmin) {
      warnedMissingOrInvalidAdmin = true;
    }
    cachedServices = null;
    return null;
  }

  const { account: serviceAccount, jsonProjectId, projectIdMismatch } = loaded;
  const databaseURL =
    getResolvedServerDatabaseUrl() ||
    (serviceAccount.projectId
      ? `https://${serviceAccount.projectId}-default-rtdb.firebaseio.com`
      : '');

  try {
    const app = initializeApp({
      credential: cert(serviceAccount),
      ...(serviceAccount.projectId
        ? { projectId: serviceAccount.projectId }
        : {}),
      ...(databaseURL ? { databaseURL } : {}),
    });

    lastAdminConfigError = null;
    cachedServices = {
      app,
      auth: getAuth(app),
      db: initPrimaryFirestore(app, databaseId, preferRest),
      rtdb: getDatabase(app),
      messaging: getMessaging(app),
      projectId: serviceAccount.projectId || '',
      serviceAccountProjectId: jsonProjectId,
      projectIdMismatch,
      databaseId,
      preferRest,
    };

    return cachedServices;
  } catch (error) {
    const errorCode =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    lastAdminConfigError = errorCode
      ? `Firebase Admin initialization failed (${errorCode}).`
      : 'Firebase Admin initialization failed. Check FIREBASE_SERVICE_ACCOUNT_JSON.';
    console.error(`[WEBDEV] ${lastAdminConfigError}`);
    cachedServices = null;
    return null;
  }
}

export function getSupporterAdminServices(): SupporterAdminServices | null {
  if (cachedSupporterServices !== undefined) {
    return cachedSupporterServices;
  }

  const preferRest = getResolvedServerFirestorePreferRest();
  const existingSupporter = getApps().find(
    (app) => app.name === SUPPORTER_APP_NAME
  );
  if (existingSupporter) {
    const databaseUrl = getResolvedSupporterDatabaseUrl();
    cachedSupporterServices = {
      app: existingSupporter,
      db: initSupporterFirestore(existingSupporter, preferRest),
      rtdb: databaseUrl ? getDatabase(existingSupporter) : null,
      projectId: existingSupporter.options.projectId || '',
    };
    return cachedSupporterServices;
  }

  const explicitProjectId = getResolvedSupporterProjectId();
  const parsed = parseServiceAccountCredentials({
    rawJson: process.env.SUPPORTER_FIREBASE_SERVICE_ACCOUNT_JSON,
    rawClientEmail: process.env.SUPPORTER_FIREBASE_CLIENT_EMAIL,
    rawPrivateKey: process.env.SUPPORTER_FIREBASE_PRIVATE_KEY,
    explicitProjectId,
    jsonEnvName: 'SUPPORTER_FIREBASE_SERVICE_ACCOUNT_JSON',
  });

  if (!parsed.account) {
    if (parsed.error) {
      lastSupporterConfigError = parsed.error;
      if (!warnedInvalidSupporter) {
        warnedInvalidSupporter = true;
        console.warn(`[WEBDEV] ${lastSupporterConfigError}`);
      }
    } else {
      lastSupporterConfigError = null;
    }
    cachedSupporterServices = null;
    return null;
  }

  const databaseURL = getResolvedSupporterDatabaseUrl();

  try {
    const app = initializeApp(
      {
        credential: cert(parsed.account),
        ...(databaseURL ? { databaseURL } : {}),
      },
      SUPPORTER_APP_NAME
    );

    lastSupporterConfigError = null;
    cachedSupporterServices = {
      app,
      db: initSupporterFirestore(app, preferRest),
      rtdb: databaseURL ? getDatabase(app) : null,
      projectId: parsed.account.projectId || '',
    };

    return cachedSupporterServices;
  } catch (error) {
    try {
      const fallbackExisting = getApp(SUPPORTER_APP_NAME);
      cachedSupporterServices = {
        app: fallbackExisting,
        db: initSupporterFirestore(fallbackExisting, preferRest),
        rtdb: databaseURL ? getDatabase(fallbackExisting) : null,
        projectId:
          fallbackExisting.options.projectId || parsed.account.projectId || '',
      };
      return cachedSupporterServices;
    } catch {
      const errorCode =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code || '')
          : '';
      lastSupporterConfigError = errorCode
        ? `Supporter Firebase Admin initialization failed (${errorCode}).`
        : 'Supporter Firebase Admin initialization failed. Check SUPPORTER_FIREBASE_SERVICE_ACCOUNT_JSON.';
      console.error(`[WEBDEV] ${lastSupporterConfigError}`);
      cachedSupporterServices = null;
      return null;
    }
  }
}

export function getGlobalStorageServices(): GlobalStorageServices | null {
  const primary = getAdminServices();
  if (!primary) return null;

  const supporter = getSupporterAdminServices();
  if (supporter) {
    return {
      primary,
      globalDb: supporter.db,
      supporterRtdb: supporter.rtdb,
      isSupporterActive: true,
      supporterProjectId: supporter.projectId || null,
    };
  }

  return {
    primary,
    globalDb: primary.db,
    supporterRtdb: null,
    isSupporterActive: false,
    supporterProjectId: null,
  };
}

export function getSupporterConfigError(): string | null {
  getSupporterAdminServices();
  return lastSupporterConfigError;
}

export function isSupporterConfigured(): boolean {
  return getSupporterAdminServices() !== null;
}

export function getAdminConfigurationMessage(): string {
  getAdminServices();
  return (
    lastAdminConfigError ||
    'Firebase Admin is not configured on the server. Set FIREBASE_SERVICE_ACCOUNT_JSON and FIREBASE_PROJECT_ID.'
  );
}

export function isAdminConfigured(): boolean {
  return getAdminServices() !== null;
}
