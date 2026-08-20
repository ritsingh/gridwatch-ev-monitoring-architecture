export function parseIsoWithOffset(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('ts must be a non-empty ISO-8601 string with offset');
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`invalid timestamp: ${value}`);
  }
  if (!/(Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw new Error(`timestamp must include timezone offset: ${value}`);
  }
  return d.toISOString();
}
