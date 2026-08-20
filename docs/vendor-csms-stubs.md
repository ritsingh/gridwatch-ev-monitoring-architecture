# Vendor CSMS stub notes used by this implementation

This repository does not redistribute the full assessment attachments. The runnable slice uses compact fixtures that preserve the documented shapes and failure modes:

- paginated poll response;
- 429 with `Retry-After`;
- transient 500;
- malformed page with invalid events;
- duplicate webhook delivery;
- out-of-order session/status events;
- meter reset where `stop_meter_wh < start_meter_wh`.

The in-process fake vendor endpoint is available at:

```text
GET /fake-vendor/v1/chargers?site_id={site_id}&since={iso8601}&cursor={cursor}
```

It intentionally returns:

- first `S-IN-0007` call: 429, then success;
- first `S-DE-0003` call: 500, then malformed success page;
- `S-IN-0007` first success page with `next_cursor=demo-page-2`;
- `S-IN-0007` final page without `next_cursor`.

This exists only to demonstrate the retry and pagination behavior end-to-end inside the take-home slice.
