const counters = new Map();

function key(siteId, cursor) {
  return `${siteId}:${cursor || 'first'}`;
}

export function getDemoVendorPage({ siteId, cursor }) {
  const k = key(siteId, cursor);
  const seen = counters.get(k) || 0;
  counters.set(k, seen + 1);

  // Here I have implemented simulation of a rate-limit response (HTTP 429) on the first request for site S-IN-0007.
  // This helps verify that the client respects the Retry-After header and retries after 1 second.
  // Demonstrates 429 handling on first attempt for S-IN-0007 first page.
  if (siteId === 'S-IN-0007' && !cursor && seen === 0) {
    return { status: 429, headers: { 'Retry-After': '1' }, body: { error: 'rate_limited', retry_after_seconds: 1 } };
  }

  // In this I'm simulating a temporary server error (HTTP 500) on the first request for site S-DE-0003.
  // This helps verify that the client can recover from a transient server failure by retrying the request.
  // Demonstrates transient 500 handling on first attempt for S-DE-0003 first page.
  if (siteId === 'S-DE-0003' && !cursor && seen === 0) {
    return { status: 500, headers: {}, body: { error: 'internal', request_id: 'req-demo-500' } };
  }

  if (siteId === 'S-IN-0007' && !cursor) {
    return {
      status: 200,
      headers: {},
      body: {
        site_id: 'S-IN-0007',
        server_time: '2026-06-09T14:32:25+05:30',
        next_cursor: 'demo-page-2',
        events: [
          { type: 'status', charger_id: 'C-IN-0007-A', connector_id: '1', status: 'Charging', ts: '2026-06-09T14:32:11+05:30' },
          { type: 'meter_value', charger_id: 'C-IN-0007-A', connector_id: '1', energy_register_wh: 4821553, power_w: 41200, ts: '2026-06-09T14:32:11+05:30' },
          { type: 'meter_value', charger_id: 'C-IN-0007-A', connector_id: '1', energy_register_wh: 4821667, power_w: 41050, ts: '2026-06-09T14:32:21+05:30' },
          { type: 'status', charger_id: 'C-IN-0007-B', connector_id: '1', status: 'Available', ts: '2026-06-09T14:32:09+05:30' }
        ]
      }
    };
  }

  if (siteId === 'S-IN-0007' && cursor === 'demo-page-2') {
    return {
      status: 200,
      headers: {},
      body: {
        site_id: 'S-IN-0007',
        server_time: '2026-06-09T14:32:25+05:30',
        events: [
          { type: 'fault', charger_id: 'C-IN-0007-A', connector_id: '2', code: 'OverTemperature', severity: 'warning', ts: '2026-06-09T14:30:55+05:30' }
        ]
      }
    };
  }

  if (siteId === 'S-DE-0003') {
    return {
      status: 200,
      headers: {},
      body: {
        site_id: 'S-DE-0003',
        server_time: '2026-06-09T23:15:02+02:00',
        events: [
          { type: 'meter_value', charger_id: 'C-DE-0003-A', connector_id: '1', energy_register_wh: null, power_w: 0, ts: '2026-06-09T23:14:58+02:00' },
          { type: 'status', charger_id: 'C-DE-0003-A', ts: '2026-06-09T23:14:58+02:00' }
        ]
      }
    };
  }

  return { status: 404, headers: {}, body: { error: 'unknown_demo_site', site_id: siteId } };
}
