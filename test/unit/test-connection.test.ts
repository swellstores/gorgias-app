import { describe, it, expect, afterEach, vi } from 'vitest';
import testConnection from '../../functions/test-connection';
import { BASIC_AUTH, CONNECTION, createAppRequest, createFakeSwell, mockFetch } from '../helpers/fakes';

function run(connection: SwellData, settings: SwellData = {}) {
  const { swell } = createFakeSwell({ settings: { connection, ...settings } });
  return testConnection(createAppRequest({ swell }));
}

describe('test-connection', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('names the helpdesk it reached and connects at once', async () => {
    const { calls } = mockFetch();
    const { swell, db } = createFakeSwell({ settings: { connection: CONNECTION } });
    await expect(testConnection(createAppRequest({ swell }))).resolves.toEqual({
      message: 'Connected to Gorgias acme.gorgias.com.',
    });
    expect(calls[0].url).toBe('https://acme.gorgias.com/api/account');
    expect(calls[0].headers.Authorization).toBe(BASIC_AUTH);
    // Provisioned now, not at the next hourly check
    expect(calls.some((c) => c.method === 'POST' && c.url === 'https://acme.gorgias.com/api/integrations')).toBe(true);
    expect(db.state).toMatchObject({ integration_id: 11, widget_id: 22, last_error: null });
  });

  it('starts the customer import when customer sync is on', async () => {
    const { calls } = mockFetch();
    await expect(run(CONNECTION, { sync: { enabled: true } })).resolves.toEqual({
      message: 'Connected to Gorgias acme.gorgias.com. Importing customers with orders.',
    });
    expect(calls.some((c) => c.url.endsWith('/functions/gorgias/sync') && c.body?.page === 1)).toBe(true);
  });

  it('reports a failed connect after the credentials pass', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockFetch((call) =>
      call.method === 'POST' && call.url.endsWith('/api/integrations')
        ? new Response('{"error": "boom"}', { status: 500 })
        : undefined,
    );
    await expect(run(CONNECTION)).rejects.toMatchObject({
      status: 400,
      message: 'Gorgias accepted the API key, but connecting failed: Gorgias returned an error (500)',
    });
    log.mockRestore();
  });

  it('asks for missing settings without calling Gorgias', async () => {
    const { calls } = mockFetch();
    await expect(run({ subdomain: 'acme' })).rejects.toMatchObject({
      status: 400,
      message: 'Add the agent email and API key and save the settings first.',
    });
    expect(calls).toHaveLength(0);
  });

  it('tells an unknown subdomain apart from rejected credentials', async () => {
    mockFetch(() => new Response('<h1>Not Found</h1>', { status: 404 }));
    await expect(run(CONNECTION)).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining('no helpdesk at acme.gorgias.com'),
    });

    mockFetch(() => new Response('{"error": {"msg": "Unauthorized."}}', { status: 401 }));
    await expect(run(CONNECTION)).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining("didn't accept the agent email or API key"),
    });
  });

  it('says when Gorgias cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network'); }));
    await expect(run(CONNECTION)).rejects.toMatchObject({
      status: 400,
      message: "Couldn't reach Gorgias. Try again in a minute.",
    });
  });
});
