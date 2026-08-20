import { setTimeout as delay } from 'node:timers/promises';

function defaultSleep(ms) {
  return delay(ms);
}

export class VendorHttpClient {
  constructor({ baseUrl, fetchImpl = globalThis.fetch, sleep = defaultSleep, retryBaseMs = 250, retryMaxMs = 3000, maxAttempts = 4 } = {}) {
    if (!baseUrl) throw new Error('baseUrl is required');
    if (!fetchImpl) throw new Error('fetch implementation is required');
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.fetch = fetchImpl;
    this.sleep = sleep;
    this.retryBaseMs = retryBaseMs;
    this.retryMaxMs = retryMaxMs;
    this.maxAttempts = maxAttempts;
  }

  async fetchPollPage({ siteId, since, cursor = null }) {
    const url = new URL(`${this.baseUrl}/v1/chargers`);
    url.searchParams.set('site_id', siteId);
    url.searchParams.set('since', since);
    if (cursor) url.searchParams.set('cursor', cursor);

    let attempt = 0;
    while (attempt < this.maxAttempts) {
      attempt += 1;
      const response = await this.fetch(url, { method: 'GET' });

      if (response.status === 429) {
        const retryAfterHeader = response.headers?.get?.('Retry-After');
        let retryAfterSeconds = Number(retryAfterHeader || 0);
        try {
          const body = await response.clone().json();
          if (Number.isFinite(Number(body.retry_after_seconds))) retryAfterSeconds = Number(body.retry_after_seconds);
        } catch (_) {
          // keep header/default
        }
        if (attempt >= this.maxAttempts) throw new Error(`vendor rate limited after ${attempt} attempts`);
        await this.sleep(Math.max(1, retryAfterSeconds) * 1000);
        continue;
      }

      if (response.status >= 500) {
        if (attempt >= this.maxAttempts) throw new Error(`vendor 5xx after ${attempt} attempts`);
        const backoff = Math.min(this.retryMaxMs, this.retryBaseMs * 2 ** (attempt - 1));
        const jitter = Math.floor(Math.random() * Math.max(25, backoff / 5));
        await this.sleep(backoff + jitter);
        continue;
      }

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`vendor returned HTTP ${response.status}: ${text.slice(0, 200)}`);
      }

      return response.json();
    }
    throw new Error('unreachable retry state');
  }

  async fetchAllPages({ siteId, since, onPage }) {
    let cursor = null;
    let pages = 0;
    let totalEvents = 0;
    do {
      const page = await this.fetchPollPage({ siteId, since, cursor });
      pages += 1;
      totalEvents += Array.isArray(page.events) ? page.events.length : 0;
      if (onPage) await onPage(page);
      cursor = page.next_cursor || null;
    } while (cursor);
    return { pages, totalEvents };
  }
}
