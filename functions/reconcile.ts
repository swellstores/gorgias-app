import { reconcile } from './lib/connect';

export const config: SwellConfig = {
  description:
    'Every hour: connect to Gorgias if the connection settings changed, re-check the connection, and restart a stalled customer import',
  cron: {
    // Hourly. Test connection connects at once after a settings change, and the
    // import watchdog restarts a stalled import within minutes. Idle runs make
    // two reads (settings and the connections record).
    schedule: '12 * * * *',
  },
};

export default async function (req: SwellRequest) {
  return reconcile(req);
}
