const test = require('node:test');
const assert = require('node:assert/strict');
const { haversineDistanceMeters } = require('../src/utils/geo');
const { validateTelemetryPayload } = require('../src/utils/validation');

test('Haversine distance returns 0 for identical coordinates', () => {
  const dist = haversineDistanceMeters(12.985, 77.61, 12.985, 77.61);
  assert.equal(dist, 0);
});

test('Haversine distance computes known approximate distance accurately', () => {
  // ~1 degree of latitude is ~111.19 km
  const dist = haversineDistanceMeters(12.0, 77.0, 13.0, 77.0);
  assert.ok(dist > 111000 && dist < 111400, `Expected ~111.19 km, got ${dist} m`);

  // Bengaluru corridor sample: (12.985, 77.610) to (12.982, 77.607) is ~465 m
  const corridorDist = haversineDistanceMeters(12.985, 77.61, 12.982, 77.607);
  assert.ok(corridorDist > 440 && corridorDist < 490, `Expected ~465 m, got ${corridorDist} m`);
});

test('Telemetry validation accepts valid payload and normalizes timestamp', () => {
  const result = validateTelemetryPayload({
    vehicle_id: 'TRUCK-001',
    driver_name: 'Driver A',
    latitude: 12.9716,
    longitude: 77.5946,
    speed_kmh: 45,
    timestamp: '2026-12-18T10:15:30Z',
  });

  assert.equal(result.valid, true);
  assert.equal(result.data.vehicle_id, 'TRUCK-001');
  assert.equal(result.data.driver_name, 'Driver A');
  assert.equal(result.data.speed_kmh, 45);
  assert.equal(result.data.timestamp, '2026-12-18T10:15:30.000Z');
});

test('Telemetry validation rejects invalid latitude', () => {
  const high = validateTelemetryPayload({
    vehicle_id: 'TRUCK-001',
    driver_name: 'Driver A',
    latitude: 95,
    longitude: 77.5946,
    speed_kmh: 40,
    timestamp: '2026-12-18T10:15:30Z',
  });
  assert.equal(high.valid, false);
  assert.ok(high.errors.some((e) => e.includes('latitude')));

  const nonNumeric = validateTelemetryPayload({
    vehicle_id: 'TRUCK-001',
    driver_name: 'Driver A',
    latitude: '12.97',
    longitude: 77.5946,
    speed_kmh: 40,
    timestamp: '2026-12-18T10:15:30Z',
  });
  assert.equal(nonNumeric.valid, false);
});

test('Telemetry validation rejects invalid longitude', () => {
  const result = validateTelemetryPayload({
    vehicle_id: 'TRUCK-001',
    driver_name: 'Driver A',
    latitude: 12.9716,
    longitude: -181.5,
    speed_kmh: 40,
    timestamp: '2026-12-18T10:15:30Z',
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((e) => e.includes('longitude')));
});

test('Telemetry validation rejects negative or non-numeric speed', () => {
  const negative = validateTelemetryPayload({
    vehicle_id: 'TRUCK-001',
    driver_name: 'Driver A',
    latitude: 12.9716,
    longitude: 77.5946,
    speed_kmh: -5,
    timestamp: '2026-12-18T10:15:30Z',
  });
  assert.equal(negative.valid, false);
  assert.ok(negative.errors.some((e) => e.includes('speed_kmh')));
});

test('Telemetry validation rejects invalid timestamp and empty vehicle_id', () => {
  const badTs = validateTelemetryPayload({
    vehicle_id: '   ',
    driver_name: 'Driver A',
    latitude: 12.9716,
    longitude: 77.5946,
    speed_kmh: 20,
    timestamp: 'not-a-timestamp',
  });
  assert.equal(badTs.valid, false);
  assert.ok(badTs.errors.some((e) => e.includes('vehicle_id')));
  assert.ok(badTs.errors.some((e) => e.includes('timestamp')));
});
