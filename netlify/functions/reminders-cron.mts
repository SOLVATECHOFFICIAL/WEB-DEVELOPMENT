import type { Config } from '@netlify/functions';
import { runBackgroundClassMaintenance } from '../../server/reminderService.js';

export default async function () {
  try {
    const summary = await runBackgroundClassMaintenance(true);
    return Response.json({
      ok: true,
      ranAt: new Date().toISOString(),
      ...summary,
    });
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : 'Scheduled maintenance failed.',
      },
      { status: 500 }
    );
  }
}

export const config: Config = {
  schedule: '* * * * *',
};
