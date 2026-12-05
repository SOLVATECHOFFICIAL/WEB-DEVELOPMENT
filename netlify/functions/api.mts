import { withLambda, type HandlerResponse } from '@netlify/aws-lambda-compat';
import serverless from 'serverless-http';
import { createApiApp } from '../../server/createApiApp.js';
import { getServerEnvDiagnostics } from '../../server/repoServerConfig.js';

let expressHandler: ReturnType<typeof serverless> | undefined;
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

export default withLambda(async (event, context) => {
  if (!loggedMissingEnvNotice) {
    const diagnostics = getServerEnvDiagnostics();
    if (diagnostics.missingRequired.length > 0) {
      loggedMissingEnvNotice = true;
      console.warn(
        `[WEBDEV] Missing server environment variable(s): ${diagnostics.missingRequired.join(', ')}`
      );
    }
  }

  expressHandler ??= serverless(createApiApp());
  const normalizedEvent = { ...event, path: normalizeApiPath(event.path) };
  const response = (await expressHandler(normalizedEvent, context)) as HandlerResponse;
  if (event.httpMethod === 'HEAD' || [204, 205, 304].includes(response.statusCode)) {
    return { ...response, body: undefined };
  }
  return response;
});
