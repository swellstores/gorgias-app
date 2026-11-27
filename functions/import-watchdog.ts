import { appSecrets } from './lib/auth';
import { EARLY_MS, resumeImport } from './lib/connect';
import { connectionFromSettings } from './lib/gorgias';
import { loadState, saveState } from './lib/state';

export const config: SwellConfig = {
  description: 'Restart the customer import if it stalls (runs only while an import is in progress)',
  model: {
    events: ['connection.created', 'connection.updated'],
    conditions: { backfill_done: { $ne: true }, date_backfill_due: { $ne: null } },
    // Runs at date_backfill_due. Every saved batch moves it forward, so this only
    // runs when the import chain has stopped, and never once the import is done.
    schedule: { formula: 'date_backfill_due' },
  },
};

export default async function (req: SwellRequest) {
  const [settings, state] = await Promise.all([req.swell.settings(), loadState(req.swell)]);
  if (state.backfill_done || !state.date_backfill_due) {
    return { resumed: false };
  }
  // A batch was saved after this run was scheduled (a run a few seconds early
  // still counts: it can't wait for the next one)
  const now = new Date();
  if (Date.parse(state.date_backfill_due) > now.getTime() + EARLY_MS) {
    return { resumed: false };
  }

  const connection = connectionFromSettings(settings);
  if (!connection || !settings?.sync?.enabled || !req.publicKey) {
    // Nothing to run now. Reconcile restarts it once the sync is back on.
    await saveState(req.swell, state, { date_backfill_due: null });
    return { resumed: false };
  }

  await resumeImport(req, state, await appSecrets(connection, req.store.id), now);
  return { resumed: true, page: state.backfill_page || 1 };
}
