import test from 'node:test';
import assert from 'node:assert/strict';
import { VendorHttpClient } from '../src/services/vendorHttpClient.mjs';

function response(status, body, headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name) => headers[name] || headers[name.toLowerCase()] || null },
    async json() { return body; },
    async text() { return JSON.stringify(body); },
    clone() { return response(status, body, headers); }
  };
}

test('poll client honors 429 retry and succeeds', async () => {
  const calls = [];
  const client = new VendorHttpClient({
    baseUrl: 'http://vendor.test',
    sleep: async (ms) => calls.push({ sleep: ms }),
    fetchImpl: async () => {
      calls.push({ fetch: true });
      return calls.filter((c) => c.fetch).length === 1
        ? response(429, { error: 'rate_limited', retry_after_seconds: 1 }, { 'Retry-After': '1' })
        : response(200, { site_id: 'S-IN-0007', events: [] });
    }
  });
  const page = await client.fetchPollPage({ siteId: 'S-IN-0007', since: '2026-06-09T00:00:00Z' });
  assert.equal(page.site_id, 'S-IN-0007');
  assert.equal(calls.filter((c) => c.fetch).length, 2);
  assert.equal(calls.find((c) => c.sleep)?.sleep, 1000);
});

test('poll client fails after bounded retry on persistent 5xx', async () => {
  const client = new VendorHttpClient({
    baseUrl: 'http://vendor.test',
    sleep: async () => {},
    retryBaseMs: 1,
    retryMaxMs: 1,
    maxAttempts: 2,
    fetchImpl: async () => response(500, { error: 'internal' })
  });
  await assert.rejects(
    () => client.fetchPollPage({ siteId: 'S-IN-0007', since: '2026-06-09T00:00:00Z' }),
    /vendor 5xx after 2 attempts/
  );
});
