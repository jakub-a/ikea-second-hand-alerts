import { normalizeForMatch } from '../../../shared/normalize-for-match.js';
import { buildQueryVariants, normalizeQuery, parseStoreIdList } from '../../../shared/search-utils.js';

const json = (data, init = {}) =>
  new Response(JSON.stringify(data), {
    headers: { 'Content-Type': 'application/json', ...init.headers },
    ...init
  });

const text = (data, init = {}) =>
  new Response(data, {
    headers: { 'Content-Type': 'text/plain', ...init.headers },
    ...init
  });

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-run-alerts-secret'
};

const encoder = new TextEncoder();

function parseStores(env) {
  try {
    const stores = JSON.parse(env.STORES_JSON || '[]');
    if (Array.isArray(stores)) return stores;
  } catch (err) {
    return [];
  }
  return [];
}

async function hashEndpoint(endpoint) {
  const data = encoder.encode(endpoint);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashText(value) {
  const data = encoder.encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function base64UrlEncode(bytes) {
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(str.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatBytes(...arrays) {
  const total = arrays.reduce((sum, arr) => sum + arr.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  arrays.forEach((arr) => {
    output.set(arr, offset);
    offset += arr.length;
  });
  return output;
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt,
      info
    },
    key,
    length * 8
  );
  return new Uint8Array(bits);
}

async function encryptPayload(subscription, payload, options = {}) {
  const clientPublicKey = base64UrlDecode(subscription.keys.p256dh);
  const authSecret = base64UrlDecode(subscription.keys.auth);
  const serverKeyPair = options.serverKeyPair || await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const serverPublicKeyRaw = new Uint8Array(await crypto.subtle.exportKey('raw', serverKeyPair.publicKey));

  const clientPublicKeyCrypto = await crypto.subtle.importKey(
    'raw',
    clientPublicKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: clientPublicKeyCrypto },
      serverKeyPair.privateKey,
      256
    )
  );
  const ikm = await hkdf(
    authSecret,
    sharedSecret,
    concatBytes(encoder.encode('WebPush: info\0'), clientPublicKey, serverPublicKeyRaw),
    32
  );
  const salt = options.salt || crypto.getRandomValues(new Uint8Array(16));
  const contentEncryptionKey = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);
  const cek = await crypto.subtle.importKey('raw', contentEncryptionKey, { name: 'AES-GCM' }, false, ['encrypt']);
  const plaintext = concatBytes(encoder.encode(payload), new Uint8Array([2]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, cek, plaintext)
  );
  const recordSize = 4096;
  return concatBytes(
    salt,
    new Uint8Array([(recordSize >> 24) & 0xff, (recordSize >> 16) & 0xff, (recordSize >> 8) & 0xff, recordSize & 0xff]),
    new Uint8Array([serverPublicKeyRaw.length]),
    serverPublicKeyRaw,
    ciphertext
  );
}

async function createVapidJwt(audience, publicKey, privateKey) {
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const exp = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
  const payload = base64UrlEncode(
    encoder.encode(JSON.stringify({ aud: audience, exp, sub: 'mailto:alerts@example.com' }))
  );
  const token = `${header}.${payload}`;

  const publicBytes = base64UrlDecode(publicKey);
  const x = base64UrlEncode(publicBytes.slice(1, 33));
  const y = base64UrlEncode(publicBytes.slice(33, 65));
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    x,
    y,
    d: privateKey
  };

  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    encoder.encode(token)
  );

  const signatureBase64 = base64UrlEncode(new Uint8Array(signature));
  return `${token}.${signatureBase64}`;
}

function matchesKeywords(offer, keywords) {
  const normalizedKeywords = normalizeAlertKeywords(keywords);
  if (normalizedKeywords.length === 0) return false;
  const title = offer?.title || offer?.name || '';
  const description = offer?.description || offer?.shortDescription || '';
  const textValue = `${title} ${description}`;
  return normalizedKeywords.some((keyword) => matchKeyword(textValue, keyword));
}

function normalizeAlertKeywords(keywords) {
  if (!Array.isArray(keywords)) return [];
  const normalized = keywords
    .map((keyword) => normalizeForMatch(keyword))
    .filter((keyword) => keyword.length >= 2);
  return [...new Set(normalized)];
}

