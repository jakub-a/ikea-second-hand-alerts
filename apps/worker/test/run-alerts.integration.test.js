import { beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index.js';

function base64UrlEncode(bytes) {
  return Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function generateVapidKeys() {
  const keyPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', keyPair.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
  return {
    VAPID_PUBLIC_KEY: base64UrlEncode(publicRaw),
    VAPID_PRIVATE_KEY: jwk.d
  };
}

function createMemoryKv(records = {}) {
  const data = new Map(Object.entries(records));
  return {
    data,
    list: vi.fn(async ({ prefix } = {}) => ({
      keys: [...data.keys()]
        .filter((name) => !prefix || name.startsWith(prefix))
        .map((name) => ({ name })),
      cursor: undefined
    })),
    get: vi.fn(async (key) => (data.has(key) ? data.get(key) : null)),
    put: vi.fn(async (key, value) => {
      data.set(key, value);
    }),
    delete: vi.fn(async (key) => {
      data.delete(key);
    })
  };
}

function listingSubscription(endpoint, alertId) {
  return {
    endpoint,
    subscription: {
      endpoint,
      keys: { auth: 'test-auth', p256dh: 'test-p256' }
    },
    alerts: [
      {
        id: alertId,
        name: 'Billy',
        keywords: ['billy'],
        storeIds: ['294'],
        active: true
      }
    ],
    lastSeenIds: []
  };
}

async function runScheduled(env) {
  const waits = [];
  await worker.scheduled({}, env, { waitUntil: (promise) => waits.push(promise) });
  await Promise.all(waits);
}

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

  it.each([404, 410])('drops a subscription on push %s and still checks later ones', async (status) => {
    const kv = createMemoryKv({
      'sub:dead': JSON.stringify(listingSubscription('https://push.example.com/dead', 'a-dead')),
      'sub:live': JSON.stringify(listingSubscription('https://push.example.com/live', 'a-live'))
    });
    const env = {
      IKEA_API_BASE: 'https://ikea.example.test',
      ...(await generateVapidKeys()),
      SUBSCRIPTIONS: kv
    };
    const pushUrls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const target = new URL(url);
        if (target.hostname === 'ikea.example.test') {
          return {
            ok: true,
            json: async () => ({
              totalPages: 1,
              content: [{ id: 'g', title: 'BILLY shelf', offers: [{ id: 'billy-1' }] }]
            })
          };
        }
        pushUrls.push(`${target.origin}${target.pathname}`);
        if (target.pathname === '/dead') {
          return { ok: false, status, text: async () => 'gone' };
        }
        return { ok: true, status: 201, text: async () => '' };
      })
    );

    await runScheduled(env);

    expect(pushUrls).toContain('https://push.example.com/live');
    expect(kv.data.has('sub:dead')).toBe(false);
    expect(kv.delete).toHaveBeenCalledWith('sub:dead');
    expect(kv.delete).toHaveBeenCalledWith('notif:dead');
    expect(kv.data.has('sub:live')).toBe(true);
  });

  it('keeps a subscription when the push service returns another error', async () => {
    const kv = createMemoryKv({
      'sub:flaky': JSON.stringify(listingSubscription('https://push.example.com/flaky', 'a-flaky')),
      'sub:live': JSON.stringify(listingSubscription('https://push.example.com/live', 'a-live'))
    });
    const env = {
      IKEA_API_BASE: 'https://ikea.example.test',
      ...(await generateVapidKeys()),
      SUBSCRIPTIONS: kv
    };
    const pushUrls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const target = new URL(url);
        if (target.hostname === 'ikea.example.test') {
          return {
            ok: true,
            json: async () => ({
              totalPages: 1,
              content: [{ id: 'g', title: 'BILLY shelf', offers: [{ id: 'billy-1' }] }]
            })
          };
        }
        pushUrls.push(`${target.origin}${target.pathname}`);
        if (target.pathname === '/flaky') {
          return { ok: false, status: 500, text: async () => 'unavailable' };
        }
        return { ok: true, status: 201, text: async () => '' };
      })
    );

    await runScheduled(env);

    expect(pushUrls).toEqual([
      'https://push.example.com/flaky',
      'https://push.example.com/live'
    ]);
    expect(kv.delete).not.toHaveBeenCalled();
    expect(kv.data.has('sub:flaky')).toBe(true);
    expect(kv.data.has('sub:live')).toBe(true);
  });

  it('alerts when a grouped listing has an unseen child offer', async () => {
    const env = createEnv({
      alerts: [
        {
          id: 'a-billy',
          name: 'Billy',
          keywords: ['billy'],
          storeIds: ['294'],
          active: true
        }
      ],
      lastSeenIds: ['child-1']
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          totalPages: 1,
          content: [
            {
              id: 'group-1',
              title: 'BILLY shelf',
              offers: [{ id: 'child-1' }, { id: 'child-2' }]
            }
          ]
        })
      }))
    );

    const response = await worker.fetch(
      new Request('https://worker.test/api/run-alerts?dryRun=1&debug=1', { method: 'POST' }),
      env
    );
    const data = await response.json();
    const alert = data.summary.subscriptions[0].alerts.find((item) => item.alertId === 'a-billy');
    expect(alert.offersFresh).toBe(1);
    expect(alert.offersSuppressedBySeen).toBe(0);
  });

  it('keeps seen ids per alert', async () => {
    const env = createEnv({
      alerts: [
        { id: 'a1', name: 'One', keywords: ['billy'], storeIds: ['294'], active: true },
        { id: 'a2', name: 'Two', keywords: ['billy'], storeIds: ['294'], active: true }
      ],
      lastSeenIds: [],
      seenIdsByAlert: { a1: ['listing-1'], a2: [] }
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          totalPages: 1,
          content: [{ id: 'group-1', title: 'BILLY shelf', offers: [{ id: 'listing-1' }] }]
        })
      }))
    );

    const response = await worker.fetch(
      new Request('https://worker.test/api/run-alerts?dryRun=1&debug=1', { method: 'POST' }),
      env
    );
    const data = await response.json();
    const alerts = data.summary.subscriptions[0].alerts;
    expect(alerts.find((item) => item.alertId === 'a1').offersSuppressedBySeen).toBe(1);
    expect(alerts.find((item) => item.alertId === 'a1').offersFresh).toBe(0);
    expect(alerts.find((item) => item.alertId === 'a2').offersFresh).toBe(1);
  });

  it('retains every current offer id instead of capping at 200', async () => {
    const offers = Array.from({ length: 201 }, (_, index) => ({
      id: `group-${index}`,
      title: 'BILLY shelf',
      offers: [{ id: `id-${index}` }]
    }));
    const record = {
      ...listingSubscription('https://push.example.com/sub-1', 'a-billy'),
      seenIdsByAlert: { 'a-billy': ['gone-id'] }
    };
    const kv = createMemoryKv({ 'sub:abc': JSON.stringify(record) });
    const env = {
      IKEA_API_BASE: 'https://ikea.example.test',
      ...(await generateVapidKeys()),
      SUBSCRIPTIONS: kv
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const target = new URL(url);
        if (target.hostname !== 'ikea.example.test') {
          return { ok: true, status: 201, text: async () => '' };
        }
        return { ok: true, json: async () => ({ totalPages: 1, content: offers }) };
      })
    );

    const first = await worker.fetch(new Request('https://worker.test/api/run-alerts', { method: 'POST' }), env);
    expect(first.status).toBe(200);
    const stored = JSON.parse(kv.data.get('sub:abc'));
    expect(stored.seenIdsByAlert['a-billy']).toHaveLength(201);
    expect(stored.seenIdsByAlert['a-billy']).not.toContain('gone-id');

    const second = await worker.fetch(
      new Request('https://worker.test/api/run-alerts?dryRun=1&debug=1', { method: 'POST' }),
      env
    );
    const data = await second.json();
    const alert = data.summary.subscriptions[0].alerts.find((item) => item.alertId === 'a-billy');
    expect(alert.offersFresh).toBe(0);
    expect(alert.offersSuppressedBySeen).toBe(201);
  });

  it('keeps seen ids from a store whose fetch failed', async () => {
    const record = {
      ...listingSubscription('https://push.example.com/sub-1', 'a-billy'),
      alerts: [
        {
          id: 'a-billy',
          name: 'Billy',
          keywords: ['billy'],
          storeIds: ['294', '203'],
          active: true
        }
      ],
      lastSeenIds: ['from-294']
    };
    const kv = createMemoryKv({ 'sub:abc': JSON.stringify(record) });
    const env = {
      IKEA_API_BASE: 'https://ikea.example.test',
      ...(await generateVapidKeys()),
      SUBSCRIPTIONS: kv
    };
    let wroclawDown = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const target = new URL(url);
        if (target.hostname !== 'ikea.example.test') {
          return { ok: true, status: 201, text: async () => '' };
        }
        const storeId = target.searchParams.get('storeIds');
        if (wroclawDown && storeId === '294') {
          return { ok: false, status: 503, text: async () => 'down' };
        }
        const id = storeId === '294' ? 'from-294' : 'from-203';
        return {
          ok: true,
          json: async () => ({
            totalPages: 1,
            content: [{ id: `g-${id}`, title: 'BILLY shelf', offers: [{ id }] }]
          })
        };
      })
    );

    const failedRun = await worker.fetch(new Request('https://worker.test/api/run-alerts', { method: 'POST' }), env);
    expect(failedRun.status).toBe(200);

    wroclawDown = false;
    const recovered = await worker.fetch(
      new Request('https://worker.test/api/run-alerts?dryRun=1&debug=1', { method: 'POST' }),
      env
    );
    const data = await recovered.json();
    const alert = data.summary.subscriptions[0].alerts.find((item) => item.alertId === 'a-billy');
    expect(alert.offersFresh).toBe(0);
    expect(alert.offersSuppressedBySeen).toBe(2);
  });

  it('keeps seen ids and alerts when the endpoint already exists', async () => {
    const kv = createMemoryKv();
    const env = { IKEA_API_BASE: 'https://ikea.example.test', SUBSCRIPTIONS: kv };
    const endpoint = 'https://push.example.com/sub-1';
    const originalAlerts = [
      { id: 'original', name: 'Billy', keywords: ['billy'], storeIds: ['294'], active: true }
    ];
    const subscribe = (body) =>
      worker.fetch(
        new Request('https://worker.test/api/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        }),
        env
      );

    const created = await subscribe({
      subscription: { endpoint, keys: { auth: 'a', p256dh: 'b' } },
      keywords: ['billy'],
      storeIds: ['294'],
      alerts: originalAlerts
    });
    expect(created.status).toBe(200);
    const key = [...kv.data.keys()][0];
    const stored = JSON.parse(kv.data.get(key));
    expect(stored.lastSeenIds).toEqual([]);
    expect(stored.alerts).toEqual(originalAlerts);
    stored.lastSeenIds = ['seen-1', 'seen-2'];
    kv.data.set(key, JSON.stringify(stored));

    const again = await subscribe({
      subscription: { endpoint, keys: { auth: 'rotated', p256dh: 'rotated-key' } },
      keywords: ['kallax'],
      storeIds: ['203'],
      alerts: [{ id: 'replacement', keywords: ['kallax'], storeIds: ['203'], active: true }]
    });
    expect(again.status).toBe(200);
    const next = JSON.parse(kv.data.get(key));
    expect(next.lastSeenIds).toEqual(['seen-1', 'seen-2']);
    expect(next.alerts).toEqual(originalAlerts);
    expect(next.keywords).toEqual(['kallax']);
    expect(next.storeIds).toEqual(['203']);
    expect(next.subscription.keys.auth).toBe('rotated');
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
