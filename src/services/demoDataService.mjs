import fs from 'node:fs/promises';
import path from 'node:path';
import { seedCatalog } from './catalogService.mjs';
import { ingestWebhook } from './ingestionService.mjs';
import { runPollForSite } from './pollRunner.mjs';

export async function runStartupDemo(pool, env) {
  const root = process.cwd();
  const seed = await seedCatalog(
    pool,
    path.join(root, 'fixtures/pilot-sample-data.json'),
    path.join(root, 'fixtures/site-geocodes.json')
  );

  const quirks = JSON.parse(await fs.readFile(path.join(root, 'fixtures/csms-quirk-events.json'), 'utf8'));
  const webhookSummaries = [];
  webhookSummaries.push(await ingestWebhook(pool, quirks.out_of_order_batch));
  webhookSummaries.push(await ingestWebhook(pool, quirks.duplicate_delivery));
  webhookSummaries.push(await ingestWebhook(pool, quirks.duplicate_delivery));
  webhookSummaries.push(await ingestWebhook(pool, quirks.meter_reset_batch));

  const pollSummaries = [];
  pollSummaries.push(await runPollForSite(pool, {
    siteId: 'S-IN-0007',
    vendorBaseUrl: env.demoVendorBaseUrl,
    retryBaseMs: env.retryBaseMs,
    retryMaxMs: env.retryMaxMs
  }));
  pollSummaries.push(await runPollForSite(pool, {
    siteId: 'S-DE-0003',
    vendorBaseUrl: env.demoVendorBaseUrl,
    retryBaseMs: env.retryBaseMs,
    retryMaxMs: env.retryMaxMs
  }));

  return { seed, webhookSummaries, pollSummaries };
}
