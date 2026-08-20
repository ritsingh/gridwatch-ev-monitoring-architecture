export function getEnv() {
  return {
    port: Number(process.env.PORT || 3000),
    databaseUrl: process.env.DATABASE_URL || 'postgres://gridwatch:gridwatch@localhost:5432/gridwatch',
    webhookSecret: process.env.WEBHOOK_SHARED_SECRET || 'dev-shared-secret',
    autoIngestDemo: String(process.env.AUTO_INGEST_DEMO || 'false').toLowerCase() === 'true',
    demoVendorBaseUrl: process.env.DEMO_VENDOR_BASE_URL || 'http://localhost:3000/fake-vendor',
    retryBaseMs: Number(process.env.VENDOR_RETRY_BASE_MS || 250),
    retryMaxMs: Number(process.env.VENDOR_RETRY_MAX_MS || 3000)
  };
}
