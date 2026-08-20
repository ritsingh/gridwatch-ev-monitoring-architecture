import http from 'node:http';
import crypto from 'node:crypto';
import { getEnv } from './config/env.mjs';
import { createPool } from './db/pool.mjs';
import { ingestWebhook, ingestPollPage } from './services/ingestionService.mjs';
import { seedCatalog } from './services/catalogService.mjs';
import { runPollForSite } from './services/pollRunner.mjs';
import { runStartupDemo } from './services/demoDataService.mjs';
import { getDemoVendorPage } from './services/demoVendorState.mjs';
import { getSiteRollup, nearestAvailable, getSessions, getQuarantine, getCanonicalEventCount } from './services/queryService.mjs';
import path from 'node:path';

const env = getEnv();
const pool = createPool(env.databaseUrl);

function sendJson(res, status, body, headers = {}) {
  const payload = JSON.stringify(body, null, 2);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload), ...headers });
  res.end(payload);
}

function sendText(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(body);
}

async function readRawBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function parseJsonBuffer(buf) {
  if (!buf.length) return null;
  return JSON.parse(buf.toString('utf8'));
}

function verifyWebhookSignature(rawBody, signature, secret) {
  if (!signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const received = signature.startsWith('sha256=') ? signature.slice('sha256='.length) : signature;
  if (received.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(received, 'hex'), Buffer.from(expected, 'hex'));
}

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);

  try {
    if (req.method === 'GET' && url.pathname === '/health') {
      await pool.query('SELECT 1');
      return sendJson(res, 200, { ok: true, service: 'gridwatch-ingestion', db: 'up' });
    }

    if (req.method === 'GET' && url.pathname === '/') {
      return sendText(res, 200, 'GridWatch hardest-slice service. Try /health, /api/operators/acme-charge/sites/rollup, /api/operators/acme-charge/nearest-available?lat=28.57&lon=77.32');
    }

    if (req.method === 'GET' && url.pathname === '/fake-vendor/v1/chargers') {
      const siteId = url.searchParams.get('site_id');
      const cursor = url.searchParams.get('cursor');
      const page = getDemoVendorPage({ siteId, cursor });
      return sendJson(res, page.status, page.body, page.headers);
    }

    if (req.method === 'POST' && url.pathname === '/admin/seed') {
      const result = await seedCatalog(
        pool,
        path.join(process.cwd(), 'fixtures/pilot-sample-data.json'),
        path.join(process.cwd(), 'fixtures/site-geocodes.json')
      );
      return sendJson(res, 200, { ok: true, result });
    }

    if (req.method === 'POST' && url.pathname === '/ingest/webhook') {
      const raw = await readRawBody(req);
      const signature = req.headers['x-csms-signature'];
      if (!verifyWebhookSignature(raw, Array.isArray(signature) ? signature[0] : signature, env.webhookSecret)) {
        return sendJson(res, 401, { error: 'invalid_signature' });
      }
      const body = parseJsonBuffer(raw);
      const summary = await ingestWebhook(pool, body);
      return sendJson(res, 202, { ok: true, summary });
    }

    if (req.method === 'POST' && url.pathname === '/ingest/poll-page') {
      const body = parseJsonBuffer(await readRawBody(req));
      const summary = await ingestPollPage(pool, body);
      return sendJson(res, 202, { ok: true, summary });
    }

    if (req.method === 'POST' && url.pathname === '/demo/run-poll') {
      const body = parseJsonBuffer(await readRawBody(req)) || {};
      const siteId = body.site_id || url.searchParams.get('site_id') || 'S-IN-0007';
      const result = await runPollForSite(pool, {
        siteId,
        vendorBaseUrl: env.demoVendorBaseUrl,
        retryBaseMs: env.retryBaseMs,
        retryMaxMs: env.retryMaxMs
      });
      return sendJson(res, 200, { ok: true, result });
    }

    const rollupMatch = url.pathname.match(/^\/api\/operators\/([^/]+)\/sites\/rollup$/);
    if (req.method === 'GET' && rollupMatch) {
      const operatorId = decodeURIComponent(rollupMatch[1]);
      return sendJson(res, 200, { operator_id: operatorId, sites: await getSiteRollup(pool, operatorId) });
    }

    const nearestMatch = url.pathname.match(/^\/api\/operators\/([^/]+)\/nearest-available$/);
    if (req.method === 'GET' && nearestMatch) {
      const operatorId = decodeURIComponent(nearestMatch[1]);
      const lat = Number(url.searchParams.get('lat'));
      const lon = Number(url.searchParams.get('lon'));
      const limit = Number(url.searchParams.get('limit') || 5);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return sendJson(res, 400, { error: 'lat and lon query parameters are required numbers' });
      }
      return sendJson(res, 200, { operator_id: operatorId, results: await nearestAvailable(pool, operatorId, lat, lon, limit) });
    }

    const sessionsMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)$/);
    if (req.method === 'GET' && sessionsMatch) {
      const operatorId = decodeURIComponent(sessionsMatch[1]);
      return sendJson(res, 200, { operator_id: operatorId, sessions: await getSessions(pool, operatorId) });
    }

    if (req.method === 'GET' && url.pathname === '/api/quarantine') {
      return sendJson(res, 200, { quarantined: await getQuarantine(pool) });
    }

    if (req.method === 'GET' && url.pathname === '/api/events/counts') {
      return sendJson(res, 200, { counts: await getCanonicalEventCount(pool) });
    }

    return sendJson(res, 404, { error: 'not_found', path: url.pathname });
  } catch (err) {
    const status = err.statusCode || 500;
    return sendJson(res, status, { error: err.message || 'internal_error' });
  }
}

const server = http.createServer(route);
server.listen(env.port, async () => {
  console.log(`GridWatch service listening on ${env.port}`);
  if (env.autoIngestDemo) {
    // Run after the server is listening because the demo poll client calls the in-process fake vendor endpoint.
    setTimeout(async () => {
      try {
        const result = await runStartupDemo(pool, env);
        console.log('Demo ingestion complete:', JSON.stringify(result));
      } catch (err) {
        console.error('Demo ingestion failed:', err);
      }
    }, 500);
  }
});

process.on('SIGTERM', async () => {
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
});
