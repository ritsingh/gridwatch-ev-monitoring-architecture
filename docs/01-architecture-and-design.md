# Part A — GridWatch Architecture & Design

## 1. Executive summary

GridWatch is a multi-tenant monitoring platform for EV charging networks. It does not connect to chargers directly; it begins at the vendor CSMS boundary. The platform must ingest CSMS poll/webhook telemetry, normalize it, maintain correct live state, support a GIS-first dashboard, produce session/settlement outputs, and prove contractual freshness.

My design is centered on four principles:

1. **Preserve raw evidence before interpretation.** Raw webhook/poll payloads are archived durably before or alongside normalization so disputes and replay are possible.
2. **Idempotent canonical events before projections.** The vendor is at-least-once, duplicate-prone, out-of-order and occasionally malformed. Correctness comes from deterministic event identity, validation/quarantine and event-time projection rules.
3. **Current state is a projection, not the source of truth.** The dashboard reads optimized live projections; historical/audit/settlement reads come from canonical events and telemetry stores.
4. **GIS is a first-class subsystem.** The vendor supplies addresses, not coordinates. Geocoding, spatial indexing, confidence handling and map serving must be explicit.

The key architectural risk is not database choice; it is the mismatch between customer freshness targets and upstream delivery behavior. The vendor can batch webhooks for up to 60 seconds and limits polling to 30 seconds per site. GridWatch can guarantee a low receive-to-screen latency once it receives events, but cannot honestly guarantee charger-event-to-screen under 5 seconds unless the vendor SLA or KPI definition changes.

## 2. Assumptions and clarifications

### Assumptions made for this design

- `operator_id -> site_id -> charger_id -> connector_id` catalogue ownership exists before telemetry is processed.
- `session_id` is stable within an operator/vendor integration.
- Vendor events do not always contain a stable vendor event ID; therefore deterministic content-based event identity is required.
- A charger connector's energy register is a cumulative lifetime Wh counter and can reset/restart after meter replacement.
- Timestamps include local timezone offset and are normalized to UTC at ingestion while retaining original payload.
- Site addresses require asynchronous geocoding enrichment before GIS queries are considered reliable.
- For production, all money values are stored in integer minor units or fixed decimal with explicit currency and tariff versioning.

### Clarifications I would ask before sign-off

1. Is the contractual freshness clock measured from charger event time, CSMS receipt time, GridWatch receipt time, or dashboard visibility?
2. Can the vendor provide stronger webhook delivery guarantees than “batched up to 60 seconds” for status/fault events?
3. Are session IDs globally unique per CSMS, per operator, per charger or only per connector?
4. What are settlement calendar/timezone rules per CPO, especially for India/Germany and DST?
5. What geocoding provider, data residency and manual correction workflow are acceptable?
6. What is the required hot/warm/cold retention period for telemetry and billing evidence?
7. Can site/charger ownership be transferred between operators, and how should historical data be isolated?

## 3. Production architecture

```text
Vendor CSMS
  ├── Webhook batches, HMAC verified, at-least-once, out-of-order
  └── Poll API, 30s/site minimum, paginated, 429/500/malformed pages
        │
        ▼
Ingress layer
  - stateless webhook receivers
  - poll scheduler/reconciler
  - rate-limit aware vendor client
  - raw payload archive
        │
        ▼
Durable event backbone
  - Kafka/Redpanda, RF=3, min ISR=2
  - topics by concern: raw-ingress, canonical-events, quarantine, settlement-events
        │
        ▼
Normalizer
  - schema validation
  - catalogue ownership lookup
  - deterministic event IDs
  - timestamp normalization
  - malformed-event quarantine
        │
        ▼
Projection consumers
  - connector/current status projector
  - meter/latest reading projector
  - session projector
  - fault/alert projector
  - settlement projector
        │
        ├───────────────┬────────────────┬──────────────────┬─────────────────┐
        ▼               ▼                ▼                  ▼
PostgreSQL/PostGIS   Timescale hot TS   Object storage     Redis/KeyDB HA
Operational + GIS    partitioned meter  raw + cold         rebuildable live
schema               telemetry          Parquet/archive    projection/cache
        │               │                │                  │
        └───────────────┴────────────────┴──────────────────┘
                        ▼
API layer
  - tenant-scoped APIs from auth claims
  - map bbox/nearest/density APIs
  - dashboard aggregate APIs
  - SSE/WebSocket live deltas
                        ▼
GridWatch dashboard + GIS map
```

