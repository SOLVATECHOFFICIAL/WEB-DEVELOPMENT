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
    const body = parsed as { error?: unknown; code?: unknown };
    return {
      ok: false,
      status: response.status,
      isJson: true,
      data: null,
      code: typeof body.code === 'string' ? body.code : 'request-failed',
      error:
        typeof body.error === 'string'
          ? body.error
          : 'Unable to complete the requested action.',
    };
  }

  return {
    ok: false,
    status: response.status,
    isJson: false,
    data: null,
    code: 'API_UNAVAILABLE',
    error: 'This service is temporarily unavailable. Please try again later.',
  };
}