function matchKeyword(offerText, keyword) {
  const normalizedText = normalizeForMatch(offerText);
  const normalizedKeyword = normalizeForMatch(keyword);
  if (!normalizedText || normalizedKeyword.length < 2) return false;

  if (normalizedText.includes(normalizedKeyword)) return true;
  const keywordTokens = normalizedKeyword.split(' ').filter((token) => token.length >= 2);
  if (keywordTokens.length <= 1) return false;
  return keywordTokens.every((token) => normalizedText.includes(token));
}

const MAX_PAGES = 20;

async function fetchOffersPage({ storeId, languageCode, size, page, query }, env) {
  const params = new URLSearchParams({
    languageCode: languageCode || 'pl',
    size: size || '32',
    storeIds: storeId,
    page: page || '0'
  });
  if (query) params.set('query', query);
  const url = `${env.IKEA_API_BASE}/offers/grouped/search?${params}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json'
    }
  });
  if (!res.ok) throw new Error(`IKEA API error: ${res.status}`);
  return res.json();
}

function mergeUniqueOffersById(...offerGroups) {
  const merged = [];
  const seen = new Set();
  for (const offers of offerGroups) {
    for (const offer of offers) {
      const id =
        offer?.offers?.[0]?.id ||
        offer?.offers?.[0]?.offerUuid ||
        offer?.id ||
        offer?.offerId ||
        offer?.articleNumbers?.[0] ||
        offer?.articleNumber;
      const key = id ? String(id) : JSON.stringify(offer);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(offer);
    }
  }
  return merged;
}

async function fetchOffers({ storeIds, languageCode, size, query }, env, { allPages = false } = {}) {
  const first = await fetchOffersPage({ storeId: storeIds, languageCode, size, page: '0', query }, env);
  if (!allPages) return first;

  const totalPages = Math.min(first?.totalPages || 1, MAX_PAGES);
  if (totalPages <= 1) return first;

  const merged = {
    ...first,
    content: Array.isArray(first.content) ? [...first.content] : []
  };

  let incomplete = false;
  for (let page = 1; page < totalPages; page += 1) {
    try {
      const next = await fetchOffersPage({ storeId: storeIds, languageCode, size, page: String(page), query }, env);
      if (Array.isArray(next?.content)) merged.content.push(...next.content);
    } catch (err) {
      console.error(`[fetchOffers] page ${page} failed: ${err?.message || err}`);
      incomplete = true;
      break;
    }
  }

  merged.numberOfElements = merged.content.length;
  if (incomplete) merged.incomplete = true;
  return merged;
}

async function fetchAlertQuery({ storeId, query }, env) {
  const normalizedQuery = normalizeQuery(query);
  if (!normalizedQuery) return [];

  const queryVariants = buildQueryVariants(normalizedQuery);
  const primaryQuery = queryVariants[0] || undefined;
  const payload = await fetchOffers(
    { storeIds: String(storeId), query: primaryQuery },
    env,
    { allPages: true }
  );
  let incomplete = payload?.incomplete === true;
  let offers = extractOffers(payload);
  if (offers.length === 0 && queryVariants.length > 1) {
    const fallbackPayloads = await Promise.all(
      queryVariants.slice(1).map((variant) =>
        fetchOffers({ storeIds: String(storeId), query: variant }, env, { allPages: true })
      )
    );
    incomplete = incomplete || fallbackPayloads.some((item) => item?.incomplete === true);
    offers = mergeUniqueOffersById(offers, ...fallbackPayloads.map((item) => extractOffers(item)));
  }
  return { offers, incomplete };
}

function extractOffers(payload) {
  if (!payload) return [];
  if (Array.isArray(payload.content)) return payload.content;
  if (Array.isArray(payload.offers)) return payload.offers;
  if (Array.isArray(payload.items)) return payload.items;
  if (Array.isArray(payload.groupedOffers)) return payload.groupedOffers;
  if (Array.isArray(payload.groups)) {
    const grouped = payload.groups.flatMap((group) => group?.offers || []);
    if (grouped.length > 0) return grouped;
  }
  if (Array.isArray(payload.data)) return payload.data;
  return [];
}

async function handleItems(request, env) {
  const { searchParams } = new URL(request.url);
  const rawStoreIds = searchParams.get('storeIds');
  const storeIdList = parseStoreIdList(rawStoreIds);
  if (storeIdList.length === 0) return json({ error: 'Missing storeIds' }, { status: 400, headers: corsHeaders });

  const languageCode = searchParams.get('languageCode') || 'pl';
  const size = searchParams.get('size') || '32';
  const allPages = searchParams.get('allPages') === '1';
  const debugEnabled = searchParams.get('debug') === '1' || request.headers.get('x-debug-search') === '1';
  const normalizedQuery = normalizeQuery(searchParams.get('query') || '');
  const queryVariants = buildQueryVariants(normalizedQuery);
  const primaryQuery = queryVariants[0] || undefined;
  const storeIds = storeIdList.join(',');

  const payload = await fetchOffers(
    { storeIds, languageCode, size, query: primaryQuery },
    env,
    { allPages }
  );
  if (payload) delete payload.incomplete;

  const rawOffers = extractOffers(payload);
  let finalOffers = rawOffers;

  // Single-store search can occasionally miss relevant results on stricter phrase matching.
  if (storeIdList.length === 1 && rawOffers.length === 0 && queryVariants.length > 1) {
    const fallbackPayloads = await Promise.all(
      queryVariants.slice(1).map((variant) =>
        fetchOffers({ storeIds, languageCode, size, query: variant }, env, { allPages })
      )
    );
    const fallbackOffers = fallbackPayloads.flatMap((item) => {
      if (item) delete item.incomplete;
      return extractOffers(item);
    });
    finalOffers = mergeUniqueOffersById(rawOffers, fallbackOffers);
  }

  const outputPayload = {
    ...payload,
    content: finalOffers
  };

  if (!debugEnabled) {
    return json(outputPayload, { headers: corsHeaders });
  }

  const requestFingerprint = await hashText(
    JSON.stringify({
      storeIdList,
      normalizedQuery,
      allPages,
      size,
      languageCode
    })
  );

  const debug = {
    requestFingerprint,
    storeIds: rawStoreIds,
    storeIdList,
    query: normalizedQuery,
    queryVariants,
    allPages,
    rawCount: rawOffers.length,
    normalizedCount: finalOffers.length
  };

  console.log('[items-debug]', JSON.stringify(debug));
  return json({ ...outputPayload, debug }, { headers: corsHeaders });
}

async function handleSubscribe(request, env) {
  const body = await request.json();
  const { subscription, keywords, storeIds, alerts } = body || {};

  if (!subscription?.endpoint || !storeIds || storeIds.length === 0) {
    return json({ error: 'Missing subscription or storeId' }, { status: 400, headers: corsHeaders });
  }

  const key = await hashEndpoint(subscription.endpoint);
  let existing = null;
  const existingRaw = await env.SUBSCRIPTIONS.get(`sub:${key}`);
  if (existingRaw) {
    try {
      existing = JSON.parse(existingRaw);
    } catch (err) {
      existing = null;
    }
  }
  const record = {
    ...(existing || {}),
    endpoint: subscription.endpoint,
    subscription,
    keywords: Array.isArray(keywords) ? keywords : [],
    storeIds: Array.isArray(storeIds) ? storeIds : [storeIds],
    alerts: existing && Array.isArray(existing.alerts) ? existing.alerts : (Array.isArray(alerts) ? alerts : []),
    lastSeenIds: existing && Array.isArray(existing.lastSeenIds) ? existing.lastSeenIds : []
  };

  await env.SUBSCRIPTIONS.put(`sub:${key}`, JSON.stringify(record));
  return json({ ok: true }, { headers: corsHeaders });
}

async function handleUnsubscribe(request, env) {
  const body = await request.json();
  const { endpoint } = body || {};
  if (!endpoint) return json({ error: 'Missing endpoint' }, { status: 400, headers: corsHeaders });

  const key = await hashEndpoint(endpoint);
  await env.SUBSCRIPTIONS.delete(`sub:${key}`);
  return json({ ok: true }, { headers: corsHeaders });
}

async function handleTestNotification(request, env) {
  const body = await request.json();
  const { endpoint } = body || {};
  if (!endpoint) return json({ error: 'Missing endpoint' }, { status: 400, headers: corsHeaders });

  const key = await hashEndpoint(endpoint);
  const raw = await env.SUBSCRIPTIONS.get(`sub:${key}`);
  if (!raw) return json({ error: 'Subscription not found' }, { status: 404, headers: corsHeaders });

  const payload = {
    title: 'IKEA Second-Hand Test',
    body: 'This is a test notification.',
    url: '/?test=1',
    alertId: null,
    newCount: 0
  };

  const record = JSON.parse(raw);
  const result = await sendPush(record.subscription, payload, env);

  return json({ ok: true, status: result.status }, { headers: corsHeaders });
}

async function seenIdsForNewAlert(alert, env) {
  const keywords = (alert.keywords || []).map((keyword) => normalizeQuery(keyword)).filter(Boolean);
  const storeIds = Array.isArray(alert.storeIds) ? alert.storeIds : [];
  if (keywords.length === 0 || storeIds.length === 0) return [];
  const groups = [];
  for (const storeId of storeIds) {
    for (const keyword of keywords) {
      const fetched = await fetchAlertQuery({ storeId, query: keyword }, env);
      if (fetched.incomplete) return null;
      groups.push(fetched.offers);
    }
  }
  const offers = mergeUniqueOffersById(...groups);
  return [...new Set(offers.flatMap((offer) => resolveOfferIds(offer)))];
}

async function handleAlerts(request, env) {
  const body = await request.json();
  const { endpoint, alerts } = body || {};
  if (!endpoint) return json({ error: 'Missing endpoint' }, { status: 400, headers: corsHeaders });

  const key = await hashEndpoint(endpoint);
  const raw = await env.SUBSCRIPTIONS.get(`sub:${key}`);
  if (!raw) return json({ error: 'Subscription not found' }, { status: 404, headers: corsHeaders });

  const record = JSON.parse(raw);
  const previousIds = new Set(
    (Array.isArray(record.alerts) ? record.alerts : []).map((alert) => alert?.id).filter(Boolean)
  );
  record.alerts = Array.isArray(alerts) ? alerts : [];
  const seenIdsByAlert = { ...(record.seenIdsByAlert || {}) };
  let seeded = false;
  for (const alert of record.alerts) {
    const alertId = alert?.id;
    if (!alertId || previousIds.has(alertId) || Array.isArray(seenIdsByAlert[alertId])) continue;
    let ids = null;
    try {
      ids = await seenIdsForNewAlert(alert, env);
    } catch (err) {
      continue;
    }
    if (!Array.isArray(ids)) continue;
    seenIdsByAlert[alertId] = ids;
    seeded = true;
  }
  if (seeded) record.seenIdsByAlert = seenIdsByAlert;
  await env.SUBSCRIPTIONS.put(`sub:${key}`, JSON.stringify(record));
  return json({ ok: true }, { headers: corsHeaders });
}

async function handleTestAlert(request, env) {
  const body = await request.json();
  const { endpoint, alert } = body || {};
  if (!endpoint || !alert) return json({ error: 'Missing endpoint or alert' }, { status: 400, headers: corsHeaders });

  const key = await hashEndpoint(endpoint);
  const raw = await env.SUBSCRIPTIONS.get(`sub:${key}`);
  if (!raw) return json({ error: 'Subscription not found' }, { status: 404, headers: corsHeaders });
  const record = JSON.parse(raw);
  const alertId = alert.id || null;
  const alertKeywords = Array.isArray(alert.keywords) ? alert.keywords : [];
  const alertStores = Array.isArray(alert.storeIds) ? alert.storeIds : [];
  const notificationId = crypto.randomUUID();
  const payload = {
    title: alert.name || 'IKEA Alert Test',
    body: `Test alert: ${alertKeywords.join(', ')}`,
    url: (() => {
      const params = new URLSearchParams();
      params.set('tab', 'alerts');
      if (alertId) params.set('alertId', alertId);
      if (alertStores.length) params.set('stores', alertStores.join(','));
      if (alertKeywords.length) params.set('keywords', alertKeywords.join(','));
      params.set('notificationId', notificationId);
      const qs = params.toString();
      return qs ? `/?${qs}` : '/';
    })(),
    alertId,
    newCount: 0,
    notificationId
  };

  const result = await sendPush(record.subscription, payload, env);
  return json({ ok: true, status: result.status }, { headers: corsHeaders });
}

async function sendPush(subscription, payload, env) {
  const endpoint = subscription?.endpoint;
  if (!endpoint) throw new Error('Missing subscription endpoint');

  const audience = new URL(endpoint).origin;
  const jwt = await createVapidJwt(audience, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  const body = await encryptPayload(subscription, JSON.stringify(payload));
  const headers = {
    TTL: '86400',
    Authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`,
    'Crypto-Key': `p256ecdsa=${env.VAPID_PUBLIC_KEY}`,
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream'
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body
  });

  if (!res.ok) {
    const textBody = await res.text();
    const error = new Error(`Push failed: ${res.status} ${textBody}`);
    error.status = res.status;
    throw error;
  }

  return { status: res.status };
}

