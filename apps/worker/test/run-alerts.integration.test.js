import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { __testables } from '../src/index.js';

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

async function listingSubscription(endpoint, alertId) {
  const subscriptionKeys = await generateSubscriptionKeys();
  return {
    endpoint,
    subscription: {
      endpoint,
      keys: subscriptionKeys.keys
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

function concatBytes(...arrays) {
  const total = arrays.reduce((sum, array) => sum + array.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  arrays.forEach((array) => {
    output.set(array, offset);
    offset += array.length;
  });
  return output;
}

function base64UrlDecode(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    length * 8
  );
  return new Uint8Array(bits);
}

async function decryptPushBody(body, privateKey, authSecret, clientPublicKey) {
  const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
  const salt = bytes.slice(0, 16);
  const idLength = bytes[20];
  const serverPublicKey = bytes.slice(21, 21 + idLength);
  const ciphertext = bytes.slice(21 + idLength);
  const serverKey = await crypto.subtle.importKey(
    'raw',
    serverPublicKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: serverKey }, privateKey, 256)
  );
  const encoder = new TextEncoder();
  const ikm = await hkdf(
    authSecret,
    shared,
    concatBytes(encoder.encode('WebPush: info\0'), clientPublicKey, serverPublicKey),
    32
  );
  const contentKey = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);
  const aesKey = await crypto.subtle.importKey('raw', contentKey, { name: 'AES-GCM' }, false, ['decrypt']);
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aesKey, ciphertext)
  );
  let end = plain.length - 1;
  while (end >= 0 && plain[end] === 0) end -= 1;
  if (plain[end] !== 2) throw new Error('Invalid push padding');
  return JSON.parse(new TextDecoder().decode(plain.slice(0, end)));
}

