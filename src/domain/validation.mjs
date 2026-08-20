import { parseIsoWithOffset } from './time.mjs';

const VALID_STATUSES = new Set(['Available', 'Charging', 'Faulted', 'Unavailable', 'Offline', 'Reserved', 'Unknown']);
const VALID_SEVERITIES = new Set(['info', 'warning', 'critical']);

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function isNonNegativeInteger(v) {
  return Number.isInteger(v) && v >= 0;
}

function isNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

export function validateEvent(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, reason: 'event must be a JSON object' };
  }

  if (!isNonEmptyString(raw.type)) return { ok: false, reason: 'type is required' };
  if (!isNonEmptyString(raw.charger_id)) return { ok: false, reason: 'charger_id is required' };

  try {
    parseIsoWithOffset(raw.ts);
  } catch (err) {
    return { ok: false, reason: err.message };
  }

  switch (raw.type) {
    case 'status':
      if (!isNonEmptyString(raw.connector_id)) return { ok: false, reason: 'connector_id is required for status' };
      if (!isNonEmptyString(raw.status)) return { ok: false, reason: 'status is required' };
      if (!VALID_STATUSES.has(raw.status)) return { ok: false, reason: `unsupported status: ${raw.status}` };
      return { ok: true, event: raw };

    case 'meter_value':
      if (!isNonEmptyString(raw.connector_id)) return { ok: false, reason: 'connector_id is required for meter_value' };
      if (!isNonNegativeInteger(raw.energy_register_wh)) return { ok: false, reason: 'energy_register_wh must be a non-negative integer' };
      if (!isNumber(raw.power_w)) return { ok: false, reason: 'power_w must be a finite number' };
      return { ok: true, event: raw };

    case 'fault':
      if (!isNonEmptyString(raw.connector_id)) return { ok: false, reason: 'connector_id is required for fault' };
      if (!isNonEmptyString(raw.code)) return { ok: false, reason: 'fault code is required' };
      if (!isNonEmptyString(raw.severity) || !VALID_SEVERITIES.has(raw.severity)) {
        return { ok: false, reason: 'fault severity must be info, warning or critical' };
      }
      return { ok: true, event: raw };

    case 'session':
      if (!isNonEmptyString(raw.connector_id)) return { ok: false, reason: 'connector_id is required for session' };
      if (!isNonEmptyString(raw.event)) return { ok: false, reason: 'session event is required' };
      if (!['session.start', 'session.stop'].includes(raw.event)) return { ok: false, reason: `unsupported session event: ${raw.event}` };
      if (!isNonEmptyString(raw.session_id)) return { ok: false, reason: 'session_id is required' };
      if (!isNonNegativeInteger(raw.start_meter_wh)) return { ok: false, reason: 'start_meter_wh must be a non-negative integer' };
      if (raw.event === 'session.stop' && !isNonNegativeInteger(raw.stop_meter_wh)) {
        return { ok: false, reason: 'stop_meter_wh must be a non-negative integer for session.stop' };
      }
      return { ok: true, event: raw };

    default:
      return { ok: false, reason: `unsupported event type: ${raw.type}` };
  }
}

export function validatePollPage(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'poll page must be an object' };
  if (!isNonEmptyString(raw.site_id)) return { ok: false, reason: 'site_id is required' };
  if (raw.server_time !== undefined) {
    try { parseIsoWithOffset(raw.server_time); } catch (err) { return { ok: false, reason: err.message }; }
  }
  if (!Array.isArray(raw.events)) return { ok: false, reason: 'events array is required' };
  if (raw.next_cursor !== undefined && typeof raw.next_cursor !== 'string') return { ok: false, reason: 'next_cursor must be a string when present' };
  return { ok: true, page: raw };
}
