const test = require('node:test');
const assert = require('node:assert/strict');
const { createRiskEngine, ZONE_STATES, EVENT_TYPES } = require('../src/services/risk-engine.service');

const TEST_ZONES = [
  {
    zone_id: 'HZ-TEST',
    zone_name: 'Test Chemical Zone',
    center: { latitude: 12.985, longitude: 77.61 },
    radius_meters: 600,
    approach_threshold_meters: 500,
    hysteresis_meters: 40,
    max_speed_kmh: 30,
  },
];

function makePoint(vehicleId, lat, lon, speed, step = 0) {
  return {
    vehicle_id: vehicleId,
    driver_name: 'Test Driver',
    latitude: lat,
    longitude: lon,
    speed_kmh: speed,
    timestamp: new Date(Date.UTC(2026, 11, 18, 10, 0, step * 10)).toISOString(),
  };
}

test('Risk engine detects approach, entry, speed violation, deduplication, recovery, and exit', () => {
  const engine = createRiskEngine(TEST_ZONES);

  // 1. Outside (> 1100 m) at 55 km/h -> no speed violation because outside zone
  const r0 = engine.evaluateTelemetry(makePoint('TRUCK-001', 12.973, 77.598, 55, 0));
  assert.equal(r0.zone_status, ZONE_STATES.OUTSIDE);
  assert.equal(r0.risk_status, 'NORMAL');
  assert.equal(r0.generated_events.length, 0);

  // 2. Approaching (~929 m) -> ZONE_APPROACH (current_zone_id stays null until INSIDE)
  const r1 = engine.evaluateTelemetry(makePoint('TRUCK-001', 12.979, 77.604, 42, 1));
  assert.equal(r1.zone_status, ZONE_STATES.APPROACHING);
  assert.equal(r1.current_zone_id, null);
  assert.equal(r1.risk_status, 'WARNING');
  assert.deepEqual(
    r1.generated_events.map((e) => e.event_type),
    [EVENT_TYPES.ZONE_APPROACH]
  );

  // 3. Still approaching (~697 m) -> duplicate ZONE_APPROACH prevented
  const r2 = engine.evaluateTelemetry(makePoint('TRUCK-001', 12.9805, 77.6055, 35, 2));
  assert.equal(r2.zone_status, ZONE_STATES.APPROACHING);
  assert.equal(r2.generated_events.length, 0);

  // 4. Inside (~465 m) at compliant speed 26 km/h -> ZONE_ENTER only
  const r3 = engine.evaluateTelemetry(makePoint('TRUCK-001', 12.982, 77.607, 26, 3));
  assert.equal(r3.zone_status, ZONE_STATES.INSIDE);
  assert.equal(r3.current_zone_id, 'HZ-TEST');
  assert.equal(r3.is_speeding, false);
  assert.deepEqual(
    r3.generated_events.map((e) => e.event_type),
    [EVENT_TYPES.ZONE_ENTER]
  );

  // 5. Still inside (~232 m) at compliant speed -> no duplicate ZONE_ENTER
  const r4 = engine.evaluateTelemetry(makePoint('TRUCK-001', 12.9835, 77.6085, 28, 4));
  assert.equal(r4.zone_status, ZONE_STATES.INSIDE);
  assert.equal(r4.generated_events.length, 0);

  // 6. Inside at 48 km/h -> SPEED_VIOLATION
  const r5 = engine.evaluateTelemetry(makePoint('TRUCK-001', 12.985, 77.61, 48, 5));
  assert.equal(r5.zone_status, ZONE_STATES.INSIDE);
  assert.equal(r5.is_speeding, true);
  assert.equal(r5.risk_status, 'CRITICAL');
  assert.deepEqual(
    r5.generated_events.map((e) => e.event_type),
    [EVENT_TYPES.SPEED_VIOLATION]
  );

  // 7. Continuous speeding at 52 km/h -> deduplicated (no second SPEED_VIOLATION)
  const r6 = engine.evaluateTelemetry(makePoint('TRUCK-001', 12.9865, 77.6115, 52, 6));
  assert.equal(r6.is_speeding, true);
  assert.equal(r6.generated_events.length, 0);

  // 8. Returns below speed limit (24 km/h) -> violation cleared
  const r7 = engine.evaluateTelemetry(makePoint('TRUCK-001', 12.9875, 77.6125, 24, 7));
  assert.equal(r7.is_speeding, false);
  assert.equal(r7.risk_status, 'WARNING');
  assert.equal(r7.generated_events.length, 0);

  // 9. Legitimate later speeding violation (41 km/h) -> emits new SPEED_VIOLATION
  const r8 = engine.evaluateTelemetry(makePoint('TRUCK-001', 12.988, 77.613, 41, 8));
  assert.equal(r8.is_speeding, true);
  assert.deepEqual(
    r8.generated_events.map((e) => e.event_type),
    [EVENT_TYPES.SPEED_VIOLATION]
  );

  // 10. Exits zone (~697 m > 640 m) -> ZONE_EXIT (current_zone_id cleared)
  const r9 = engine.evaluateTelemetry(makePoint('TRUCK-001', 12.9895, 77.6145, 42, 9));
  assert.equal(r9.zone_status, ZONE_STATES.EXITED);
  assert.equal(r9.current_zone_id, null);
  assert.equal(r9.is_speeding, false);
  assert.equal(r9.risk_status, 'NORMAL');
  assert.deepEqual(
    r9.generated_events.map((e) => e.event_type),
    [EVENT_TYPES.ZONE_EXIT]
  );

  // 11. Moves further away through approach band (~929 m) -> stays EXITED (no false ZONE_APPROACH)
  const r10 = engine.evaluateTelemetry(makePoint('TRUCK-001', 12.991, 77.616, 52, 10));
  assert.equal(r10.zone_status, ZONE_STATES.EXITED);
  assert.equal(r10.generated_events.length, 0);

  // 12. Clears approach + hysteresis perimeter (~1394 m) -> returns to OUTSIDE
  const r11 = engine.evaluateTelemetry(makePoint('TRUCK-001', 12.994, 77.619, 55, 11));
  assert.equal(r11.zone_status, ZONE_STATES.OUTSIDE);
  assert.equal(r11.generated_events.length, 0);
});

