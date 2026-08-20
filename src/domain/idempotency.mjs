import crypto from 'node:crypto';

function stableSort(value) {
  if (Array.isArray(value)) return value.map(stableSort);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, stableSort(value[k])]));
  }
  return value;
}

export function canonicalizeEventForIdentity(operatorId, event) {
  const identity = {
    operator_id: operatorId,
    type: event.type,
    event: event.event || null,
    charger_id: event.charger_id,
    connector_id: event.connector_id || null,
    session_id: event.session_id || null,
    ts: event.ts,
    status: event.status || null,
    code: event.code || null,
    severity: event.severity || null,
    energy_register_wh: event.energy_register_wh ?? null,
    power_w: event.power_w ?? null,
    start_meter_wh: event.start_meter_wh ?? null,
    stop_meter_wh: event.stop_meter_wh ?? null
  };
  return JSON.stringify(stableSort(identity));
}

export function eventId(operatorId, event) {
  return crypto.createHash('sha256').update(canonicalizeEventForIdentity(operatorId, event)).digest('hex');
}
