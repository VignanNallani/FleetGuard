const { validateTelemetryPayload } = require('../utils/validation');
const riskEngineService = require('./risk-engine.service');
const eventService = require('./event.service');
const webhookService = require('./webhook.service');

/**
 * In-memory latest vehicle telemetry & operational state store.
 */
const vehicles = new Map();

const MAX_TRAIL_POINTS = 40;

async function processTelemetry(rawPayload) {
  const validation = validateTelemetryPayload(rawPayload);
  if (!validation.valid) {
    const err = new Error('Invalid telemetry payload.');
    err.statusCode = 400;
    err.details = validation.errors;
    throw err;
  }

  const telemetry = validation.data;
  const evaluation = riskEngineService.evaluateTelemetry(telemetry);

  const savedEvents = [];
  for (const evt of evaluation.generated_events) {
    const created = eventService.createEvent(evt);
    await webhookService.dispatchEvent(created);
    const updatedEvent =
      eventService.getEvents({ vehicle_id: telemetry.vehicle_id }).find(
        (item) => item.event_id === created.event_id
      ) || created;
    savedEvents.push(updatedEvent);
  }

  const existing = vehicles.get(telemetry.vehicle_id);
  const trail = existing ? [...existing.trail] : [];
  trail.push({
    latitude: telemetry.latitude,
    longitude: telemetry.longitude,
    speed_kmh: telemetry.speed_kmh,
    risk_status: evaluation.risk_status,
    timestamp: telemetry.timestamp,
  });
  if (trail.length > MAX_TRAIL_POINTS) {
    trail.shift();
  }

  const recentEvents = eventService.getEvents({
    vehicle_id: telemetry.vehicle_id,
    limit: 10,
  });

  const vehicleRecord = {
    vehicle_id: telemetry.vehicle_id,
    driver_name: telemetry.driver_name,
    latitude: telemetry.latitude,
    longitude: telemetry.longitude,
    speed_kmh: telemetry.speed_kmh,
    last_update: telemetry.timestamp,
    zone_status: evaluation.zone_status,
    current_zone_id: evaluation.current_zone_id,
    current_zone_name: evaluation.current_zone_name,
    nearest_zone_id: evaluation.nearest_zone_id,
    nearest_zone_name: evaluation.nearest_zone_name,
    distance_to_zone_meters: evaluation.distance_to_zone_meters,
    zone_speed_limit_kmh: evaluation.zone_speed_limit_kmh,
    is_speeding: evaluation.is_speeding,
    risk_status: evaluation.risk_status,
    recent_events: recentEvents,
    trail,
  };

  vehicles.set(telemetry.vehicle_id, vehicleRecord);

  return {
    vehicle: cloneVehicle(vehicleRecord),
    events: savedEvents,
  };
}

function cloneVehicle(v) {
  return {
    ...v,
    recent_events: v.recent_events.map((e) => ({
      ...e,
      coordinates: { ...e.coordinates },
    })),
    trail: v.trail.map((pt) => ({ ...pt })),
  };
}

function getVehicles() {
  // Refresh recent_events from eventService so webhook delivery updates stay reflected
  const result = [];
  for (const v of vehicles.values()) {
    const freshRecent = eventService.getEvents({
      vehicle_id: v.vehicle_id,
      limit: 10,
    });
    result.push(
      cloneVehicle({
        ...v,
        recent_events: freshRecent,
      })
    );
  }
  return result.sort((a, b) => a.vehicle_id.localeCompare(b.vehicle_id));
}

function getOverviewMetrics() {
  const list = Array.from(vehicles.values());
  return {
    total_vehicles: list.length,
    moving_vehicles: list.filter((v) => v.speed_kmh > 0).length,
    approaching_hazard_zones: list.filter((v) => v.zone_status === 'APPROACHING').length,
    inside_hazard_zones: list.filter((v) => v.zone_status === 'INSIDE').length,
    active_speeding_violations: list.filter((v) => v.is_speeding).length,
    total_safety_events: eventService.getEventCount(),
  };
}

function resetTelemetryState() {
  vehicles.clear();
  riskEngineService.resetRiskEngine();
  eventService.clearEvents();
  webhookService.clearWebhooks();
}

module.exports = {
  processTelemetry,
  getVehicles,
  getOverviewMetrics,
  resetTelemetryState,
};
