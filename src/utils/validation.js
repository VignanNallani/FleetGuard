const ISO_8601_BASIC_REGEX =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/**
 * Validates an incoming telemetry payload against FleetGuard contract rules.
 *
 * @param {unknown} payload
 * @returns {{ valid: boolean, errors: string[], data?: object }}
 */
function validateTelemetryPayload(payload) {
  const errors = [];

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      valid: false,
      errors: ['Request body must be a JSON object.'],
    };
  }

  const { vehicle_id, driver_name, latitude, longitude, speed_kmh, timestamp } = payload;

  if (typeof vehicle_id !== 'string' || vehicle_id.trim().length === 0) {
    errors.push('vehicle_id must be a non-empty string.');
  } else if (vehicle_id.trim().length > 64) {
    errors.push('vehicle_id must not exceed 64 characters.');
  }

  if (driver_name !== undefined) {
    if (typeof driver_name !== 'string' || driver_name.trim().length === 0) {
      errors.push('driver_name must be a non-empty string when provided.');
    }
  }

  if (typeof latitude !== 'number' || !Number.isFinite(latitude)) {
    errors.push('latitude must be a finite number.');
  } else if (latitude < -90 || latitude > 90) {
    errors.push('latitude must be between -90 and 90 degrees.');
  }

  if (typeof longitude !== 'number' || !Number.isFinite(longitude)) {
    errors.push('longitude must be a finite number.');
  } else if (longitude < -180 || longitude > 180) {
    errors.push('longitude must be between -180 and 180 degrees.');
  }

  if (typeof speed_kmh !== 'number' || !Number.isFinite(speed_kmh)) {
    errors.push('speed_kmh must be a finite numeric value.');
  } else if (speed_kmh < 0) {
    errors.push('speed_kmh must be non-negative (>= 0).');
  }

  if (typeof timestamp !== 'string' || timestamp.trim().length === 0) {
    errors.push('timestamp must be a valid ISO-8601 timestamp string.');
  } else {
    const trimmedTs = timestamp.trim();
    const parsedMs = Date.parse(trimmedTs);
    if (!ISO_8601_BASIC_REGEX.test(trimmedTs) || Number.isNaN(parsedMs)) {
      errors.push('timestamp must be a valid ISO-8601 timestamp string.');
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    data: {
      vehicle_id: vehicle_id.trim(),
      driver_name:
        typeof driver_name === 'string' && driver_name.trim().length > 0
          ? driver_name.trim()
          : 'Simulated Driver',
      latitude,
      longitude,
      speed_kmh,
      timestamp: new Date(timestamp.trim()).toISOString(),
    },
  };
}

module.exports = {
  validateTelemetryPayload,
};
