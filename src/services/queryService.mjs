export async function getSiteRollup(pool, operatorId) {
  const result = await pool.query(
    `SELECT
       s.operator_id,
       s.site_id,
       s.name,
       s.address,
       s.country,
       COUNT(cn.connector_id)::int AS total_connectors,
       COUNT(*) FILTER (WHERE COALESCE(st.status, 'Unknown') = 'Available')::int AS available_connectors,
       COUNT(*) FILTER (WHERE COALESCE(st.status, 'Unknown') = 'Charging')::int AS charging_connectors,
       COUNT(*) FILTER (WHERE COALESCE(st.status, 'Unknown') = 'Faulted')::int AS faulted_connectors,
       COUNT(*) FILTER (WHERE COALESCE(st.status, 'Unknown') IN ('Unavailable','Offline'))::int AS offline_or_unavailable_connectors,
       COUNT(*) FILTER (WHERE st.status IS NULL OR st.status = 'Unknown')::int AS unknown_connectors,
       MAX(GREATEST(
         COALESCE(st.status_ts, 'epoch'::timestamptz),
         COALESCE(st.meter_ts, 'epoch'::timestamptz),
         COALESCE(st.last_fault_ts, 'epoch'::timestamptz)
       )) AS newest_event_ts
     FROM sites s
     JOIN chargers ch ON ch.site_id = s.site_id
     JOIN connectors cn ON cn.charger_id = ch.charger_id
     LEFT JOIN connector_current_state st
       ON st.charger_id = cn.charger_id AND st.connector_id = cn.connector_id
     WHERE s.operator_id = $1
     GROUP BY s.operator_id, s.site_id, s.name, s.address, s.country
     ORDER BY s.site_id`,
    [operatorId]
  );
  return result.rows;
}

export async function nearestAvailable(pool, operatorId, lat, lon, limit = 5) {
  const result = await pool.query(
    `WITH query_point AS (
       SELECT ST_SetSRID(ST_MakePoint($3, $2), 4326) AS geom
     )
     SELECT
       s.operator_id,
       s.site_id,
       s.name AS site_name,
       ch.charger_id,
       cn.connector_id,
       st.status,
       ROUND(ST_Distance(g.geom::geography, qp.geom::geography))::int AS distance_meters,
       ST_Y(g.geom) AS lat,
       ST_X(g.geom) AS lon,
       g.confidence AS geocode_confidence
     FROM query_point qp
     JOIN sites s ON s.operator_id = $1
     JOIN chargers ch ON ch.site_id = s.site_id
     JOIN connectors cn ON cn.charger_id = ch.charger_id
     JOIN site_geocodes g ON g.site_id = s.site_id
     JOIN connector_current_state st
       ON st.charger_id = cn.charger_id
      AND st.connector_id = cn.connector_id
      AND st.status = 'Available'
     WHERE g.confidence >= 0.80
     ORDER BY g.geom <-> qp.geom
     LIMIT $4`,
    [operatorId, lat, lon, limit]
  );
  return result.rows;
}

export async function getSessions(pool, operatorId) {
  const result = await pool.query(
    `SELECT operator_id, session_id, charger_id, connector_id, start_ts, stop_ts,
            start_meter_wh, stop_meter_wh, billable_energy_wh, meter_reset_detected, billing_state, updated_at
     FROM sessions
     WHERE operator_id=$1
     ORDER BY updated_at DESC`,
    [operatorId]
  );
  return result.rows;
}

export async function getQuarantine(pool) {
  const result = await pool.query(
    `SELECT quarantine_id, source, reason, raw_event, received_at
     FROM quarantined_events
     ORDER BY quarantine_id DESC
     LIMIT 100`
  );
  return result.rows;
}

export async function getCanonicalEventCount(pool) {
  const result = await pool.query(
    `SELECT event_type, COUNT(*)::int AS count
     FROM canonical_events
     GROUP BY event_type
     ORDER BY event_type`
  );
  return result.rows;
}