async function generateSubscriptionKeys() {
  const keyPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', keyPair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return {
    keyPair,
    publicRaw,
    auth,
    keys: {
      p256dh: base64UrlEncode(publicRaw),
      auth: base64UrlEncode(auth)
    }
  };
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
      'sub:dead': JSON.stringify(await listingSubscription('https://push.example.com/dead', 'a-dead')),
      'sub:live': JSON.stringify(await listingSubscription('https://push.example.com/live', 'a-live'))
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
      'sub:flaky': JSON.stringify(await listingSubscription('https://push.example.com/flaky', 'a-flaky')),
      'sub:live': JSON.stringify(await listingSubscription('https://push.example.com/live', 'a-live'))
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
      ...(await listingSubscription('https://push.example.com/sub-1', 'a-billy')),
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
      ...(await listingSubscription('https://push.example.com/sub-1', 'a-billy')),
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

  it('keeps seen ids from pages that failed to load', async () => {
    const record = {
      ...(await listingSubscription('https://push.example.com/sub-1', 'a-billy')),
      seenIdsByAlert: { 'a-billy': ['later-page', 'page-0'] }
    };
    const kv = createMemoryKv({ 'sub:abc': JSON.stringify(record) });
    const env = {
      IKEA_API_BASE: 'https://ikea.example.test',
      ...(await generateVapidKeys()),
      SUBSCRIPTIONS: kv
    };
    let failLaterPage = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const target = new URL(url);
        if (target.hostname !== 'ikea.example.test') {
          return { ok: true, status: 201, text: async () => '' };
        }
        if (!failLaterPage) {
          return {
            ok: true,
            json: async () => ({
              totalPages: 1,
              content: [
                { id: 'g0', title: 'BILLY shelf', offers: [{ id: 'page-0' }] },
                { id: 'g1', title: 'BILLY shelf', offers: [{ id: 'later-page' }] }
              ]
            })
          };
        }
        const page = target.searchParams.get('page');
        if (page === '1') return { ok: false, status: 503, text: async () => 'down' };
        return {
          ok: true,
          json: async () => ({
            totalPages: 2,
            content: [{ id: 'g0', title: 'BILLY shelf', offers: [{ id: 'page-0' }] }]
          })
        };
      })
    );

    const failedPage = await worker.fetch(new Request('https://worker.test/api/run-alerts', { method: 'POST' }), env);
    expect(failedPage.status).toBe(200);
    failLaterPage = false;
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

  it('rejects a forced alert run unless the secret matches', async () => {
    const env = createEnv();
    const forced = (header) =>
      new Request('https://worker.test/api/run-alerts?force=1', {
        method: 'POST',
        headers: header ? { 'x-run-alerts-secret': header } : {}
      });

    expect((await worker.fetch(forced(), env)).status).toBe(401);
    expect((await worker.fetch(forced('s3cret'), env)).status).toBe(401);

    env.RUN_ALERTS_SECRET = 's3cret';
    expect((await worker.fetch(forced('nope'), env)).status).toBe(401);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ totalPages: 1, content: [] })
      }))
    );
    expect((await worker.fetch(forced('s3cret'), env)).status).toBe(200);
    const dryRun = await worker.fetch(
      new Request('https://worker.test/api/run-alerts?dryRun=1&debug=1', { method: 'POST' }),
      env
    );
    expect(dryRun.status).toBe(200);
  });

  it('sends the notification as an encrypted payload with a one-day TTL', async () => {
    const subscriptionKeys = await generateSubscriptionKeys();
    const endpoint = 'https://push.example.com/sub-1';
    const record = {
      endpoint,
      subscription: { endpoint, keys: subscriptionKeys.keys },
      alerts: [
        { id: 'a-billy', name: 'Billy', keywords: ['billy'], storeIds: ['294'], active: true }
      ],
      lastSeenIds: []
    };
    const kv = createMemoryKv({ 'sub:abc': JSON.stringify(record) });
    const env = {
      IKEA_API_BASE: 'https://ikea.example.test',
      ...(await generateVapidKeys()),
      SUBSCRIPTIONS: kv
    };
    let pushInit;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const target = new URL(url);
        if (target.hostname === 'ikea.example.test') {
          return {
            ok: true,
            json: async () => ({
              totalPages: 1,
              content: [{ id: 'g', title: 'BILLY shelf', offers: [{ id: 'new-1' }] }]
            })
          };
        }
        pushInit = init;
        return { ok: true, status: 201, text: async () => '' };
      })
    );

    const response = await worker.fetch(new Request('https://worker.test/api/run-alerts', { method: 'POST' }), env);
    expect(response.status).toBe(200);
    expect(pushInit.headers.TTL).toBe('86400');
    expect(pushInit.headers['Content-Encoding']).toBe('aes128gcm');
    expect(kv.data.has('notif:abc')).toBe(false);
    const payload = await decryptPushBody(
      pushInit.body,
      subscriptionKeys.keyPair.privateKey,
      subscriptionKeys.auth,
      subscriptionKeys.publicRaw
    );
    expect(payload.title).toBe('BILLY shelf');
    expect(payload.body).toBe('Billy: 1 new match(es).');
    expect(payload.alertId).toBe('a-billy');
    expect(payload.newCount).toBe(1);
    expect(payload.url).toContain('tab=alerts');
    expect(payload.url).toContain('alertId=a-billy');
  });

  it('puts a listing url in the payload for one item and an alert link for several', async () => {
    async function capturePayload(content) {
      const subscriptionKeys = await generateSubscriptionKeys();
      const endpoint = 'https://push.example.com/sub-1';
      const record = {
        endpoint,
        subscription: { endpoint, keys: subscriptionKeys.keys },
        alerts: [
          { id: 'a-billy', name: 'Billy', keywords: ['billy'], storeIds: ['294'], active: true }
        ],
        lastSeenIds: []
      };
      const env = {
        IKEA_API_BASE: 'https://ikea.example.test',
        ...(await generateVapidKeys()),
        SUBSCRIPTIONS: createMemoryKv({ 'sub:abc': JSON.stringify(record) })
      };
      let pushInit;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url, init) => {
          if (new URL(url).hostname === 'ikea.example.test') {
            return { ok: true, json: async () => ({ totalPages: 1, content }) };
          }
          pushInit = init;
          return { ok: true, status: 201, text: async () => '' };
        })
      );
      const response = await worker.fetch(new Request('https://worker.test/api/run-alerts', { method: 'POST' }), env);
      expect(response.status).toBe(200);
      return decryptPushBody(
        pushInit.body,
        subscriptionKeys.keyPair.privateKey,
        subscriptionKeys.auth,
        subscriptionKeys.publicRaw
      );
    }

    const one = await capturePayload([
      {
        id: 'g',
        title: 'BILLY shelf',
        storeId: '294',
        offers: [{ id: 'new-1', offerNumber: '875149632' }]
      }
    ]);
    expect(one.url).toBe('https://www.ikea.com/pl/pl/second-hand/buy-from-ikea/#/wrocław/875149632');

    vi.restoreAllMocks();
    const several = await capturePayload([
      {
        id: 'g1',
        title: 'BILLY shelf',
        storeId: '294',
        offers: [{ id: 'new-1', offerNumber: '875149632' }]
      },
      {
        id: 'g2',
        title: 'BILLY bookcase',
        storeId: '294',
        offers: [{ id: 'new-2', offerNumber: '111' }]
      }
    ]);
    expect(several.url.startsWith('/?')).toBe(true);
    expect(several.url).toContain('tab=alerts');
    expect(several.url).toContain('alertId=a-billy');
    expect(several.url).toContain('newCount=2');
    expect(several.url).not.toContain('ikea.com');
  });

  it('encrypts the RFC 8291 example payload', async () => {
    const receiverPublic = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
    const senderPublic = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
    const senderPrivate = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw';
    const rawPublic = base64UrlDecode(senderPublic);
    const serverKeyPair = {
      privateKey: await crypto.subtle.importKey(
        'jwk',
        {
          kty: 'EC',
          crv: 'P-256',
          x: base64UrlEncode(rawPublic.slice(1, 33)),
          y: base64UrlEncode(rawPublic.slice(33, 65)),
          d: senderPrivate
        },
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveBits']
      ),
      publicKey: await crypto.subtle.importKey(
        'jwk',
        {
          kty: 'EC',
          crv: 'P-256',
          x: base64UrlEncode(rawPublic.slice(1, 33)),
          y: base64UrlEncode(rawPublic.slice(33, 65))
        },
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        []
      )
    };
    const body = await __testables.encryptPayload(
      { keys: { p256dh: receiverPublic, auth: 'BTBZMqHH6r4Tts7J_aSIgg' } },
      'When I grow up, I want to be a watermelon',
      {
        salt: base64UrlDecode('DGv6ra1nlYgDCS1FRnbzlw'),
        serverKeyPair
      }
    );
    const expected = base64UrlDecode(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
    );
    expect(Buffer.from(body)).toEqual(Buffer.from(expected));
  });

  it('seeds a new alert with current matches and pushes only a later offer', async () => {
    const subscriptionKeys = await generateSubscriptionKeys();
    const endpoint = 'https://push.example.com/sub-new';
    const kv = createMemoryKv();
    const env = {
      IKEA_API_BASE: 'https://ikea.example.test',
      ...(await generateVapidKeys()),
      SUBSCRIPTIONS: kv
    };
    const offers = [
      { id: 'g1', title: 'BILLY shelf', offers: [{ id: 'billy-1' }] },
      { id: 'g2', title: 'BILLY bookcase', offers: [{ id: 'billy-2' }] }
    ];
    const pushBodies = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const target = new URL(url);
        if (target.hostname === 'ikea.example.test') {
          return { ok: true, json: async () => ({ totalPages: 1, content: offers }) };
        }
        pushBodies.push(init);
        return { ok: true, status: 201, text: async () => '' };
      })
    );

    const subscribe = await worker.fetch(
      new Request('https://worker.test/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: { endpoint, keys: subscriptionKeys.keys },
          keywords: ['billy'],
          storeIds: ['294']
        })
      }),
      env
    );
    expect(subscribe.status).toBe(200);

    const alert = { id: 'a-billy', name: 'billy', keywords: ['billy'], storeIds: ['294'], active: true };
    const syncAlerts = () =>
      worker.fetch(
        new Request('https://worker.test/api/alerts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint, alerts: [alert] })
        }),
        env
      );
    expect((await syncAlerts()).status).toBe(200);

    const first = await worker.fetch(
      new Request('https://worker.test/api/run-alerts?debug=1', { method: 'POST' }),
      env
    );
    const firstData = await first.json();
    const firstAlert = firstData.summary.subscriptions[0].alerts.find((item) => item.alertId === 'a-billy');
    expect(firstAlert.offersMatched).toBe(2);
    expect(firstAlert.offersFresh).toBe(0);
    expect(firstData.summary.notificationsSent).toBe(0);
    expect(pushBodies).toHaveLength(0);

    offers.push({ id: 'g3', title: 'BILLY door', offers: [{ id: 'billy-3' }] });
    expect((await syncAlerts()).status).toBe(200);

    const second = await worker.fetch(new Request('https://worker.test/api/run-alerts', { method: 'POST' }), env);
    expect(second.status).toBe(200);
    expect(pushBodies).toHaveLength(1);
    const payload = await decryptPushBody(
      pushBodies[0].body,
      subscriptionKeys.keyPair.privateKey,
      subscriptionKeys.auth,
      subscriptionKeys.publicRaw
    );
    expect(payload.newCount).toBe(1);
    expect(payload.alertId).toBe('a-billy');
  });
});