## 4. End-to-end data flow

### 4.1 Webhook flow

1. CSMS sends POST batch with `X-CSMS-Signature`.
2. Ingress verifies HMAC over the exact raw body using constant-time comparison.
3. Ingress responds quickly after durable acceptance; it does not do heavy projection in the HTTP request path in production.
4. Raw body is archived to object storage and a raw-ingress event is published.
5. Normalizer validates each event independently.
6. Valid events become canonical events with deterministic event IDs.
7. Invalid events go to quarantine/DLQ with reason and raw payload.
8. Projectors update current state using event-time rules.
9. API/SSE layer publishes live deltas to dashboards.

### 4.2 Poll reconciliation flow

1. Poll scheduler maintains per-site checkpoints and enforces the 30-second minimum interval.
2. Poll API calls include `site_id`, `since` high-water mark and opaque cursor when present.
3. 429 responses honor `Retry-After`; 500s use bounded exponential backoff with jitter.
4. Pagination is drained before checkpoint advancement.
5. High-water advancement uses a safety overlap because vendor explicitly does not guarantee zero duplicates.
6. Duplicates are harmless because canonical event IDs are deterministic.
7. Malformed page records are quarantined per event; a single bad record does not crash the batch.

### 4.3 Dashboard read flow

Dashboard reads are not served by scanning raw telemetry. They use current-state and aggregate projections:

- `connector_current_state` for live status/power/fault display;
- `site_live_rollups` or query-backed rollups for site summary;
- Redis/KeyDB for rebuildable sub-second live fan-out;
- Timescale continuous aggregates for historical utilization/fault trends;
- PostGIS for nearest/within-region/density queries.

## 5. Core data model

### Operational hierarchy

```text
operators(operator_id, name, country, auth_realm, settings)
sites(site_id, operator_id, name, address, country, settlement_timezone)
chargers(charger_id, site_id, model, max_kw, vendor_ref)
connectors(charger_id, connector_id, connector_type, max_kw)
```

Every tenant-owned table carries or derives `operator_id`. API calls never trust an `operator_id` from the browser alone; tenant scope is derived from authenticated claims and enforced at the service and database/RLS layer.

### GIS model

```text
site_geocodes(
  site_id,
  provider,
  confidence,
  geom geometry(Point,4326),
  geocoded_at,
  manually_verified_by,
  manually_verified_at
)
```

Coordinates are not invented at ingestion. Geocoding is an asynchronous enrichment pipeline from vendor address → candidate coordinates → confidence score → optional manual review. Low-confidence sites remain visible in exceptions but are excluded from nearest-available production routing until reviewed.

### Event model

```text
raw_batches(batch_id, source, delivery_id, site_id, received_at, raw_payload)
canonical_events(
  event_id,
  operator_id,
  site_id,
  charger_id,
  connector_id,
  event_type,
  event_name,
  event_ts,
  source,
  batch_id,
  payload,
  received_at
)
quarantined_events(quarantine_id, batch_id, source, reason, raw_event, received_at)
```

### Current state model

```text
connector_current_state(
  operator_id,
  site_id,
  charger_id,
  connector_id,
  status,
  status_ts,
  last_power_w,
  last_energy_register_wh,
  meter_ts,
  active_session_id,
  last_fault_code,
  last_fault_severity,
  last_fault_ts,
  updated_at
)
```

`connector_current_state` is updated by event-time compare-and-set rules. A stale event arriving later cannot overwrite newer status.

### Session and settlement model

