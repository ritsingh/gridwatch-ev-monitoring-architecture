import { eventId } from '../domain/idempotency.mjs';
import { validateEvent, validatePollPage } from '../domain/validation.mjs';
import { parseIsoWithOffset } from '../domain/time.mjs';
import { calculateSessionEnergyWh } from '../domain/energy.mjs';

async function findOwnership(client, chargerId, connectorId = null) {
  const result = await client.query(
    `SELECT s.operator_id, s.site_id
     FROM chargers ch
     JOIN sites s ON s.site_id = ch.site_id
     LEFT JOIN connectors c ON c.charger_id = ch.charger_id AND c.connector_id = $2
     WHERE ch.charger_id = $1
       AND ($2::text IS NULL OR c.connector_id IS NOT NULL)`,
    [chargerId, connectorId]
  );
  return result.rows[0] || null;
}

async function insertRawBatch(client, { source, deliveryId, siteId, rawPayload }) {
  const result = await client.query(
    `INSERT INTO raw_batches(source, delivery_id, site_id, raw_payload)
     VALUES($1,$2,$3,$4)
     RETURNING batch_id`,
    [source, deliveryId || null, siteId || null, rawPayload]
  );
  return result.rows[0].batch_id;
}

async function quarantine(client, { batchId, source, reason, rawEvent }) {
  await client.query(
    `INSERT INTO quarantined_events(batch_id, source, reason, raw_event)
     VALUES($1,$2,$3,$4)`,
    [batchId, source, reason, rawEvent]
  );
}

async function insertCanonicalEvent(client, { batchId, source, event, ownership }) {
  const id = eventId(ownership.operator_id, event);
  const eventTs = parseIsoWithOffset(event.ts);
  const result = await client.query(
    `INSERT INTO canonical_events(event_id, operator_id, site_id, charger_id, connector_id, event_type, event_name, event_ts, source, batch_id, payload)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT(event_id) DO NOTHING
     RETURNING event_id`,
    [
      id,
      ownership.operator_id,
      ownership.site_id,
      event.charger_id,
      event.connector_id || null,
      event.type,
      event.event || null,
      eventTs,
      source,
      batchId,
      event
    ]
  );
  return { eventId: id, inserted: result.rowCount === 1, eventTs };
}

async function projectStatus(client, { event, ownership, eventTs }) {
  await client.query(
    `INSERT INTO connector_current_state(operator_id, site_id, charger_id, connector_id, status, status_ts, updated_at)
     VALUES($1,$2,$3,$4,$5,$6,now())
     ON CONFLICT(charger_id, connector_id) DO UPDATE SET
       operator_id=EXCLUDED.operator_id,
       site_id=EXCLUDED.site_id,
       status=EXCLUDED.status,
       status_ts=EXCLUDED.status_ts,
       updated_at=now()
     WHERE connector_current_state.status_ts IS NULL
        OR connector_current_state.status_ts <= EXCLUDED.status_ts`,
    [ownership.operator_id, ownership.site_id, event.charger_id, event.connector_id, event.status, eventTs]
  );
}

async function projectMeterValue(client, { event, ownership, eventTs }) {
  await client.query(
    `INSERT INTO connector_current_state(operator_id, site_id, charger_id, connector_id, last_power_w, last_energy_register_wh, meter_ts, updated_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,now())
     ON CONFLICT(charger_id, connector_id) DO UPDATE SET
       operator_id=EXCLUDED.operator_id,
       site_id=EXCLUDED.site_id,
       last_power_w=EXCLUDED.last_power_w,
       last_energy_register_wh=EXCLUDED.last_energy_register_wh,
       meter_ts=EXCLUDED.meter_ts,
       updated_at=now()
     WHERE connector_current_state.meter_ts IS NULL
        OR connector_current_state.meter_ts <= EXCLUDED.meter_ts`,
    [ownership.operator_id, ownership.site_id, event.charger_id, event.connector_id, Math.round(event.power_w), event.energy_register_wh, eventTs]
  );
}

async function projectFault(client, { event, ownership, eventTs }) {
  await client.query(
    `INSERT INTO connector_current_state(operator_id, site_id, charger_id, connector_id, status, status_ts, last_fault_code, last_fault_severity, last_fault_ts, updated_at)
     VALUES($1,$2,$3,$4,'Faulted',$5,$6,$7,$5,now())
     ON CONFLICT(charger_id, connector_id) DO UPDATE SET
       operator_id=EXCLUDED.operator_id,
       site_id=EXCLUDED.site_id,
       status=CASE WHEN connector_current_state.status_ts IS NULL OR connector_current_state.status_ts <= EXCLUDED.status_ts THEN 'Faulted' ELSE connector_current_state.status END,
       status_ts=CASE WHEN connector_current_state.status_ts IS NULL OR connector_current_state.status_ts <= EXCLUDED.status_ts THEN EXCLUDED.status_ts ELSE connector_current_state.status_ts END,
       last_fault_code=EXCLUDED.last_fault_code,
       last_fault_severity=EXCLUDED.last_fault_severity,
       last_fault_ts=EXCLUDED.last_fault_ts,
       updated_at=now()
     WHERE connector_current_state.last_fault_ts IS NULL
        OR connector_current_state.last_fault_ts <= EXCLUDED.last_fault_ts`,
    [ownership.operator_id, ownership.site_id, event.charger_id, event.connector_id, eventTs, event.code, event.severity]
  );
}

