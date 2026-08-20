CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS operators (
  operator_id text PRIMARY KEY,
  name text NOT NULL,
  country text NOT NULL CHECK (country IN ('IN', 'DE')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sites (
  site_id text PRIMARY KEY,
  operator_id text NOT NULL REFERENCES operators(operator_id),
  name text NOT NULL,
  address text NOT NULL,
  country text NOT NULL CHECK (country IN ('IN', 'DE')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sites_operator ON sites(operator_id);

CREATE TABLE IF NOT EXISTS chargers (
  charger_id text PRIMARY KEY,
  site_id text NOT NULL REFERENCES sites(site_id),
  model text NOT NULL,
  max_kw numeric(10,2) NOT NULL CHECK (max_kw >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chargers_site ON chargers(site_id);

CREATE TABLE IF NOT EXISTS connectors (
  charger_id text NOT NULL REFERENCES chargers(charger_id),
  connector_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (charger_id, connector_id)
);

CREATE TABLE IF NOT EXISTS site_geocodes (
  site_id text PRIMARY KEY REFERENCES sites(site_id),
  provider text NOT NULL,
  confidence numeric(4,3) NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  geom geometry(Point, 4326) NOT NULL,
  geocoded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_site_geocodes_geom ON site_geocodes USING gist (geom);

CREATE TABLE IF NOT EXISTS raw_batches (
  batch_id bigserial PRIMARY KEY,
  source text NOT NULL CHECK (source IN ('webhook', 'poll', 'demo')),
  delivery_id text,
  site_id text,
  received_at timestamptz NOT NULL DEFAULT now(),
  raw_payload jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS canonical_events (
  event_id text PRIMARY KEY,
  operator_id text NOT NULL REFERENCES operators(operator_id),
  site_id text NOT NULL REFERENCES sites(site_id),
  charger_id text NOT NULL,
  connector_id text,
  event_type text NOT NULL,
  event_name text,
  event_ts timestamptz NOT NULL,
  source text NOT NULL,
  batch_id bigint REFERENCES raw_batches(batch_id),
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_events_operator_time ON canonical_events(operator_id, event_ts DESC);
CREATE INDEX IF NOT EXISTS idx_events_charger_time ON canonical_events(charger_id, event_ts DESC);
CREATE INDEX IF NOT EXISTS idx_events_site_type_time ON canonical_events(site_id, event_type, event_ts DESC);

CREATE TABLE IF NOT EXISTS connector_current_state (
  operator_id text NOT NULL REFERENCES operators(operator_id),
  site_id text NOT NULL REFERENCES sites(site_id),
  charger_id text NOT NULL,
  connector_id text NOT NULL,
  status text NOT NULL DEFAULT 'Unknown',
  status_ts timestamptz,
  last_power_w integer,
  last_energy_register_wh bigint,
  meter_ts timestamptz,
  active_session_id text,
  last_fault_code text,
  last_fault_severity text,
  last_fault_ts timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (charger_id, connector_id)
);
CREATE INDEX IF NOT EXISTS idx_state_operator_site ON connector_current_state(operator_id, site_id);
CREATE INDEX IF NOT EXISTS idx_state_status ON connector_current_state(status);

CREATE TABLE IF NOT EXISTS sessions (
  operator_id text NOT NULL REFERENCES operators(operator_id),
  session_id text NOT NULL,
  charger_id text NOT NULL,
  connector_id text NOT NULL,
  start_ts timestamptz,
  stop_ts timestamptz,
  start_meter_wh bigint,
  stop_meter_wh bigint,
  billable_energy_wh bigint,
  meter_reset_detected boolean NOT NULL DEFAULT false,
  billing_state text NOT NULL DEFAULT 'open' CHECK (billing_state IN ('open', 'ready', 'held_for_reconciliation')),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (operator_id, session_id)
);
CREATE INDEX IF NOT EXISTS idx_sessions_operator_updated ON sessions(operator_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS quarantined_events (
  quarantine_id bigserial PRIMARY KEY,
  batch_id bigint REFERENCES raw_batches(batch_id),
  source text NOT NULL,
  reason text NOT NULL,
  raw_event jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_quarantine_received ON quarantined_events(received_at DESC);

CREATE TABLE IF NOT EXISTS poll_checkpoints (
  site_id text PRIMARY KEY REFERENCES sites(site_id),
  high_watermark timestamptz NOT NULL DEFAULT '1970-01-01T00:00:00Z',
  last_cursor text,
  last_success_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