```text
sessions(
  operator_id,
  session_id,
  charger_id,
  connector_id,
  start_ts,
  stop_ts,
  start_meter_wh,
  stop_meter_wh,
  billable_energy_wh,
  meter_reset_detected,
  billing_state
)

tariffs(operator_id, tariff_id, currency, price_per_kwh_minor, session_fee_minor, effective_from, effective_to)
invoices(operator_id, session_id, tariff_id, amount_minor, currency, settlement_date, unique(operator_id, session_id, settlement_version))
```

Settlement must be idempotent. Duplicate `session.stop` events cannot produce duplicate invoices. If `stop_meter_wh < start_meter_wh`, the session is held for reconciliation unless intermediate readings can reconstruct a valid energy delta.

## 6. GIS architecture

### 6.1 Address-to-coordinate enrichment

The vendor feed contains address strings, not latitude/longitude. Production flow:

1. Store raw address exactly as received.
2. Hash normalized address to avoid repeated provider calls.
3. Call configured geocoder asynchronously.
4. Store provider, candidate location, confidence and timestamp.
5. Require manual review for low-confidence, ambiguous or shifted results.
6. Keep telemetry ingestion independent of geocoder outages.

### 6.2 Serving the live map

The map should not call `GET /sites` for all sites every 10 seconds.

Production APIs:

- `GET /map/sites?bbox=...&zoom=...` for viewport-scoped site clusters/markers;
- vector tiles or cluster responses for geometry at scale;
- `GET /sites/{id}/live` for selected detail panel;
- SSE/WebSocket channel for live status delta overlay.

### 6.3 Spatial queries

Nearest available charger:

- store `geom geometry(Point,4326)`;
- GiST index on `geom`;
- KNN pre-order with `<->` plus exact distance using geography cast;
- filter by tenant, confidence and `connector_current_state.status='Available'`.

Density/coverage:

- precompute by administrative polygons or H3/grid buckets;
- separate charger density, available connector density and utilization density;
- recompute incrementally when site catalogue or status changes, not on every dashboard load.

## 7. Freshness KPI strategy

I would instrument four timestamps for every event:

1. `event_ts` — charger/vendor event timestamp from payload;
2. `gridwatch_received_at` — ingress received time;
3. `canonical_published_at` — durable event publish time;
4. `projection_visible_at` — dashboard-readable state update time.

This separates two very different metrics:

- **source-to-screen latency** = `projection_visible_at - event_ts`;
- **GridWatch-controlled latency** = `projection_visible_at - gridwatch_received_at`.

GridWatch can target:

| Segment | Target |
|---|---:|
| webhook receive → durable publish | P99.9 < 200 ms |
| publish → canonical normalize | P99.9 < 300 ms |
| normalize → current-state projection | P99.9 < 500 ms |
| projection → dashboard/SSE visible | P99.9 < 500 ms |

This supports sub-2-second receive-to-screen latency. It does **not** guarantee a 5-second source-to-screen SLA if the vendor legally batches events for 60 seconds. That must be clarified contractually or addressed with a stronger vendor integration mode.

## 8. Capacity sizing

Production input:

- 50,000 chargers;
- one telemetry reading every 10 seconds;
- average telemetry rate = 50,000 / 10 = **5,000 events/sec**;
- per day = 5,000 × 86,400 = **432,000,000 events/day**.

Sizing policy:

- design for at least 10k sustained and 20k burst events/sec;
- Kafka/Redpanda retention 24–72h depending on downstream replay requirement;
- PostgreSQL/PostGIS handles operational/GIS/current-state and short hot event history;
- Timescale hypertables handle hot time-series with compression;
- object storage/Parquet handles raw/cold retention.

Storage examples:

| Effective row size | Daily volume before replicas/indexes |
|---:|---:|
| 500 B | ~216 GB/day |
| 1 KB | ~432 GB/day |
| 2 KB | ~864 GB/day |

Therefore, “keep all telemetry indefinitely in one PostgreSQL table” is not acceptable. Hot retention and cold retention must be separate.

## 9. High availability and DR

### In-region HA

- Stateless ingress/API services across at least two AZs.
- Kafka/Redpanda with at least 3 brokers, RF=3, min ISR=2.
- PostgreSQL primary with synchronous/quorum standby for critical operational data when near-zero in-region RPO is required.
- Redis/KeyDB HA for live projections, treated as rebuildable cache.
- Object storage with versioning for raw immutable event archive.

