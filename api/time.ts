import type { IncomingMessage, ServerResponse } from 'http';
import { getLagosNow, PROGRAMME_TIMEZONE } from '../shared/classSchedule';

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (body: unknown) => void;
}

export default function handler(_req: IncomingMessage, res: VercelResponse) {
  const serverTimeMs = Date.now();
  const lagos = getLagosNow(serverTimeMs);
  res.status(200).json({
    serverTimeMs,
    timezone: PROGRAMME_TIMEZONE,
    lagosDate: lagos.date,
    lagosTime: lagos.time,
  });
}
