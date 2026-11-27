import { describe, it, expect, afterEach, vi } from 'vitest';
import watchdog, { config } from '../../functions/import-watchdog';
import { CONNECTION, createAppRequest, createFakeSwell, mockFetch, secretsFor } from '../helpers/fakes';

const minutesFromNow = (m: number) => new Date(Date.now() + m * 60000).toISOString();

function setup(state: SwellData, settings: SwellData = { connection: CONNECTION, sync: { enabled: true } }) {
  const { calls } = mockFetch();
  const { swell, db } = createFakeSwell({
    settings,
    state: { backfill_subdomain: 'acme', backfill_page: 3, backfill_done: false, ...state },
  });
  return { req: createAppRequest({ swell }), db, calls };
}

const syncCalls = <T extends { url: string }>(calls: T[]): T[] => calls.filter((c) => c.url.includes('/functions/gorgias/sync'));

describe('import-watchdog', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is scheduled on the stall date and only while an import is in progress', () => {
    expect(config.model).toMatchObject({
      events: ['connection.created', 'connection.updated'],
      schedule: { formula: 'date_backfill_due' },
      conditions: { backfill_done: { $ne: true }, date_backfill_due: { $ne: null } },
    });
    expect((config as SwellData).cron).toBeUndefined();
  });

  it('restarts a stalled import from the saved page and moves the stall date', async () => {
    const { req, db, calls } = setup({ date_backfill_due: minutesFromNow(-1) });
    await expect(watchdog(req)).resolves.toEqual({ resumed: true, page: 3 });
    const [kick] = syncCalls(calls);
    expect(kick.body).toEqual({ page: 3 });
    expect(kick.headers['x-swell-gorgias-secret']).toBe((await secretsFor()).internal);
    expect(Date.parse(db.state!.date_backfill_due)).toBeGreaterThan(Date.now() + 9 * 60000);
  });

  it('still restarts when its run comes a few seconds early', async () => {
    const { req, calls } = setup({ date_backfill_due: new Date(Date.now() + 3000).toISOString() });
    await expect(watchdog(req)).resolves.toEqual({ resumed: true, page: 3 });
    expect(syncCalls(calls)).toHaveLength(1);
  });

  it('does nothing when a batch was saved after the run was scheduled', async () => {
    const { req, calls } = setup({ date_backfill_due: minutesFromNow(8) });
    await expect(watchdog(req)).resolves.toEqual({ resumed: false });
    expect(syncCalls(calls)).toHaveLength(0);
  });

  it('does nothing once the import is done', async () => {
    const { req, calls } = setup({ backfill_done: true, date_backfill_due: null });
    await expect(watchdog(req)).resolves.toEqual({ resumed: false });
    expect(syncCalls(calls)).toHaveLength(0);
  });

  it('stops scheduling while customer sync is off', async () => {
    const { req, db, calls } = setup(
      { date_backfill_due: minutesFromNow(-1) },
      { connection: CONNECTION, sync: { enabled: false } },
    );
    await expect(watchdog(req)).resolves.toEqual({ resumed: false });
    expect(syncCalls(calls)).toHaveLength(0);
    expect(db.state!.date_backfill_due).toBeNull();
  });
});
