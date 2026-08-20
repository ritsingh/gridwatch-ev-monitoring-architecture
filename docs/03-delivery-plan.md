# Delivery Plan, Prioritization and Timebox

## Strategy

As the assessment is too large in the intrest of time. I prioritized the work that proves the riskiest architecture decisions rather than building broad CRUD or UI screens.

## What I built for Part C

```text
CSMS-shaped input
  -> schema validation
  -> malformed-event quarantine
  -> deterministic idempotency
  -> event-time state convergence
  -> session/meter-reset handling
  -> PostgreSQL/PostGIS storage
  -> live site rollup
  -> nearest available charger query
```

## Why this slice

This slice proves the most dangerous production boundary:

- the CSMS can send duplicate events;
- status/session events can arrive out of order;
- poll pages can be malformed;
- the poll API can return 429/500;
- meter resets can create negative naive energy deltas;
- map coordinates are not present in the feed;
- live dashboard state must converge correctly.

If this boundary is wrong, the product shows stale operations data and can create billing errors. A UI would not reduce that risk.

## Phase 1 — First production milestone

Goal: reliable live monitoring MVP.

- catalogue ingestion/management;
- webhook ingress with HMAC;
- poll scheduler with checkpoints and rate limits;
- canonical event store;
- current-state projection;
- site rollup and map bbox APIs;
- geocoding enrichment with manual review;
- tenant-auth enforced APIs;
- freshness/error dashboards.

## Phase 2 — Settlement and alerting

- session lifecycle projection;
- tariff versioning;
- idempotent invoices;
- meter-reset reconciliation workflow;
- fault/offline alert rules;
- notification routing/escalation;
- settlement audit exports.

## Phase 3 — Scale and HA hardening

- Kafka/Redpanda RF=3 deployment;
- Timescale hypertables/compression;
- object-storage cold archive;
- Redis HA/SSE live fan-out;
- chaos/failover testing;
- 10k sustained / 20k burst load test;
- RPO/RTO drills.

## Phase 4 — Advanced analytics

- utilization trends and continuous aggregates;
- density/coverage analytics by region/grid;
- fault trend analytics;
- optional demand forecasting research path.

## What I deliberately did not build in the take-home

- Full UI/dashboard.
- Complete settlement/tax engine.
- Production Kafka deployment.
- Full geocoder provider integration.
- Kubernetes manifests.
- Demand forecasting model.

## Where I stopped / what I would do next

1. Replace direct in-process projection with Kafka/Redpanda producer and consumer groups.
2. Move raw payload archive to LocalStack/S3 in the runnable path.
3. Publish quarantine metadata to LocalStack/SQS in the runnable path.
4. Add DB-backed testcontainers or docker-compose integration tests to CI.
5. Add real geocoder adapter and low-confidence review API.
6. Add SSE live status stream.
7. Add Timescale migration for hot telemetry.
8. Add OpenTelemetry traces and Prometheus dashboards.
