import serverless from 'serverless-http';
import { createApiApp } from '../../server/createApiApp.js';
import { getServerEnvDiagnostics } from '../../server/repoServerConfig.js';

interface NetlifyEvent {
  path?: string;
  rawUrl?: string;
  httpMethod?: string;
  headers?: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined> | null;
  multiValueQueryStringParameters?: Record<string, string[] | undefined> | null;
  body?: string | null;
  isBase64Encoded?: boolean;
}

interface NetlifyContext {
  callbackWaitsForEmptyEventLoop?: boolean;
  [key: string]: unknown;
}

const app = createApiApp();
const expressHandler = serverless(app);

let loggedMissingEnvNotice = false;

function normalizeApiPath(rawPath: string): string {
  const pathValue = rawPath || '/';
  if (pathValue.startsWith('/.netlify/functions/api')) {
    const suffix = pathValue.slice('/.netlify/functions/api'.length);
    if (!suffix) return '/api';
    return suffix.startsWith('/') ? `/api${suffix}` : `/api/${suffix}`;
  }
  if (pathValue === '/api' || pathValue.startsWith('/api/')) {
    return pathValue;
  }
  return pathValue.startsWith('/') ? `/api${pathValue}` : `/api/${pathValue}`;
}

function normalizeNetlifyEvent(event: NetlifyEvent): NetlifyEvent {
  const normalizedPath = normalizeApiPath(event.path || '/');
  let normalizedRawUrl = event.rawUrl;

  if (typeof event.rawUrl === 'string' && event.rawUrl.length > 0) {
    try {
      const parsed = new URL(event.rawUrl);
      parsed.pathname = normalizeApiPath(parsed.pathname);
      normalizedRawUrl = parsed.toString();
    } catch {
      normalizedRawUrl = event.rawUrl;
    }
  }

  return {
    ...event,
    path: normalizedPath,
    rawUrl: normalizedRawUrl,
  };
}

export async function handler(event: NetlifyEvent, context: NetlifyContext) {
  if (context && typeof context === 'object') {
    context.callbackWaitsForEmptyEventLoop = false;
  }

  if (!loggedMissingEnvNotice) {
    const diagnostics = getServerEnvDiagnostics();
    if (diagnostics.missingRequired.length > 0) {
      loggedMissingEnvNotice = true;
      console.warn(
        `[WEBDEV] Missing server environment variable(s): ${diagnostics.missingRequired.join(', ')}`
      );
    }
  }

  const normalizedEvent = normalizeNetlifyEvent(event ?? {});
  return expressHandler(normalizedEvent, context ?? {});
}
