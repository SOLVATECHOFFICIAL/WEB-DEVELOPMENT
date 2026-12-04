import type { IncomingMessage, ServerResponse } from 'http';
import {
  HttpRouteError,
  handleGetRegistrationStatus,
} from '../../server/registrationHandlers';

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
    const result = await handleGetRegistrationStatus();
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof HttpRouteError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    res.status(500).json({ error: 'Failed to read registration status.' });
  }
}
