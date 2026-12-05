import { runBackgroundClassMaintenance } from '../../server/reminderService.js';

export async function handler() {
  try {
    const summary = await runBackgroundClassMaintenance(true);
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ok: true,
        ranAt: new Date().toISOString(),
        ...summary,
      }),
    };
  } catch (error) {
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ok: false,
        error:
          error instanceof Error ? error.message : 'Scheduled maintenance failed.',
      }),
    };
  }
}
