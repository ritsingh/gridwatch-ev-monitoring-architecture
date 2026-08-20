#!/usr/bin/env bash
set -euo pipefail
BASE_URL="${BASE_URL:-http://localhost:3000}"

echo "== Health =="
curl -fsS "$BASE_URL/health" | jq .

echo "\n== Event counts =="
curl -fsS "$BASE_URL/api/events/counts" | jq .

echo "\n== Site rollup for acme-charge =="
curl -fsS "$BASE_URL/api/operators/acme-charge/sites/rollup" | jq .

echo "\n== Nearest available charger near Noida Sector 18 =="
curl -fsS "$BASE_URL/api/operators/acme-charge/nearest-available?lat=28.57&lon=77.32&limit=3" | jq .

echo "\n== Sessions and meter reset handling =="
curl -fsS "$BASE_URL/api/sessions/acme-charge" | jq .

echo "\n== Quarantined malformed vendor records =="
curl -fsS "$BASE_URL/api/quarantine" | jq .

echo "\n== Trigger an end-to-end poll through fake vendor with retry handling =="
curl -fsS -X POST "$BASE_URL/demo/run-poll?site_id=S-IN-0007" | jq .