async function projectSession(client, { event, ownership, eventTs }) {
  if (event.event === 'session.start') {
    await client.query(
      `INSERT INTO sessions(operator_id, session_id, charger_id, connector_id, start_ts, start_meter_wh, billing_state, updated_at)
       VALUES($1,$2,$3,$4,$5,$6,'open',now())
       ON CONFLICT(operator_id, session_id) DO UPDATE SET
         charger_id=EXCLUDED.charger_id,
         connector_id=EXCLUDED.connector_id,
         start_ts=COALESCE(sessions.start_ts, EXCLUDED.start_ts),
         start_meter_wh=COALESCE(sessions.start_meter_wh, EXCLUDED.start_meter_wh),
         updated_at=now()`,
      [ownership.operator_id, event.session_id, event.charger_id, event.connector_id, eventTs, event.start_meter_wh]
    );

    await client.query(
      `INSERT INTO connector_current_state(operator_id, site_id, charger_id, connector_id, active_session_id, updated_at)
       VALUES($1,$2,$3,$4,$5,now())
       ON CONFLICT(charger_id, connector_id) DO UPDATE SET active_session_id=EXCLUDED.active_session_id, updated_at=now()`,
      [ownership.operator_id, ownership.site_id, event.charger_id, event.connector_id, event.session_id]
    );
    return;
  }

  const energy = calculateSessionEnergyWh(event.start_meter_wh, event.stop_meter_wh);
  await client.query(
    `INSERT INTO sessions(operator_id, session_id, charger_id, connector_id, stop_ts, start_meter_wh, stop_meter_wh, billable_energy_wh, meter_reset_detected, billing_state, updated_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now())
     ON CONFLICT(operator_id, session_id) DO UPDATE SET
       charger_id=EXCLUDED.charger_id,
       connector_id=EXCLUDED.connector_id,
       stop_ts=COALESCE(sessions.stop_ts, EXCLUDED.stop_ts),
       start_meter_wh=COALESCE(sessions.start_meter_wh, EXCLUDED.start_meter_wh),
       stop_meter_wh=COALESCE(sessions.stop_meter_wh, EXCLUDED.stop_meter_wh),
       billable_energy_wh=COALESCE(sessions.billable_energy_wh, EXCLUDED.billable_energy_wh),
       meter_reset_detected=sessions.meter_reset_detected OR EXCLUDED.meter_reset_detected,
       billing_state=CASE
         WHEN sessions.meter_reset_detected OR EXCLUDED.meter_reset_detected THEN 'held_for_reconciliation'
         WHEN COALESCE(sessions.stop_meter_wh, EXCLUDED.stop_meter_wh) IS NOT NULL THEN 'ready'
         ELSE sessions.billing_state
       END,
       updated_at=now()`,
    [
      ownership.operator_id,
      event.session_id,
      event.charger_id,
      event.connector_id,
      eventTs,
      event.start_meter_wh,
      event.stop_meter_wh,
      energy.billableEnergyWh,
      energy.meterResetDetected,
      energy.meterResetDetected ? 'held_for_reconciliation' : 'ready'
    ]
  );

  await client.query(
    `UPDATE connector_current_state
     SET active_session_id = CASE WHEN active_session_id = $3 THEN NULL ELSE active_session_id END,
         updated_at = now()
     WHERE charger_id = $1 AND connector_id = $2`,
    [event.charger_id, event.connector_id, event.session_id]
  );
}

async function projectEvent(client, { event, ownership, eventTs }) {
  if (event.type === 'status') return projectStatus(client, { event, ownership, eventTs });
  if (event.type === 'meter_value') return projectMeterValue(client, { event, ownership, eventTs });
  if (event.type === 'fault') return projectFault(client, { event, ownership, eventTs });
  if (event.type === 'session') return projectSession(client, { event, ownership, eventTs });
}

export async function ingestEvents(pool, { source, deliveryId = null, siteId = null, payload, events }) {
  const client = await pool.connect();
  const summary = { batchId: null, received: events.length, inserted: 0, duplicates: 0, quarantined: 0, projected: 0 };
  try {
    await client.query('BEGIN');
    const batchId = await insertRawBatch(client, { source, deliveryId, siteId, rawPayload: payload });
    summary.batchId = batchId;

    for (const event of events) {
      const validation = validateEvent(event);
      if (!validation.ok) {
        await quarantine(client, { batchId, source, reason: validation.reason, rawEvent: event });
        summary.quarantined += 1;
        continue;
      }

      const ownership = await findOwnership(client, event.charger_id, event.connector_id || null);
      if (!ownership) {
        await quarantine(client, { batchId, source, reason: 'unknown charger/connector ownership', rawEvent: event });
        summary.quarantined += 1;
        continue;
      }

      const inserted = await insertCanonicalEvent(client, { batchId, source, event, ownership });
      if (!inserted.inserted) {
        summary.duplicates += 1;
        continue;
      }
      summary.inserted += 1;
      await projectEvent(client, { event, ownership, eventTs: inserted.eventTs });
      summary.projected += 1;
    }

    await client.query('COMMIT');
    return summary;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function ingestWebhook(pool, body) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.events)) {
    throw Object.assign(new Error('webhook payload must include events[]'), { statusCode: 400 });
  }
  return ingestEvents(pool, {
    source: 'webhook',
    deliveryId: body.delivery_id || null,
    payload: body,
    events: body.events
  });
}

export async function ingestPollPage(pool, body) {
  const validation = validatePollPage(body);
  if (!validation.ok) throw Object.assign(new Error(validation.reason), { statusCode: 400 });
  return ingestEvents(pool, {
    source: 'poll',
    siteId: body.site_id,
    payload: body,
    events: body.events
  });
}