function resolveOfferIds(offer) {
  if (Array.isArray(offer?.offers)) {
    const childIds = [];
    for (const child of offer.offers) {
      const id = child?.id || child?.offerUuid;
      if (id) childIds.push(id);
    }
    if (childIds.length > 0) return childIds;
  }
  const fallback =
    offer?.id ||
    offer?.offerId ||
    offer?.articleNumbers?.[0] ||
    offer?.articleNumber ||
    null;
  return fallback ? [fallback] : [];
}

function resolveOfferId(offer) {
  return resolveOfferIds(offer)[0] || null;
}

function pushMissSample(samples, reason, offer) {
  if (samples.length >= 5) return;
  samples.push({
    reason,
    offerId: resolveOfferId(offer),
    title: offer?.title || offer?.name || 'unknown'
  });
}

const STORE_SLUG_BY_ID = {
  '188': 'warszawa+janki',
  '203': 'gdańsk',
  '204': 'kraków',
  '205': 'poznań',
  '294': 'wrocław',
  '306': 'katowice',
  '307': 'warszawa+targówek',
  '311': 'lublin',
  '329': 'łódź',
  '429': 'bydgoszcz'
};

function listingUrlForOffer(offer) {
  const child = Array.isArray(offer?.offers) ? offer.offers[0] : null;
  const direct = offer?.url || offer?.productUrl || child?.url || child?.productUrl;
  if (typeof direct === 'string' && /^https?:\/\//i.test(direct)) return direct;
  const offerNumber = child?.offerNumber || offer?.offerNumber;
  const storeId = String(offer?.storeId || offer?.storeID || offer?.store || '');
  const slug = STORE_SLUG_BY_ID[storeId];
  if (!offerNumber || !slug) return '';
  return `https://www.ikea.com/pl/pl/second-hand/buy-from-ikea/#/${slug}/${offerNumber}`;
}

async function processSubscriptions(env, options = {}) {
  const debug = options.debug === true;
  const dryRun = options.dryRun === true;
  const summary = {
    startedAt: new Date().toISOString(),
    dryRun,
    force: options.force === true,
    subscriptionsProcessed: 0,
    alertsEvaluated: 0,
    notificationsQueued: 0,
    notificationsSent: 0,
    subscriptions: []
  };

  let cursor = undefined;
  do {
    const list = await env.SUBSCRIPTIONS.list({ prefix: 'sub:', cursor, limit: 1000 });
    cursor = list.cursor;

    for (const key of list.keys) {
      const raw = await env.SUBSCRIPTIONS.get(key.name);
      if (!raw) continue;
      const record = JSON.parse(raw);
      const subscriptionSummary = {
        subscriptionId: key.name.replace('sub:', '').slice(0, 12),
        activeAlerts: 0,
        fetchErrors: [],
        alerts: []
      };
      const alerts = Array.isArray(record.alerts) && record.alerts.length > 0
        ? record.alerts
        : [
            {
              id: 'legacy',
              name: 'Default alert',
              keywords: record.keywords || [],
              storeIds: record.storeIds || [],
              active: true
            }
          ];

      const activeAlerts = alerts.filter((alert) => alert.active);
      subscriptionSummary.activeAlerts = activeAlerts.length;
      const offerCache = new Map();

      async function loadKeywordOffers(storeId, keyword) {
        const query = normalizeQuery(keyword);
        const cacheKey = `${String(storeId)}\0${query}`;
        if (offerCache.has(cacheKey)) return offerCache.get(cacheKey);
        let result;
        try {
          const fetched = await fetchAlertQuery({ storeId, query }, env);
          result = { ok: !fetched.incomplete, offers: fetched.offers };
        } catch (err) {
          result = { ok: false, offers: [], error: err };
          if (debug) {
            subscriptionSummary.fetchErrors.push({
              storeId,
              query,
              error: err?.message || 'unknown_error'
            });
          }
        }
        offerCache.set(cacheKey, result);
        return result;
      }

      const endpointKey = key.name.replace('sub:', '');
      let subscriptionRemoved = false;
      const seenIdsByAlert = { ...(record.seenIdsByAlert || {}) };
      for (const alert of activeAlerts) {
        summary.alertsEvaluated += 1;
        const alertId = alert.id || 'legacy';
        const storedIds = Array.isArray(seenIdsByAlert[alertId])
          ? seenIdsByAlert[alertId]
          : (record.lastSeenIds || []);
        const seen = options.force ? new Set() : new Set(storedIds);
        const normalizedKeywords = normalizeAlertKeywords(alert.keywords || []);
        const groups = [];
        const keywords = (alert.keywords || []).map((keyword) => normalizeQuery(keyword)).filter(Boolean);
        let alertFetchFailed = false;
        for (const storeId of alert.storeIds || []) {
          for (const keyword of keywords) {
            const result = await loadKeywordOffers(storeId, keyword);
            if (!result.ok) alertFetchFailed = true;
            groups.push(result.offers);
          }
        }
        const perStoreOffers = groups.length > 0 ? mergeUniqueOffersById(...groups) : [];
        if (!dryRun && keywords.length > 0 && (alert.storeIds || []).length > 0) {
          const currentIds = perStoreOffers.flatMap((offer) => resolveOfferIds(offer));
          seenIdsByAlert[alertId] = alertFetchFailed
            ? [...new Set([...storedIds, ...currentIds])]
            : [...new Set(currentIds)];
        }
        const alertDebug = {
          alertId: alert.id || 'unknown',
          name: alert.name || 'Alert',
          keywords: normalizedKeywords,
          offersScanned: perStoreOffers.length,
          offersMatched: 0,
          offersFresh: 0,
          offersSuppressedBySeen: 0,
          offersMissingId: 0,
          sampleMissReasons: []
        };
        const matches = [];
        for (const offer of perStoreOffers) {
          if (normalizedKeywords.length === 0 || !matchesKeywords(offer, normalizedKeywords)) {
            pushMissSample(alertDebug.sampleMissReasons, 'keyword_miss', offer);
            continue;
          }
          matches.push(offer);
        }
        alertDebug.offersMatched = matches.length;

        const fresh = [];
        for (const offer of matches) {
          const ids = resolveOfferIds(offer);
          if (ids.length === 0) {
            alertDebug.offersMissingId += 1;
            pushMissSample(alertDebug.sampleMissReasons, 'missing_offer_id', offer);
            continue;
          }
          if (ids.every((id) => seen.has(id))) {
            alertDebug.offersSuppressedBySeen += 1;
            pushMissSample(alertDebug.sampleMissReasons, 'seen_offer', offer);
            continue;
          }
          fresh.push(offer);
        }
        alertDebug.offersFresh = fresh.length;

        if (debug) subscriptionSummary.alerts.push(alertDebug);
        if (fresh.length === 0) continue;

        const first = fresh[0];
        const title = first?.title || first?.name || 'New IKEA listing';
        const alertName = alert.name || 'Alert';
        const body = `${alertName}: ${fresh.length} new match(es).`;
        const notificationId = crypto.randomUUID();
        const params = new URLSearchParams();
        params.set('tab', 'alerts');
        if (alert.id) params.set('alertId', alert.id);
        if (alert.storeIds?.length) params.set('stores', alert.storeIds.join(','));
        if (alert.keywords?.length) params.set('keywords', alert.keywords.join(','));
        params.set('newCount', String(fresh.length));
        params.set('notificationId', notificationId);
        const alertUrl = params.toString() ? `/?${params}` : '/';
        const listingUrl = fresh.length === 1 ? listingUrlForOffer(first) : '';
        const url = listingUrl || alertUrl;
        const payload = {
          title,
          body,
          url,
          alertId: alert.id || null,
          newCount: fresh.length,
          notificationId
        };
        if (!dryRun) {
          try {
            await sendPush(record.subscription, payload, env);
            summary.notificationsQueued += 1;
            summary.notificationsSent += 1;
          } catch (err) {
            console.error(`[push] ${endpointKey}: ${err?.message || err}`);
            if (err?.status === 404 || err?.status === 410) {
              await env.SUBSCRIPTIONS.delete(key.name);
              await env.SUBSCRIPTIONS.delete(`notif:${endpointKey}`);
              subscriptionRemoved = true;
              break;
            }
          }
        }
      }

      if (!dryRun && !subscriptionRemoved) {
        record.seenIdsByAlert = seenIdsByAlert;
        await env.SUBSCRIPTIONS.put(key.name, JSON.stringify(record));
      }
      summary.subscriptionsProcessed += 1;
      if (debug) summary.subscriptions.push(subscriptionSummary);
    }
  } while (cursor);

  summary.finishedAt = new Date().toISOString();
  return summary;
}

export const __testables = {
  extractOffers,
  mergeUniqueOffersById,
  matchesKeywords,
  normalizeAlertKeywords,
  matchKeyword,
  resolveOfferId,
  encryptPayload
};

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return text('', { headers: corsHeaders });
    }

    const url = new URL(request.url);
  if (url.pathname === '/api/items' && request.method === 'GET') {
    return handleItems(request, env);
  }

  if (url.pathname === '/api/stores' && request.method === 'GET') {
    return json({ stores: parseStores(env) }, { headers: corsHeaders });
  }

    if (url.pathname === '/api/subscribe' && request.method === 'POST') {
      return handleSubscribe(request, env);
    }

    if (url.pathname === '/api/unsubscribe' && request.method === 'POST') {
      return handleUnsubscribe(request, env);
    }

    if (url.pathname === '/api/test-notification' && request.method === 'POST') {
      return handleTestNotification(request, env);
    }

    if (url.pathname === '/api/alerts' && request.method === 'POST') {
      return handleAlerts(request, env);
    }

    if (url.pathname === '/api/meta' && request.method === 'GET') {
      return json(
        {
          versionId: env.WORKER_VERSION_ID || 'unknown',
          publicKey: env.VAPID_PUBLIC_KEY || null
        },
        { headers: corsHeaders }
      );
    }

    if (url.pathname === '/api/test-alert' && request.method === 'POST') {
      return handleTestAlert(request, env);
    }

  if (url.pathname === '/api/run-alerts' && request.method === 'POST') {
    const { searchParams } = new URL(request.url);
    const force = searchParams.get('force') === '1';
    if (force) {
      const expected = env.RUN_ALERTS_SECRET;
      const provided = request.headers.get('x-run-alerts-secret');
      if (!expected || provided !== expected) {
        return json({ error: 'Unauthorized' }, { status: 401, headers: corsHeaders });
      }
    }
    const dryRun = searchParams.get('dryRun') === '1';
    const debug = searchParams.get('debug') === '1';
    const summary = await processSubscriptions(env, { force, dryRun, debug });
    if (debug) return json({ ok: true, force, dryRun, debug, summary }, { headers: corsHeaders });
    return json({ ok: true, force, dryRun }, { headers: corsHeaders });
  }

  if (url.pathname === '/api/debug-subscription' && request.method === 'GET') {
    const { searchParams } = new URL(request.url);
    const endpoint = searchParams.get('endpoint');
    if (!endpoint) return json({ error: 'Missing endpoint' }, { status: 400, headers: corsHeaders });
    const key = await hashEndpoint(endpoint);
    const raw = await env.SUBSCRIPTIONS.get(`sub:${key}`);
    if (!raw) return json({ error: 'Subscription not found' }, { status: 404, headers: corsHeaders });
    return json({ ok: true, record: JSON.parse(raw) }, { headers: corsHeaders });
  }

    return json({ error: 'Not found' }, { status: 404, headers: corsHeaders });
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(processSubscriptions(env, { dryRun: false, debug: false }));
  }
};
