export interface ParsedApiResponse<T> {
  ok: boolean;
  status: number;
  isJson: boolean;
  data: T | null;
  code?: string;
  error?: string;
}

export async function parseApiResponse<T>(
  response: Response
): Promise<ParsedApiResponse<T>> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const rawText = await response.text();
  const trimmed = rawText.trim();
  const looksLikeHtml =
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<HTML');

  let parsed: unknown = null;
  let isJson = false;

  if (
    !looksLikeHtml &&
    trimmed.length > 0 &&
    (contentType.includes('application/json') ||
      trimmed.startsWith('{') ||
      trimmed.startsWith('['))
  ) {
    try {
      parsed = JSON.parse(rawText);
      isJson = true;
    } catch {
      isJson = false;
    }
  }

  if (response.ok && isJson && parsed !== null) {
    return {
      ok: true,
      status: response.status,
      isJson: true,
      data: parsed as T,
    };
  }

  if (isJson && parsed && typeof parsed === 'object') {
    const body = parsed as {
      error?: unknown;
      message?: unknown;
      errorMessage?: unknown;
      code?: unknown;
    };
    const isGatewayStatus =
      response.status === 502 ||
      response.status === 503 ||
      response.status === 504;

    if (typeof body.errorMessage === 'string' && !body.error) {
      console.warn('[WEBDEV API Error]', response.status, body.errorMessage);
      return {
        ok: false,
        status: response.status,
        isJson: true,
        data: null,
        code: typeof body.code === 'string' ? body.code : 'API_UNAVAILABLE',
        error: `HTTP ${response.status}: ${body.errorMessage}`,
      };
    }

    const message =
      typeof body.error === 'string' && body.error.trim().length > 0
        ? body.error
        : typeof body.message === 'string' && body.message.trim().length > 0
          ? body.message
          : `HTTP ${response.status} ${response.statusText || 'API error'}`;

    const resolvedCode =
      typeof body.code === 'string'
        ? body.code
        : isGatewayStatus && typeof body.error !== 'string'
          ? 'API_UNAVAILABLE'
          : `HTTP_${response.status}`;

    return {
      ok: false,
      status: response.status,
      isJson: true,
      data: null,
      code: resolvedCode,
      error: message,
    };
  }

  const endpointLabel = response.url ? ` from ${new URL(response.url, 'http://localhost').pathname}` : '';
  const detail = looksLikeHtml
    ? `HTTP ${response.status}${endpointLabel} returned HTML instead of JSON (API route may not be handled by the backend).`
    : `HTTP ${response.status}${endpointLabel}: ${trimmed.slice(0, 200) || response.statusText || 'Empty non-JSON response'}`;

  return {
    ok: false,
    status: response.status,
    isJson: false,
    data: null,
    code: 'API_UNAVAILABLE',
    error: detail,
  };
}
