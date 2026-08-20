import test from 'node:test';
import assert from 'node:assert/strict';
import { validateEvent } from '../src/domain/validation.mjs';
import { eventId } from '../src/domain/idempotency.mjs';
import { calculateSessionEnergyWh } from '../src/domain/energy.mjs';
import { newestStatusWins } from '../src/domain/statusConvergence.mjs';

test('malformed meter value is rejected instead of crashing ingestion', () => {
  const malformed = { type: 'meter_value', charger_id: 'C-DE-0003-A', connector_id: '1', energy_register_wh: null, power_w: 0, ts: '2026-06-09T23:14:58+02:00' };
  const result = validateEvent(malformed);
  assert.equal(result.ok, false);
  assert.match(result.reason, /energy_register_wh/);
});

test('status event missing connector and status is rejected', () => {
  const malformed = { type: 'status', charger_id: 'C-DE-0003-A', ts: '2026-06-09T23:14:58+02:00' };
  const result = validateEvent(malformed);
  assert.equal(result.ok, false);
});

test('duplicate event content produces the same deterministic idempotency key', () => {
  const a = { type: 'session', event: 'session.stop', charger_id: 'C-DE-0003-A', connector_id: '1', session_id: 'sess-de-99x', start_meter_wh: 9930120, stop_meter_wh: 9971540, ts: '2026-06-09T23:14:58+02:00' };
  const b = { ...a };
  assert.equal(eventId('stadtwerke-ev', a), eventId('stadtwerke-ev', b));
});

test('meter reset does not become negative billable energy', () => {
  const result = calculateSessionEnergyWh(12044990, 31200);
  assert.equal(result.ok, false);
  assert.equal(result.meterResetDetected, true);
  assert.equal(result.billableEnergyWh, null);
});

test('normal session stop calculates Wh delta', () => {
  const result = calculateSessionEnergyWh(9930120, 9971540);
  assert.equal(result.ok, true);
  assert.equal(result.billableEnergyWh, 41420);
});

test('newest status wins over stale later-arriving status', () => {
  const current = { status: 'Available', statusTs: '2026-06-09T14:33:40+05:30' };
  const incoming = { status: 'Charging', statusTs: '2026-06-09T14:31:50+05:30' };
  assert.deepEqual(newestStatusWins(current, incoming), current);
});
