import type { IncomingMessage, ServerResponse } from 'http';
import { HttpRouteError } from '../../server/registrationHandlers';
import { handleUpdateTeacherSignupSetting } from '../../server/teacherHandlers';

interface VercelRequest extends IncomingMessage {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (body: unknown) => void;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const rawHeader = req.headers.authorization;
  const authHeader = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const idToken =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : '';

  if (!idToken) {
    res.status(401).json({ error: 'Missing authentication bearer token.' });
    return;
  }

  const body = (req.body ?? {}) as { teacherSignupEnabled?: unknown };
  if (typeof body.teacherSignupEnabled !== 'boolean') {
    res.status(400).json({
      error: 'teacherSignupEnabled must be a boolean.',
      code: 'VALIDATION_ERROR',
    });
    return;
  }

  try {
    const result = await handleUpdateTeacherSignupSetting(
      idToken,
      body.teacherSignupEnabled
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof HttpRouteError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    res.status(500).json({
      error:
        error instanceof Error
          ? error.message
          : 'Failed to update teacher sign-up visibility.',
    });
  }
}
