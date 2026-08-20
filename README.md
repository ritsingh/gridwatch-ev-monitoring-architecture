# GridWatch — Senior Technical Architect & Engineering Lead Take-Home

This repository contains the complete submission for the three requested parts:

- **Part A — Architecture & Design:** [`docs/01-architecture-and-design.md`](docs/01-architecture-and-design.md)
- **Part B — Architecture Review:** [`docs/02-architecture-review.md`](docs/02-architecture-review.md)
- **Part C — Build the Hardest Slice:** Node.js + PostgreSQL/PostGIS ingestion/query service
- **Prioritization and where I stopped:** [`docs/03-delivery-plan.md`](docs/03-delivery-plan.md)

## The decision I made first

The brief contains a contractual tension that should not be hidden by architecture diagrams: the CSMS may batch webhooks for up to 60 seconds and polling is limited to once per site every 30 seconds, while GridWatch promises status/fault visibility in under 5 seconds at P99.9. GridWatch can make its own receive-to-screen path sub-second/low-single-second, but cannot guarantee charger-event-to-screen latency unless the upstream contract changes or the KPI clock is defined from GridWatch receipt.

That observation drives the design: webhook is the primary low-latency path, polling is reconciliation, and observability splits **vendor event age** from **GridWatch processing latency**.

## What I optimized for

The assignment is intentionally too large for the time budget. I prioritized the parts that would sink the platform if designed incorrectly:

1. CSMS ingestion correctness under duplicates, out-of-order delivery and malformed events.
2. Correct live-state convergence for the dashboard/map.
3. Session energy correctness, including meter reset/replacement cases.
4. GIS coordinate handling when the vendor only supplies addresses.
5. Honest treatment of freshness KPIs when upstream delivery can be delayed.

## Important architecture callout

The brief asks for very aggressive dashboard freshness targets, including status/fault visibility under 5 seconds. The same brief also says the vendor poll API is limited to 30 seconds per site and webhooks may be batched up to 60 seconds.

GridWatch can make its **receive-to-screen** path sub-second/low-single-second. It cannot honestly guarantee **charger-event-to-screen** under 5 seconds if the vendor is allowed to delay events for 60 seconds. The design therefore separates:

- `source_to_screen_latency`; and
- `gridwatch_receive_to_screen_latency`.

That distinction is intentional and should be discussed before a client commitment.

## Part C: slice implemented

```text
CSMS-shaped payload
  -> validate each event
  -> quarantine malformed records
  -> deterministic event idempotency
  -> event-time projection / newest status wins
  -> session stop/start convergence
  -> meter-reset handling
  -> PostgreSQL/PostGIS
  -> live site rollup
  -> nearest available charger query
```

This is deliberately deeper than CRUD and narrower than the full product.

## Run with Docker Compose

Prerequisites:

- Docker
- Docker Compose

```bash
cp .env.example .env  # optional; docker-compose has defaults
docker compose up --build
```

The command starts:

1. PostgreSQL 16 + PostGIS;
2. LocalStack with S3/SQS;
3. Terraform against LocalStack;
4. the Node.js service.

The app listens on `http://localhost:3000`.

> Note: LocalStack/Terraform are included to satisfy the local IaC requirement and model the production raw-event archive and ingestion DLQ. The take-home runtime keeps malformed-event quarantine in PostgreSQL so it can be inspected easily. I do **not** claim the current runnable path depends on S3/SQS. Wiring archive/DLQ into the runtime is listed as a next step.

## Demo

After `docker compose up --build` finishes startup:

```bash

ritesh-pc gridwatch-submission 2 % docker compose exec app ./scripts/demo.sh
== Health ==
{
  "ok": true,
  "service": "gridwatch-ingestion",
  "db": "up"
}
\n== Event counts ==
{
  "counts": [
    {
      "event_type": "fault",
      "count": 1
    },
    {
      "event_type": "meter_value",
      "count": 2
    },
    {
      "event_type": "session",
      "count": 4
    },
    {
      "event_type": "status",
      "count": 4
    }
  ]
}
\n== Site rollup for acme-charge ==
{
  "operator_id": "acme-charge",
  "sites": [
    {
      "operator_id": "acme-charge",
      "site_id": "S-IN-0007",
      "name": "Sector 18 Metro",
      "address": "Sector 18 Metro Station, Gate 3, Noida, UP 201301",
      "country": "IN",
      "total_connectors": 3,
      "available_connectors": 2,
      "charging_connectors": 0,
      "faulted_connectors": 1,
      "offline_or_unavailable_connectors": 0,
      "unknown_connectors": 0,
      "newest_event_ts": "2026-06-09T09:03:40.000Z"
    },
    {
      "operator_id": "acme-charge",
      "site_id": "S-IN-0012",
      "name": "Phoenix Mall",
      "address": "Phoenix Marketcity, Whitefield Rd, Mahadevapura, Bengaluru, KA 560048",
      "country": "IN",
      "total_connectors": 1,
      "available_connectors": 0,
      "charging_connectors": 0,
      "faulted_connectors": 0,
      "offline_or_unavailable_connectors": 0,
      "unknown_connectors": 1,
      "newest_event_ts": "1970-01-01T00:00:00.000Z"
    }
  ]
}
\n== Nearest available charger near Noida Sector 18 ==
{
  "operator_id": "acme-charge",
  "results": [
    {
      "operator_id": "acme-charge",
      "site_id": "S-IN-0007",
      "site_name": "Sector 18 Metro",
      "charger_id": "C-IN-0007-A",
      "connector_id": "1",
      "status": "Available",
      "distance_meters": 603,
      "lat": 28.5708,
      "lon": 77.3261,
      "geocode_confidence": "0.950"
    },
    {
      "operator_id": "acme-charge",
      "site_id": "S-IN-0007",
      "site_name": "Sector 18 Metro",
      "charger_id": "C-IN-0007-B",
      "connector_id": "1",
      "status": "Available",
      "distance_meters": 603,
      "lat": 28.5708,
      "lon": 77.3261,
      "geocode_confidence": "0.950"
    }
  ]
}
\n== Sessions and meter reset handling ==
{
  "operator_id": "acme-charge",
  "sessions": [
    {
      "operator_id": "acme-charge",
      "session_id": "sess-in-77c",
      "charger_id": "C-IN-0012-A",
      "connector_id": "1",
      "start_ts": null,
      "stop_ts": "2026-06-09T13:10:12.000Z",
      "start_meter_wh": "12044990",
      "stop_meter_wh": "31200",
      "billable_energy_wh": null,
      "meter_reset_detected": true,
      "billing_state": "held_for_reconciliation",
      "updated_at": "2026-08-21T04:13:54.108Z"
    },
    {
      "operator_id": "acme-charge",
      "session_id": "sess-in-44a",
      "charger_id": "C-IN-0007-A",
      "connector_id": "1",
      "start_ts": "2026-06-09T08:55:02.000Z",
      "stop_ts": "2026-06-09T09:02:21.000Z",
      "start_meter_wh": "4810000",
      "stop_meter_wh": "4821667",
      "billable_energy_wh": "11667",
      "meter_reset_detected": false,
      "billing_state": "ready",
      "updated_at": "2026-08-21T04:13:54.070Z"
    }
  ]
}
\n== Quarantined malformed vendor records ==
{
  "quarantined": [
    {
      "quarantine_id": "4",
      "source": "poll",
      "reason": "connector_id is required for status",
      "raw_event": {
        "ts": "2026-06-09T23:14:58+02:00",
        "type": "status",
        "charger_id": "C-DE-0003-A"
      },
      "received_at": "2026-08-21T05:37:30.324Z"
    },
    {
      "quarantine_id": "3",
      "source": "poll",
      "reason": "energy_register_wh must be a non-negative integer",
      "raw_event": {
        "ts": "2026-06-09T23:14:58+02:00",
        "type": "meter_value",
        "power_w": 0,
        "charger_id": "C-DE-0003-A",
        "connector_id": "1",
        "energy_register_wh": null
      },
      "received_at": "2026-08-21T05:37:30.324Z"
    },
    {
      "quarantine_id": "2",
      "source": "poll",
      "reason": "connector_id is required for status",
      "raw_event": {
        "ts": "2026-06-09T23:14:58+02:00",
        "type": "status",
        "charger_id": "C-DE-0003-A"
      },
      "received_at": "2026-08-21T04:13:55.469Z"
    },
    {
      "quarantine_id": "1",
      "source": "poll",
      "reason": "energy_register_wh must be a non-negative integer",
      "raw_event": {
        "ts": "2026-06-09T23:14:58+02:00",
        "type": "meter_value",
        "power_w": 0,
        "charger_id": "C-DE-0003-A",
        "connector_id": "1",
        "energy_register_wh": null
      },
      "received_at": "2026-08-21T04:13:55.469Z"
    }
  ]
}
\n== Trigger an end-to-end poll through fake vendor with retry handling ==
{
  "ok": true,
  "result": {
    "siteId": "S-IN-0007",
    "since": "2026-06-09T09:02:21.000Z",
    "highWatermark": "2026-06-09T09:02:21.000Z",
    "pollResult": {
      "pages": 2,
      "totalEvents": 5
    },
    "pageSummaries": [
      {
        "batchId": "15",
        "received": 4,
        "inserted": 0,
        "duplicates": 4,
        "quarantined": 0,
        "projected": 0
      },
      {
        "batchId": "16",
        "received": 1,
        "inserted": 0,
        "duplicates": 1,
        "quarantined": 0,
        "projected": 0
      }
    ]
  }
}
```

