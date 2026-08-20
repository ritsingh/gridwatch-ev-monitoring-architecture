#!/usr/bin/env bash
set -euo pipefail

echo "Running syntax checks..."
npm run check

echo "Running unit tests..."
npm test

echo "For full DB-backed verification run:"
echo "  docker compose up --build"
echo "  ./scripts/demo.sh"
echo "  DATABASE_URL=postgres://gridwatch:gridwatch@localhost:5432/gridwatch npm test"