### RPO/RTO statement

- In-region operational DB RPO: near-zero only with synchronous/quorum replication; otherwise explicitly non-zero.
- In-region RTO: target <5 minutes with automated failover and tested runbooks.
- Cross-region/country DR RPO: non-zero and dependent on async replication/object replication; do not claim RPO 0 unless replication mode supports it.

## 10. Security and tenant isolation

- TLS on all external endpoints.
- HMAC-SHA256 verification over exact raw webhook body.
- Per-vendor secrets, rotation and replay controls where vendor timestamp/nonce support exists.
- Auth via Keycloak/OIDC or equivalent.
- Tenant derived from authenticated claims, not query parameters.
- PostgreSQL RLS for tenant tables where appropriate.
- Audit trail for settlement-affecting corrections.
- Secrets stored in a secret manager, not environment variables in production.
- Least-privilege DB roles for ingress, projectors and API services.

## 11. Observability

To prove contractual freshness, host metrics are not enough. Required metrics:

- `vendor_event_age_seconds` at receive time;
- `gridwatch_receive_to_visible_seconds`;
- event processing lag per topic/consumer group;
- stale connector count by operator/site;
- out-of-order event count;
- duplicate event count;
- quarantine count by reason;
- vendor 429/500 rate by site/vendor;
- poll checkpoint age;
- webhook signature failures;
- geocoding backlog and low-confidence count;
- session meter-reset/reconciliation count;
- settlement duplicate-prevention count.

Dashboards should be organized by product SLA, ingestion health, projection health, GIS/geocoding health and settlement correctness.

Synthetic canaries should inject known test events and measure end-to-end receive-to-visible latency continuously.

## 12. What I would not build in the timebox

- Full dashboard UI.
- Demand forecasting model.
- Full settlement/tax engine.
- Multi-vendor connector abstraction beyond the supplied CSMS shape.
- Production-grade vector tile server.
- Full Kubernetes deployment.

I would focus the take-home implementation on ingestion correctness, state convergence and one GIS query because those are the riskiest foundations.

## 13. Decision log

### Decision 1 — Webhook primary, poll as reconciliation

Options considered:

- polling-only;
- webhook-only;
- webhook primary with poll reconciliation.

Choice: webhook primary with poll reconciliation.

Reason: polling cannot satisfy 5-second freshness because of the 30-second/site rate limit. Webhook is the only plausible low-latency path. Polling remains necessary because webhook delivery is best-effort.

### Decision 2 — Event-time convergence instead of arrival-order state

Options considered:

- last-write-wins by arrival time;
- event-time compare-and-set;
- fully ordered per-connector stream only.

Choice: event-time compare-and-set in projections.

Reason: the vendor explicitly allows out-of-order events. Arrival-order state can make stale status win. Partition ordering helps after canonicalization, but it does not fix already out-of-order source delivery.

### Decision 3 — PostGIS for operational GIS, not naive latitude/longitude math

Options considered:

- plain double columns and Euclidean degree math;
- external GIS service only;
- PostgreSQL/PostGIS.

Choice: PostGIS for core operational GIS.

Reason: nearest/within/density queries need proper spatial indexing and distance functions. PostGIS also fits the role requirements and keeps operational GIS close to the tenant/site model.

### Decision 4 — Tiered telemetry retention

Options considered:

- one PostgreSQL table forever;
- Timescale only forever;
- hot time-series + cold object storage.

Choice: hot partitioned time-series with compression and cold object storage/Parquet.

Reason: 432M telemetry events/day makes indefinite primary-table retention expensive and risky. Operators need recent fast operational history and long-term audit/analytics differently.

### Decision 5 — Quarantine malformed events, do not reject entire batch

Options considered:

- reject the entire batch;
- ignore bad records silently;
- per-event quarantine with raw evidence.

Choice: per-event quarantine.

Reason: a malformed record should not prevent valid status/fault/session updates in the same batch, but silent drops would destroy auditability.
