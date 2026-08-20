# Part B — Architecture Review of `gridwatch-reference-architecture-DRAFT.md`

## Review method

I reviewed the draft as a pre-client senior design review. I ranked issues by severity and blast radius:

- **S0 Critical:** can cause contractual failure, data/security breach, financial error or false executive guarantee.
- **S1 High:** likely production outage, scalability failure or serious operational fragility.
- **S2 Medium:** important performance, maintainability or operability concern.
- **S3 Low:** clarity or follow-up issue.

## Prioritized findings

| Sev | Finding | Why it matters | Concrete fix |
|---|---|---|---|
| S0 | Freshness claim is mathematically incompatible with the vendor contract. The draft claims 30s polling + webhooks batched up to 60s are “always fresh enough” for <5s status/fault and <2s tiles. | This is mathematically incompatible with the upstream behavior and can become a contractual breach. | Split source-to-screen from GridWatch-receive-to-screen metrics. Use webhook as primary, poll as reconciliation, and clarify/renegotiate upstream freshness SLA. |
| S0 | Tenant isolation trusts `operator_id` sent by the frontend query parameter. | A user could request another tenant’s data if authorization is not independently enforced. | Derive tenant from OIDC claims/server-side entitlements. Enforce service-layer scoping and PostgreSQL RLS. |
| S0 | Settlement assumes exactly one `session.stop` and says no dedupe is needed, while the vendor explicitly provides at-least-once duplicate delivery. | Vendor delivery is at-least-once; duplicate stops can double-bill. | Use deterministic event IDs, unique invoice keys and idempotent settlement projection. |
| S0 | Energy is calculated as `stop_meter_wh - start_meter_wh` without reset handling. | Meter reset/replacement can produce negative or incorrect energy. | Detect `stop < start`, reconstruct from trusted interval readings when possible, otherwise hold for reconciliation. |
| S0 | Draft claims RPO 0 with asynchronous PostgreSQL replication. | Async replication can lose acknowledged writes on primary failure. | Use synchronous/quorum replication for near-zero in-region RPO or state a non-zero RPO honestly. |
| S1 | Single PostgreSQL 4 vCPU/8 GB/1 TB is wildly undersized, and the storage arithmetic is internally inconsistent. Draft computes 864 GB/day yet says 1 TB provides roughly a year. | The system could exhaust storage almost immediately. | Recalculate capacity, include indexes/replication, partition/compress telemetry and move cold history to object storage. |
| S1 | Single 4 vCPU/8 GB PostgreSQL instance for 5k writes/sec and indefinite telemetry. | Write pressure, vacuum/index bloat and storage exhaustion are likely. | Separate operational current-state from time-series telemetry; use Timescale/partitioning and benchmark. |
| S1 | Single Kafka topic and suggestion of adding only a second broker “later” leaves an unsafe production topology; Kafka cannot achieve normal HA with one/two brokers as described. | One/two brokers do not give normal Kafka durability/availability guarantees. | Use at least 3 brokers across AZs, RF=3, min ISR=2 and explicit retention/backpressure policy. |
| S1 | At-least-once delivery is described as guaranteeing no event loss. | At-least-once alone can duplicate, and poor producer/consumer acking can still lose data. | Define producer acks, durable topic replication, offset commit semantics, raw archive and idempotent consumers. |
| S1 | No design for malformed payloads, duplicates or out-of-order state despite those being explicit vendor behaviors. | Stale state can win, batches can crash and billing can become inconsistent. | Per-event validation/quarantine, deterministic dedupe and event-time projection rules. |
| S1 | Raw telemetry table has no tenant key, primary key, event id, time partitioning or time-oriented index; index only on charger_id. | Poor isolation, duplicate handling and query performance. | Canonical events with event ID/operator/site/time; partition or hypertable by time; appropriate composite indexes. |
| S1 | Nearest available SQL uses squared latitude/longitude degree differences. | Distances are geographically wrong and not index-efficient. | Use PostGIS `geometry(Point,4326)` + GiST/KNN + exact geography distance. |
| S1 | The draft stores latitude/longitude but the vendor feed only supplies address. | The map cannot be populated from the actual data contract. | Add asynchronous geocoding enrichment with confidence/manual review. |
| S1 | Single Redis node is used for sessions and live status. | Login disruption and live dashboard degradation. | Prefer stateless auth/session tokens where possible; use Redis HA for cache/projection; make it rebuildable. |
| S2 | Entire operator `GET /sites` every 10 seconds and re-render all markers. | Wasteful for large tenants and causes poor UX as the network grows. | Use bbox/zoom-aware map APIs, clustering/vector tiles and SSE/WebSocket status deltas. |
| S2 | Dashboard tiles query write-heavy operational tables every refresh. | Read/write contention and unstable dashboard latency. | Maintain aggregate projections/continuous aggregates; cache rebuildable live values. |
| S2 | “Telemetry indefinitely because storage is cheap.” | Unbounded cost, backup/restore pain and operational risk. | Define hot/warm/cold retention and compression/object storage policy. |
| S2 | Manual DB failover target of 5 min is asserted without mechanism/testing. | RTO is unlikely during real incidents unless tested. | Use managed/automated failover or documented runbook tested in drills. |
| S2 | Observability covers host resources and HTTP 5xx but not the contractual freshness path. | It cannot prove freshness KPIs or diagnose ingestion lag. | Event-age, receive-to-project, broker lag, stale-state, vendor error and synthetic end-to-end SLO metrics/traces. |
| S2 | Webhook security description is imprecise. | A shared secret header is weaker/misleading compared with HMAC over raw body. | Verify HMAC-SHA256 over exact raw body with constant-time compare; rotate per integration. |
| S2 | Daily settlement at 02:00 IST globally ignores Germany/DST. | Settlement day boundaries can be wrong for German CPOs. | Store settlement timezone/calendar per operator or site, and run settlement by local business day. |

## Items I would verify before signing off

1. Freshness clock definition and upstream CSMS delivery SLA.
2. Whether events carry stable vendor IDs; if not, agreed deterministic dedupe identity.
3. Session ID uniqueness scope and correction semantics.
4. Tariff versioning, taxes, rounding and settlement timezone rules.
5. Required telemetry retention and country-specific data residency.
6. Geocoding provider, licensing, confidence thresholds and manual correction workflow.
7. Expected read/write burst patterns by large CPOs.
8. Operational failover mechanism and evidence from failover drills.

## What I would keep from the draft

The draft has some good instincts: an event stream between ingestion and consumers, separate status/session/settlement concerns, PostgreSQL for core operational data, Redis for live projections, OAuth2/Keycloak, and explicit HA/observability headings.

I would not approve it for implementation until the S0/S1 issues are corrected, especially freshness honesty, tenant isolation, settlement idempotency, telemetry storage, PostGIS and malformed/out-of-order handling.
