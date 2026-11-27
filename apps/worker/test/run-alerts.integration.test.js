import { beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index.js';

function createEnv(recordOverride = {}) {
  const subscriptionRecord = {
    endpoint: 'https://push.example.com/sub-1',
    subscription: {
      endpoint: 'https://push.example.com/sub-1',
      keys: {
        auth: 'test-auth',
        p256dh: 'test-p256'
      }
    },
    alerts: [
      {
        id: 'a-tradfri',
        name: 'Tradfri Alert',
        keywords: ['tradfri'],
        storeIds: ['294'],
        active: true
      },
      {
        id: 'a-tonstad',
        name: 'Tonstad Alert',
        keywords: ['tonstad'],
        storeIds: ['294'],
        active: true
      }
    ],
    lastSeenIds: [],
    ...recordOverride
  };

  return {
    IKEA_API_BASE: 'https://ikea.example.test',
    SUBSCRIPTIONS: {
      list: vi.fn(async () => ({
        keys: [{ name: 'sub:abc123' }],
        cursor: undefined
      })),
      get: vi.fn(async (key) => {
        if (key === 'sub:abc123') return JSON.stringify(subscriptionRecord);
        return null;
      }),
      put: vi.fn(),
      delete: vi.fn()
    }
  };
}

describe('/api/run-alerts integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns debug dry-run summary and matches diacritic keywords', async () => {
    const env = createEnv();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const target = new URL(url);
        if (target.hostname === 'ikea.example.test') {
          return {
            ok: true,
            json: async () => ({
              content: [
                { id: 'o1', title: 'TRÅDFRI żarówka', description: 'smart', offers: [{ id: 'tradfri-1' }] },
                { id: 'o2', title: 'TONSTAD szafa', description: 'wood', offers: [{ id: 'tonstad-1' }] }
              ]
            })
          };
        }
        throw new Error('Unexpected fetch target');
      })
    );

    const request = new Request('https://worker.test/api/run-alerts?dryRun=1&debug=1', { method: 'POST' });
    const response = await worker.fetch(request, env);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.debug).toBe(true);
    expect(data.summary.dryRun).toBe(true);
    expect(data.summary.subscriptionsProcessed).toBe(1);
    expect(data.summary.alertsEvaluated).toBe(2);
    expect(data.summary.notificationsQueued).toBe(0);
    expect(data.summary.notificationsSent).toBe(0);

    const tradfri = data.summary.subscriptions[0].alerts.find((alert) => alert.alertId === 'a-tradfri');
    expect(tradfri.offersMatched).toBeGreaterThan(0);
    expect(tradfri.offersFresh).toBeGreaterThan(0);
  });

  it('reports seen suppression in debug mode', async () => {
    const env = createEnv({ lastSeenIds: ['tradfri-1'] });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          content: [{ id: 'o1', title: 'TRÅDFRI żarówka', offers: [{ id: 'tradfri-1' }] }]
        })
      }))
    );

    const request = new Request('https://worker.test/api/run-alerts?debug=1&dryRun=1', { method: 'POST' });
    const response = await worker.fetch(request, env);
    const data = await response.json();
    const tradfri = data.summary.subscriptions[0].alerts.find((alert) => alert.alertId === 'a-tradfri');

    expect(tradfri.offersMatched).toBe(1);
    expect(tradfri.offersFresh).toBe(0);
    expect(tradfri.offersSuppressedBySeen).toBe(1);
  });

  it('queries and paginates each alert keyword once per store', async () => {
    const env = createEnv({
      alerts: [
        {
          id: 'a-billy',
          name: 'Billy',
          keywords: [' billy '],
          storeIds: ['294'],
          active: true
        },
        {
          id: 'a-billy-again',
          name: 'Billy again',
          keywords: ['billy'],
          storeIds: ['294'],
          active: true
        },
        {
          id: 'a-kallax',
          name: 'Kallax',
          keywords: ['kallax'],
          storeIds: ['294'],
          active: true
        }
      ]
    });
    const calls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const target = new URL(url);
        calls.push(target);
        const query = target.searchParams.get('query');
        const page = target.searchParams.get('page');
        if (query === 'billy' && page === '0') {
          return {
            ok: true,
            json: async () => ({
              totalPages: 2,
              content: [{ id: 'g0', title: 'BILLY bookcase', offers: [{ id: 'billy-p0' }] }]
            })
          };
        }
        if (query === 'billy' && page === '1') {
          return {
            ok: true,
            json: async () => ({
              totalPages: 2,
              content: [{ id: 'g1', title: 'BILLY shelf', offers: [{ id: 'billy-p1' }] }]
            })
          };
        }
        if (query === 'kallax' && page === '0') {
          return {
            ok: true,
            json: async () => ({
              totalPages: 1,
              content: [{ id: 'gk', title: 'KALLAX shelf', offers: [{ id: 'kallax-1' }] }]
            })
          };
        }
        throw new Error(`Unexpected IKEA request ${target.pathname}${target.search}`);
      })
    );

    const request = new Request('https://worker.test/api/run-alerts?dryRun=1&debug=1', { method: 'POST' });
    const response = await worker.fetch(request, env);
    const data = await response.json();
    const alerts = data.summary.subscriptions[0].alerts;
    const billy = alerts.find((alert) => alert.alertId === 'a-billy');
    const billyAgain = alerts.find((alert) => alert.alertId === 'a-billy-again');
    const kallax = alerts.find((alert) => alert.alertId === 'a-kallax');

    expect(calls.filter((url) => url.searchParams.get('query') === 'billy')).toHaveLength(2);
    expect(calls.filter((url) => url.searchParams.get('query') === 'kallax')).toHaveLength(1);
    expect(billy.offersFresh).toBe(2);
    expect(billyAgain.offersFresh).toBe(2);
    expect(kallax.offersFresh).toBe(1);
  });

  it('falls back to query variants when the alert phrase returns nothing', async () => {
    const env = createEnv({
      alerts: [
        {
          id: 'a-phrase',
          name: 'Billy shelf',
          keywords: ['billy shelf'],
          storeIds: ['294'],
          active: true
        }
      ]
    });
    const queries = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const query = new URL(url).searchParams.get('query');
        queries.push(query);
        if (query === 'billy shelf') {
          return { ok: true, json: async () => ({ totalPages: 1, content: [] }) };
        }
        if (query === 'billy') {
          return {
            ok: true,
            json: async () => ({
              totalPages: 1,
              content: [{ id: 'g', title: 'BILLY shelf', offers: [{ id: 'billy-1' }] }]
            })
          };
        }
        return { ok: true, json: async () => ({ totalPages: 1, content: [] }) };
      })
    );

    const request = new Request('https://worker.test/api/run-alerts?dryRun=1&debug=1', { method: 'POST' });
    const response = await worker.fetch(request, env);
    const data = await response.json();
    const alert = data.summary.subscriptions[0].alerts.find((item) => item.alertId === 'a-phrase');

    expect(queries).toEqual(expect.arrayContaining(['billy shelf', 'billy', 'shelf']));
    expect(alert.offersFresh).toBe(1);
  });

  it('handles malformed offer payloads without crashing', async () => {
    const env = createEnv();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          content: [{ title: null, description: null, offers: [{}] }]
        })
      }))
    );

    const request = new Request('https://worker.test/api/run-alerts?debug=1&dryRun=1', { method: 'POST' });
    const response = await worker.fetch(request, env);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.summary.subscriptions[0].alerts.length).toBeGreaterThan(0);
    expect(Array.isArray(data.summary.subscriptions[0].alerts[0].sampleMissReasons)).toBe(true);
  });
});
