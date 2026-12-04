import type { IncomingMessage, ServerResponse } from 'http';
import {
  handleTeacherAttendanceCodeMutation,
  type TeacherAttendanceCodePayload,
} from '../../server/attendanceHandlers';
import { HttpRouteError } from '../../server/registrationHandlers';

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

  try {
    const result = await handleTeacherAttendanceCodeMutation(
      idToken,
      (req.body ?? {}) as TeacherAttendanceCodePayload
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
          : 'Unable to update online attendance code.',
    });
  }
}