describe('service worker push', () => {
  function loadServiceWorker(windowClients = []) {
    const notifications = [];
    const fetches = [];
    const opened = [];
    const listeners = {};
    const self = {
      skipWaiting() {},
      location: { origin: 'https://app.test' },
      addEventListener(type, fn) {
        listeners[type] = fn;
      },
      clients: {
        claim: async () => {},
        matchAll: async () => windowClients,
        openWindow: async (url) => {
          opened.push(url);
          return null;
        }
      },
      registration: {
        showNotification: async (title, options) => {
          notifications.push({ title, options });
        },
        pushManager: {
          getSubscription: async () => ({ endpoint: 'https://push.example.com/sub-1' })
        }
      }
    };
    const context = vm.createContext({
      self,
      clients: self.clients,
      URL,
      console,
      fetch: async (url) => {
        fetches.push(String(url));
        return { ok: true, json: async () => ({ payload: { title: 'queued' } }) };
      },
      caches: {
        open: async () => ({ addAll: async () => {}, put: async () => {} }),
        keys: async () => [],
        delete: async () => {},
        match: async () => undefined
      }
    });
    vm.runInContext(readFileSync(new URL('../../web/public/sw.js', import.meta.url), 'utf8'), context);
    return { listeners, notifications, fetches, opened };
  }

  async function clickNotification(listeners, data) {
    let pending = Promise.resolve();
    const notification = {
      data,
      closed: false,
      close() {
        this.closed = true;
      }
    };
    listeners.notificationclick({
      notification,
      waitUntil(promise) {
        pending = promise;
      }
    });
    await pending;
    return notification;
  }

  it('shows the push payload and does not read the notification queue', async () => {
    const { listeners, notifications, fetches } = loadServiceWorker();
    const dispatch = async (event) => {
      let pending = Promise.resolve();
      listeners.push({
        ...event,
        waitUntil(promise) {
          pending = promise;
        }
      });
      await pending;
    };

    await dispatch({
      data: {
        json: () => ({
          title: 'BILLY shelf',
          body: 'Billy: 1 new match(es).',
          url: '/?tab=alerts&alertId=a-billy',
          alertId: 'a-billy',
          newCount: 1,
          notificationId: 'n1'
        })
      }
    });

    expect(fetches).toEqual([]);
    expect(notifications).toEqual([
      {
        title: 'BILLY shelf',
        options: {
          body: 'Billy: 1 new match(es).',
          data: {
            url: '/?tab=alerts&alertId=a-billy',
            alertId: 'a-billy',
            newCount: 1,
            notificationId: 'n1'
          }
        }
      }
    ]);

    fetches.length = 0;
    await dispatch({ data: null });
    expect(fetches).toEqual([]);
    expect(notifications[1].title).toBe('IKEA Second-Hand Alert');
  });

  it('focuses the open app for an alert and opens a listing in a new window', async () => {
    const navigated = [];
    const focused = [];
    const appClient = {
      url: 'https://app.test/',
      navigate: async (url) => {
        navigated.push(url);
      },
      focus: async () => {
        focused.push(appClient.url);
      }
    };
    const otherClient = { url: 'https://www.ikea.com/pl/pl/', focus: async () => focused.push('ikea') };
    const { listeners, opened } = loadServiceWorker([otherClient, appClient]);

    const alertClick = await clickNotification(listeners, {
      url: '/?tab=alerts&alertId=a-billy&newCount=2',
      alertId: 'a-billy',
      newCount: 2,
      notificationId: 'n1'
    });
    expect(alertClick.closed).toBe(true);
    expect(navigated).toEqual(['https://app.test/?tab=alerts&alertId=a-billy&newCount=2&notificationId=n1']);
    expect(focused).toEqual(['https://app.test/']);
    expect(opened).toEqual([]);

    const listing = 'https://www.ikea.com/pl/pl/second-hand/buy-from-ikea/#/wrocław/875149632';
    const listingClick = await clickNotification(listeners, {
      url: listing,
      alertId: 'a-billy',
      newCount: 1,
      notificationId: 'n2'
    });
    expect(listingClick.closed).toBe(true);
    expect(navigated).toEqual(['https://app.test/?tab=alerts&alertId=a-billy&newCount=2&notificationId=n1']);
    expect(focused).toEqual(['https://app.test/']);
    expect(opened).toEqual([new URL(listing).href]);

    const { listeners: freshListeners, opened: freshOpened } = loadServiceWorker();
    const coldClick = await clickNotification(freshListeners, {
      url: '/?tab=alerts&alertId=a-billy',
      alertId: 'a-billy'
    });
    expect(coldClick.closed).toBe(true);
    expect(freshOpened).toEqual(['https://app.test/?tab=alerts&alertId=a-billy']);
  });
});
