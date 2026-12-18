const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createApp } = require('../src/app');
const simulationService = require('../src/services/simulation.service');
const webhookService = require('../src/services/webhook.service');

let server;
let baseUrl;

test.before(async () => {
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      app.setWebhookBaseUrl(baseUrl);
      resolve();
    });
  });
  await simulationService.initializeSimulation();
});

test.after(async () => {
  simulationService.stopSimulation();
  await new Promise((resolve) => server.close(resolve));
});

test.beforeEach(async () => {
  await simulationService.resetSimulation();
});

async function requestJson(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const body = await res.json();
  return { status: res.status, body };
}

test('GET /api/health and GET /api/zones return expected metadata', async () => {
  const health = await requestJson('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.status, 'ok');

  const zones = await requestJson('/api/zones');
  assert.equal(zones.status, 200);
  assert.equal(zones.body.zones.length, 1);
  assert.equal(zones.body.zones[0].zone_id, 'HZ-001');
});

test('POST /api/telemetry accepts valid telemetry and rejects invalid inputs with HTTP 400', async () => {
  const valid = await requestJson('/api/telemetry', {
    method: 'POST',
    body: JSON.stringify({
      vehicle_id: 'TRUCK-099',
      driver_name: 'Vikram S',
      latitude: 12.9716,
      longitude: 77.5946,
      speed_kmh: 45,
      timestamp: '2026-12-18T11:00:00Z',
    }),
  });
  assert.equal(valid.status, 200);
  assert.equal(valid.body.status, 'processed');
  assert.equal(valid.body.vehicle.vehicle_id, 'TRUCK-099');
  assert.equal(valid.body.vehicle.zone_status, 'OUTSIDE');

  const badLat = await requestJson('/api/telemetry', {
    method: 'POST',
    body: JSON.stringify({
      vehicle_id: 'TRUCK-099',
      driver_name: 'Vikram S',
      latitude: 120,
      longitude: 77.5946,
      speed_kmh: 45,
      timestamp: '2026-12-18T11:00:00Z',
    }),
  });
  assert.equal(badLat.status, 400);
  assert.equal(badLat.body.error, 'ValidationError');

  const negSpeed = await requestJson('/api/telemetry', {
    method: 'POST',
    body: JSON.stringify({
      vehicle_id: 'TRUCK-099',
      driver_name: 'Vikram S',
      latitude: 12.9716,
      longitude: 77.5946,
      speed_kmh: -10,
      timestamp: '2026-12-18T11:00:00Z',
    }),
  });
  assert.equal(negSpeed.status, 400);

  // Malformed JSON body returns structured HTTP 400 InvalidJSON
  const rawMalformed = await fetch(`${baseUrl}/api/telemetry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{bad-json',
  });
  assert.equal(rawMalformed.status, 400);
  const malformedBody = await rawMalformed.json();
  assert.equal(malformedBody.error, 'InvalidJSON');
});

test('POST /api/simulation/demo executes full scenario and delivers webhooks without loops', async () => {
  const demo = await requestJson('/api/simulation/demo', { method: 'POST' });
  assert.equal(demo.status, 200);
  assert.equal(demo.body.simulation.status, 'COMPLETED');
  assert.equal(demo.body.steps_executed, 13);

  const eventsRes = await requestJson('/api/events');
  assert.equal(eventsRes.status, 200);
  const eventTypes = eventsRes.body.events.map((e) => e.event_type);

  // Expected lifecycle for TRUCK-001: ZONE_APPROACH, ZONE_ENTER, SPEED_VIOLATION, ZONE_EXIT
  assert.ok(eventTypes.includes('ZONE_APPROACH'));
  assert.ok(eventTypes.includes('ZONE_ENTER'));
  assert.ok(eventTypes.includes('SPEED_VIOLATION'));
  assert.ok(eventTypes.includes('ZONE_EXIT'));
  assert.equal(eventsRes.body.total, 4);

  // Every event should be marked DELIVERED to the local simulated ERP endpoint
  for (const evt of eventsRes.body.events) {
    assert.equal(evt.webhook_status, 'DELIVERED');
    assert.equal(evt.webhook_http_status, 202);
    assert.equal(evt.vehicle_id, 'TRUCK-001');
  }

  // Verify filtered events endpoint returns accurate filtered total
  const filteredSpeed = await requestJson('/api/events?event_type=SPEED_VIOLATION');
  assert.equal(filteredSpeed.status, 200);
  assert.equal(filteredSpeed.body.total, 1);
  assert.equal(filteredSpeed.body.events.length, 1);

  // Verify step 8 recovery in demo transcript (speeding cleared while still INSIDE)
  assert.equal(demo.body.step_summaries[6].truck1_risk_status, 'CRITICAL');
  assert.equal(demo.body.step_summaries[8].truck1_zone_status, 'INSIDE');
  assert.equal(demo.body.step_summaries[8].truck1_risk_status, 'WARNING');

  // Verify simulated ERP sink received all 4 webhooks
  const webhooksRes = await requestJson('/api/webhooks/received');
  assert.equal(webhooksRes.status, 200);
  assert.equal(webhooksRes.body.simulated_erp_integration, true);
  assert.equal(webhooksRes.body.total, 4);

  // Verify TRUCK-002 remained safe and never entered the hazard zone
  const vehiclesRes = await requestJson('/api/vehicles');
  assert.equal(vehiclesRes.status, 200);
  const truck2 = vehiclesRes.body.vehicles.find((v) => v.vehicle_id === 'TRUCK-002');
  assert.ok(truck2);
  assert.equal(truck2.zone_status, 'OUTSIDE');
  assert.equal(truck2.risk_status, 'NORMAL');
  assert.equal(truck2.recent_events.length, 0);
});

test('POST /api/webhooks/erp accepts payloads and loop guard prevents re-dispatch', async () => {
  const direct = await requestJson('/api/webhooks/erp', {
    method: 'POST',
    body: JSON.stringify({
      event_id: 'EVT-MANUAL',
      event_type: 'SPEED_VIOLATION',
      vehicle_id: 'TRUCK-001',
    }),
  });
  assert.equal(direct.status, 202);
  assert.equal(direct.body.simulated_erp_integration, true);

  const received = await requestJson('/api/webhooks/received');
  assert.equal(received.body.total, 1);

  // Confirm dispatching an already-dispatched payload is skipped by loop guard
  const loopRes = await webhookService.dispatchEvent({
    event_id: 'EVT-LOOP',
    _dispatched: true,
  });
  assert.equal(loopRes.skipped, true);

  // Confirm dispatching the same event_id twice is prevented
  const firstDispatch = await webhookService.dispatchEvent({
    event_id: 'EVT-DEDUP-1',
    event_type: 'ZONE_ENTER',
    severity: 'WARNING',
    vehicle_id: 'TRUCK-001',
    driver_name: 'Raghav Menon',
    zone_id: 'HZ-001',
    zone_name: 'Peenya Chemical Depot Corridor (Demo)',
    speed_kmh: 25,
    speed_limit_kmh: 30,
    distance_meters: 400,
    coordinates: { latitude: 12.982, longitude: 77.607 },
    timestamp: '2026-12-18T11:00:00Z',
    message: 'Test dispatch',
  });
  assert.equal(firstDispatch.delivered, true);

  const dupDispatch = await webhookService.dispatchEvent({
    event_id: 'EVT-DEDUP-1',
    event_type: 'ZONE_ENTER',
    severity: 'WARNING',
    vehicle_id: 'TRUCK-001',
    driver_name: 'Raghav Menon',
    zone_id: 'HZ-001',
    zone_name: 'Peenya Chemical Depot Corridor (Demo)',
    speed_kmh: 25,
    speed_limit_kmh: 30,
    distance_meters: 400,
    coordinates: { latitude: 12.982, longitude: 77.607 },
    timestamp: '2026-12-18T11:00:00Z',
    message: 'Test duplicate dispatch',
  });
  assert.equal(dupDispatch.skipped, true);
});

test('Simulation start, stop, and reset endpoints manage lifecycle cleanly', async () => {
  // Run demo first so events and webhooks exist
  await requestJson('/api/simulation/demo', { method: 'POST' });

  const beforeResetEvents = await requestJson('/api/events');
  assert.ok(beforeResetEvents.body.total > 0);

  // Reset clears events, webhooks, and returns vehicles to baseline step 0
  const reset = await requestJson('/api/simulation/reset', { method: 'POST' });
  assert.equal(reset.status, 200);
  assert.equal(reset.body.simulation.status, 'IDLE');
  assert.equal(reset.body.simulation.current_step, 0);

  const afterEvents = await requestJson('/api/events');
  const afterWebhooks = await requestJson('/api/webhooks/received');
  const afterVehicles = await requestJson('/api/vehicles');
  assert.equal(afterEvents.body.total, 0);
  assert.equal(afterWebhooks.body.total, 0);
  assert.equal(afterVehicles.body.overview.total_vehicles, 2);
  assert.equal(afterVehicles.body.overview.active_speeding_violations, 0);

  // Start and pause
  const start = await requestJson('/api/simulation/start', { method: 'POST' });
  assert.equal(start.status, 200);
  assert.equal(start.body.simulation.status, 'RUNNING');

  const stop = await requestJson('/api/simulation/stop', { method: 'POST' });
  assert.equal(stop.status, 200);
  assert.equal(stop.body.simulation.status, 'PAUSED');
});
