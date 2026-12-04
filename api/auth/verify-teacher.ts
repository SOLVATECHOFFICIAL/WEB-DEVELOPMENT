import type { IncomingMessage, ServerResponse } from 'http';
import { verifyTeacherFromIdToken } from '../../server/teacherAuth';

interface VercelRequest extends IncomingMessage {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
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

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing authentication bearer token.' });
    return;
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Empty authentication token.' });
    return;
  }

  try {
    const result = await verifyTeacherFromIdToken(idToken);
    res.status(200).json({
      authorized: result.authorized,
      provisioned: result.provisioned,
      role: result.role,
    });
  } catch (error) {
    res.status(401).json({
      error:
        error instanceof Error
          ? error.message
          : 'Teacher verification failed.',
    });
  }
}
