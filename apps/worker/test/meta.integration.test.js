import { describe, expect, it } from 'vitest';
import worker from '../src/index.js';

describe('GET /api/meta', () => {
  it('returns the VAPID public key and never the private key', async () => {
    const env = {
      WORKER_VERSION_ID: 'version-test',
      VAPID_PUBLIC_KEY: 'public-key-value',
      VAPID_PRIVATE_KEY: 'private-key-value'
    };

    const response = await worker.fetch(new Request('https://worker.test/api/meta'), env);
    const body = await response.text();
    const data = JSON.parse(body);

    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(data).toEqual({
      versionId: 'version-test',
      publicKey: 'public-key-value'
    });
    expect(body).not.toContain('private-key-value');
    expect(body).not.toContain('VAPID_PRIVATE_KEY');
  });
});