test('Hysteresis prevents boundary jitter from causing repeated zone crossings', () => {
  const engine = createRiskEngine(TEST_ZONES);

  // Enter inside (~465 m)
  const enter = engine.evaluateTelemetry(makePoint('TRUCK-JITTER', 12.982, 77.607, 25, 0));
  assert.equal(enter.zone_status, ZONE_STATES.INSIDE);

  // Slight GPS drift just past 600 m (~618 m, still <= 640 m hysteresis) -> remains INSIDE, no ZONE_EXIT
  // (0.00397 deg lat from 12.985 is ~439 m; let's use exact offset ~620 m: dLat = 0.0056 deg -> ~619 m)
  const drift = engine.evaluateTelemetry(makePoint('TRUCK-JITTER', 12.9906, 77.61, 25, 1));
  assert.equal(drift.zone_status, ZONE_STATES.INSIDE);
  assert.equal(drift.generated_events.length, 0);
});

test('Safe vehicle scenario stays OUTSIDE with NORMAL risk and zero events', () => {
  const engine = createRiskEngine(TEST_ZONES);

  const safePoints = [
    makePoint('TRUCK-002', 12.971, 77.629, 46, 0),
    makePoint('TRUCK-002', 12.981, 77.631, 50, 1),
    makePoint('TRUCK-002', 12.991, 77.633, 52, 2),
    makePoint('TRUCK-002', 13.001, 77.635, 48, 3),
  ];

  for (const pt of safePoints) {
    const res = engine.evaluateTelemetry(pt);
    assert.equal(res.zone_status, ZONE_STATES.OUTSIDE);
    assert.equal(res.risk_status, 'NORMAL');
    assert.equal(res.is_speeding, false);
    assert.equal(res.generated_events.length, 0);
  }
});
