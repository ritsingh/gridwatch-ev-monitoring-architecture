import test from 'node:test';
import assert from 'node:assert/strict';

const hasDb = Boolean(process.env.DATABASE_URL);

test('DB integration: out-of-order status converges and rollup counts from connector catalogue', { skip: !hasDb }, async () => {
  const { createPool } = await import('../src/db/pool.mjs');
  const { seedCatalog } = await import('../src/services/catalogService.mjs');
  const { ingestWebhook } = await import('../src/services/ingestionService.mjs');
  const { getSiteRollup } = await import('../src/services/queryService.mjs');
  const path = await import('node:path');

  const pool = createPool(process.env.DATABASE_URL);
  try {
    await seedCatalog(pool, path.join(process.cwd(), 'fixtures/pilot-sample-data.json'), path.join(process.cwd(), 'fixtures/site-geocodes.json'));
    await ingestWebhook(pool, {
      delivery_id: 'test-out-of-order',
      events: [
        { type: 'status', charger_id: 'C-IN-0007-A', connector_id: '1', status: 'Available', ts: '2026-06-09T14:33:40+05:30' },
        { type: 'status', charger_id: 'C-IN-0007-A', connector_id: '1', status: 'Charging', ts: '2026-06-09T14:31:50+05:30' }
      ]
    });
    const state = await pool.query(`SELECT status FROM connector_current_state WHERE charger_id='C-IN-0007-A' AND connector_id='1'`);
    assert.equal(state.rows[0].status, 'Available');

    const rollup = await getSiteRollup(pool, 'acme-charge');
    const noida = rollup.find((s) => s.site_id === 'S-IN-0007');
    assert.equal(noida.total_connectors, 3);
  } finally {
    await pool.end();
  }
});