Expected behaviors demonstrated:

- `C-IN-0007-A / connector 1` converges to **Available** even though an older `Charging` event is received later.
- Duplicate `session.stop` is deduplicated by deterministic event identity.
- `sess-in-77c` is flagged with `meter_reset_detected=true` and does not create negative billable energy.
- Malformed records are inserted into `quarantined_events`; valid events continue processing.
- Site rollup counts connectors from the catalogue, not only from current-state rows.
- Nearest available charger uses PostGIS geometry and demo geocode enrichment, not fake vendor coordinates.
- `/demo/run-poll` exercises a real HTTP poll against the in-process fake vendor endpoint with 429 retry, pagination and 500 retry cases.

## Useful endpoints

```text
GET  /health
POST /admin/seed
POST /ingest/webhook
POST /ingest/poll-page
POST /demo/run-poll?site_id=S-IN-0007
GET  /api/events/counts
GET  /api/operators/acme-charge/sites/rollup
GET  /api/operators/acme-charge/nearest-available?lat=28.57&lon=77.32&limit=3
GET  /api/sessions/acme-charge
GET  /api/quarantine
```

## Webhook HMAC example

```bash
BODY='{"delivery_id":"dlv-example","events":[]}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac 'dev-shared-secret' -hex | awk '{print $2}')

curl -i http://localhost:3000/ingest/webhook \
  -H 'Content-Type: application/json' \
  -H "X-CSMS-Signature: $SIG" \
  --data "$BODY"
```

## Tests and verification

Unit tests use Node's built-in test runner and focus on failure modes rather than coverage percentage. The project keeps runtime dependencies minimal (`pg` only). The Dockerfile will use `npm ci` when a `package-lock.json` is committed, otherwise it falls back to `npm install` so the take-home can still run from a clean clone. In this environment, npm registry access did not complete, so I could not generate a lockfile here; run `npm install` locally once and commit the generated `package-lock.json` before sending the final GitHub link.

```bash
npm install
npm run check
npm test
```

There is also a DB integration test that is skipped unless `DATABASE_URL` is present:

```bash
ritesh-pc gridwatch-submission 2 % docker compose exec app ./scripts/verify-local.sh
Running syntax checks...

Running unit tests...

> gridwatch-hardest-slice@1.0.0 test
> node --test tests/*.test.mjs

✔ malformed meter value is rejected instead of crashing ingestion (2.868333ms)
✔ status event missing connector and status is rejected (0.359417ms)
✔ duplicate event content produces the same deterministic idempotency key (0.771584ms)
✔ meter reset does not become negative billable energy (0.178708ms)
✔ normal session stop calculates Wh delta (0.343167ms)
✔ newest status wins over stale later-arriving status (2.792709ms)
✔ DB integration: out-of-order status converges and rollup counts from connector catalogue (274.271083ms)
✔ poll client honors 429 retry and succeeds (1.393917ms)
✔ poll client fails after bounded retry on persistent 5xx (0.590375ms)
ℹ tests 9
ℹ suites 0
ℹ pass 9
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 346.80325
```

