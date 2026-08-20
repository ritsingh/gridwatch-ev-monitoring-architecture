import { VendorHttpClient } from './vendorHttpClient.mjs';
import { ingestPollPage } from './ingestionService.mjs';

export async function runPollForSite(pool, { siteId, vendorBaseUrl, retryBaseMs, retryMaxMs }) {
  const checkpoint = await pool.query(
    `INSERT INTO poll_checkpoints(site_id)
     VALUES($1)
     ON CONFLICT(site_id) DO NOTHING
     RETURNING high_watermark`,
    [siteId]
  );

  const existing = checkpoint.rows[0] || (await pool.query('SELECT high_watermark FROM poll_checkpoints WHERE site_id=$1', [siteId])).rows[0];
  const since = existing.high_watermark.toISOString ? existing.high_watermark.toISOString() : new Date(existing.high_watermark).toISOString();
  const client = new VendorHttpClient({ baseUrl: vendorBaseUrl, retryBaseMs, retryMaxMs });

  let latestTs = new Date(since);
  const pageSummaries = [];
  const pollResult = await client.fetchAllPages({
    siteId,
    since,
    async onPage(page) {
      const summary = await ingestPollPage(pool, page);
      pageSummaries.push(summary);
      for (const ev of page.events || []) {
        if (typeof ev.ts === 'string') {
          const d = new Date(ev.ts);
          if (!Number.isNaN(d.getTime()) && d > latestTs) latestTs = d;
        }
      }
    }
  });

  await pool.query(
    `UPDATE poll_checkpoints
     SET high_watermark=$2, last_cursor=NULL, last_success_at=now(), updated_at=now()
     WHERE site_id=$1`,
    [siteId, latestTs.toISOString()]
  );

  return { siteId, since, highWatermark: latestTs.toISOString(), pollResult, pageSummaries };
}
