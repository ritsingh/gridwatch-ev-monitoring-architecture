export function calculateSessionEnergyWh(startMeterWh, stopMeterWh) {
  if (!Number.isInteger(startMeterWh) || !Number.isInteger(stopMeterWh)) {
    return { ok: false, reason: 'meter values must be integers', meterResetDetected: false, billableEnergyWh: null };
  }
  if (startMeterWh < 0 || stopMeterWh < 0) {
    return { ok: false, reason: 'meter values must be non-negative', meterResetDetected: false, billableEnergyWh: null };
  }
  if (stopMeterWh < startMeterWh) {
    return {
      ok: false,
      reason: 'meter reset/replacement detected: stop meter is lower than start meter',
      meterResetDetected: true,
      billableEnergyWh: null
    };
  }
  return { ok: true, reason: null, meterResetDetected: false, billableEnergyWh: stopMeterWh - startMeterWh };
}