### Verification performed in this preparation environment

This environment does not provide Docker or Terraform binaries, so I could not execute `docker compose up` here. I did run the no-Docker syntax and unit-test checks successfully after generating the package:

```text
npm run check   # passed
npm test        # passed; DB integration skipped without DATABASE_URL
```

Before final email submission, run the Docker commands locally and paste the demo output below.

### Paste local Docker verification here before submitting

```text
docker compose up --build
./scripts/demo.sh
DATABASE_URL=postgres://gridwatch:gridwatch@localhost:5432/gridwatch npm test
```

## Repository layout

```text
.
├── README.md
├── SUBMISSION_CHECKLIST.md
├── Dockerfile
├── docker-compose.yml
├── package.json
├── docs/
│   ├── 01-architecture-and-design.md
│   ├── 02-architecture-review.md
│   ├── 03-delivery-plan.md
│   └── vendor-csms-stubs.md
├── fixtures/
│   ├── pilot-sample-data.json
│   ├── site-geocodes.json
│   └── csms-quirk-events.json
├── infra/terraform/main.tf
├── sql/001_init.sql
├── src/
│   ├── config/
│   ├── db/
│   ├── domain/
│   └── services/
├── tests/
└── scripts/
```

## Design summary

Production architecture uses:

- stateless ingress services across AZs;
- webhook primary + poll reconciliation;
- Kafka/Redpanda RF=3 for durable event transport;
- idempotent canonical events and event-time projections;
- PostgreSQL/PostGIS for operational, tenant and GIS entities;
- Timescale-style partitioned telemetry for hot time-series data;
- object storage/Parquet for raw/cold retention;
- Redis/KeyDB HA only as a rebuildable live projection/cache;
- bbox/zoom-aware GIS APIs and SSE/WebSocket live deltas;
- tenant scope from authenticated claims plus optional PostgreSQL RLS;
- explicit RPO/RTO tied to actual replication mode;
- observability that proves freshness, not only CPU/HTTP metrics.

## Key decisions

1. **Webhook primary / poll reconciliation.** Polling every 30 seconds cannot satisfy 5-second freshness.
2. **Idempotency everywhere.** Duplicate delivery and duplicate poll overlap must be harmless.
3. **Event-time state convergence.** Newest event wins, not last received.
4. **PostGIS + async geocoding.** Address-only vendor data needs enrichment; naive lat/lon distance is incorrect.
5. **Tiered telemetry retention.** 432M telemetry events/day makes indefinite single-table PostgreSQL retention unsafe.
6. **Malformed-event quarantine.** One bad vendor record cannot crash a batch or be silently lost.

## Assumptions

- The uploaded pilot data available in this exercise is an illustrative excerpt, not the full 50-site dataset referenced in the note.
- The demo geocode fixture represents an enrichment output; it is not claimed to come from the vendor feed.
- `session_id` is stable within tenant/vendor scope.
- Unknown chargers/connectors are quarantined until catalogue ownership is known.
- Settlement/tax/currency rules require clarification before financial sign-off.

## Where I stopped / what is next

1. Replace in-process projection with Kafka/Redpanda producer + consumer groups.
2. Wire raw payload archive to LocalStack/S3 in the runnable path.
3. Publish quarantine metadata to LocalStack/SQS in the runnable path.
4. Add DB-backed integration tests to CI using docker compose/testcontainers.
5. Add real geocoder adapter and low-confidence review workflow.
6. Add SSE/WebSocket live status fan-out.
7. Convert meter telemetry to Timescale hypertables with compression/retention policies.
8. Add OpenTelemetry + Prometheus/Grafana freshness SLO dashboards.
9. Run load/soak/chaos tests against 10k sustained / 20k burst event/sec assumptions.
