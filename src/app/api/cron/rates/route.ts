import { isScheduler } from '../../../../../lib/cron';
import { updateRates } from '../../../../../lib/rates';

// Called once a day by Cloud Scheduler to fetch the latest exchange rates.
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!(await isScheduler(request.headers.get('authorization')))) {
    return Response.json({ error: 'Not allowed.' }, { status: 403 });
  }
  try {
    const result = await updateRates();
    console.log('Exchange rates updated:', JSON.stringify(result));
    return Response.json({ ok: true, ...result });
  } catch (error) {
    // Rates already stored stay as they are. The failure shows in the logs, and
    // the scheduler records the run as failed.
    console.error('Exchange rate update failed:', error);
    return Response.json({ ok: false, error: 'Rate update failed.' }, { status: 502 });
  }
}
