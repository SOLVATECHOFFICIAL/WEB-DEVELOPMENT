import type { IncomingMessage, ServerResponse } from 'http';
import { HttpRouteError } from '../../server/registrationHandlers';
import { handleGetTeacherSignupStatus } from '../../server/teacherHandlers';

interface VercelRequest extends IncomingMessage {
  method?: string;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (body: unknown) => void;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  try {
    const status = await handleGetTeacherSignupStatus();
    res.status(200).json(status);
  } catch (error) {
    if (error instanceof HttpRouteError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    res.status(500).json({
      error:
        error instanceof Error
          ? error.message
          : 'Failed to inspect teacher sign-up status.',
    });
  }
}
