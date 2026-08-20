# Submission Checklist

Use this before sharing the public GitHub repository link.

## Required contents

- [x] Part A architecture/design document exists.
- [x] Part B architecture review exists.
- [x] Part C code exists.
- [x] Dockerfile exists.
- [x] Docker Compose setup exists.
- [x] PostgreSQL/PostGIS schema exists.
- [x] Local IaC exists through Terraform + LocalStack.
- [x] Failure-oriented tests exist.
- [x] README explains how to run.
- [x] README includes assumptions and where-stopped/next section.
- [x] Public-safe fixtures included instead of redistributing company PDFs.

## Critique items addressed

- [x] Runtime proof gap addressed with `scripts/verify-local.sh`, explicit README verification section and local no-Docker test results.
- [x] Vendor retry is demonstrated end-to-end through `/demo/run-poll` and `/fake-vendor/v1/chargers`.
- [x] Tests include failure-mode unit tests and a DB integration test that runs when `DATABASE_URL` is available.
- [x] Site rollup counts from the connector catalogue, not only current-state rows.
- [x] LocalStack/Terraform scope is described honestly; runtime does not overclaim functional S3/SQS dependency.
- [x] Dependency reproducibility risk reduced by keeping runtime dependencies minimal (`pg` only) and making Docker prefer `npm ci` when a lockfile is present. Generate and commit `package-lock.json` locally before final submission.
- [x] Public repo guidance avoids uploading original private assignment PDFs.
- [x] README/delivery plan clarifies first production phases and where the timebox stops.

## Commands to run before final email

```bash
npm install
npm run check
npm test
```

```bash
docker compose up --build
```

In another terminal:

```bash
./scripts/demo.sh
DATABASE_URL=postgres://gridwatch:gridwatch@localhost:5432/gridwatch npm test
```

## Expected demo checks

- [ ] `/health` returns `{ ok: true }`.
- [ ] Event counts show status/session/fault/meter events.
- [ ] `S-IN-0007` rollup has `total_connectors: 3`.
- [ ] `C-IN-0007-A` connector 1 remains `Available` after stale `Charging` event.
- [ ] `sess-in-77c` has `meter_reset_detected: true` and `billing_state: held_for_reconciliation`.
- [ ] Quarantine endpoint shows malformed meter/status records.
- [ ] Nearest available query returns an available connector near Noida.
- [ ] DB integration test passes when `DATABASE_URL` is set.

## Final GitHub cleanup

- [ ] Do not commit `.env`.
- [ ] Do not commit original private PDFs unless Cidroy explicitly permits redistribution.
- [ ] Commit generated `package-lock.json` after `npm install` if available.
- [ ] Add successful Docker/demo output to README before sending.
- [ ] Create public GitHub repository.
- [ ] Reply to email with repository link.
