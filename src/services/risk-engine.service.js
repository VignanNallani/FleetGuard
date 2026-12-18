const { getHazardZones } = require('../config/zones');
const { haversineDistanceMeters } = require('../utils/geo');

const ZONE_STATES = {
  OUTSIDE: 'OUTSIDE',
  APPROACHING: 'APPROACHING',
  INSIDE: 'INSIDE',
  EXITED: 'EXITED',
};

const EVENT_TYPES = {
  ZONE_APPROACH: 'ZONE_APPROACH',
  ZONE_ENTER: 'ZONE_ENTER',
  SPEED_VIOLATION: 'SPEED_VIOLATION',
  ZONE_EXIT: 'ZONE_EXIT',
};

/**
 * Creates an isolated Risk Engine instance (helpful both for runtime singleton
 * and deterministic unit testing with custom zones).
 */
function createRiskEngine(zonesProvider = getHazardZones) {
  // Map<vehicle_id, Map<zone_id, { status, isSpeeding, lastDistanceMeters, lastEvaluatedAt }>>
  const vehicleZoneStates = new Map();

  function getVehicleZoneStateMap(vehicleId) {
    if (!vehicleZoneStates.has(vehicleId)) {
      vehicleZoneStates.set(vehicleId, new Map());
    }
    return vehicleZoneStates.get(vehicleId);
  }

  function evaluateTelemetry(telemetry) {
    const zones = typeof zonesProvider === 'function' ? zonesProvider() : zonesProvider;
    const perVehicleMap = getVehicleZoneStateMap(telemetry.vehicle_id);
    const generatedEvents = [];
    const zoneEvaluations = [];

    for (const zone of zones) {
      let state = perVehicleMap.get(zone.zone_id);
      if (!state) {
        state = {
          status: ZONE_STATES.OUTSIDE,
          isSpeeding: false,
          lastDistanceMeters: null,
          lastEvaluatedAt: null,
        };
        perVehicleMap.set(zone.zone_id, state);
      }

      const distanceMeters = haversineDistanceMeters(
        telemetry.latitude,
        telemetry.longitude,
        zone.center.latitude,
        zone.center.longitude
      );

      const radius = zone.radius_meters;
      const approachLimit = radius + zone.approach_threshold_meters;
      const hysteresis = zone.hysteresis_meters ?? 0;
      const prevStatus = state.status;
      let nextStatus = prevStatus;

      if (prevStatus === ZONE_STATES.OUTSIDE) {
        if (distanceMeters <= radius) {
          nextStatus = ZONE_STATES.INSIDE;
          generatedEvents.push(
            buildEvent(EVENT_TYPES.ZONE_ENTER, 'WARNING', telemetry, zone, distanceMeters,
              `${telemetry.vehicle_id} entered hazard zone "${zone.zone_name}" (speed limit ${zone.max_speed_kmh} km/h).`
            )
          );
        } else if (distanceMeters <= approachLimit) {
          nextStatus = ZONE_STATES.APPROACHING;
          generatedEvents.push(
            buildEvent(EVENT_TYPES.ZONE_APPROACH, 'WARNING', telemetry, zone, distanceMeters,
              `${telemetry.vehicle_id} is approaching hazard zone "${zone.zone_name}" (${Math.round(distanceMeters)} m from center).`
            )
          );
        } else {
          nextStatus = ZONE_STATES.OUTSIDE;
        }
      } else if (prevStatus === ZONE_STATES.APPROACHING) {
        if (distanceMeters <= radius) {
          nextStatus = ZONE_STATES.INSIDE;
          generatedEvents.push(
            buildEvent(EVENT_TYPES.ZONE_ENTER, 'WARNING', telemetry, zone, distanceMeters,
              `${telemetry.vehicle_id} entered hazard zone "${zone.zone_name}" (speed limit ${zone.max_speed_kmh} km/h).`
            )
          );
        } else if (distanceMeters > approachLimit + hysteresis) {
          // Left approach band without entering; hysteresis prevents jitter at the approach boundary.
          nextStatus = ZONE_STATES.OUTSIDE;
        } else {
          nextStatus = ZONE_STATES.APPROACHING;
        }
      } else if (prevStatus === ZONE_STATES.INSIDE) {
        if (distanceMeters > radius + hysteresis) {
          nextStatus = ZONE_STATES.EXITED;
          state.isSpeeding = false;
          generatedEvents.push(
            buildEvent(EVENT_TYPES.ZONE_EXIT, 'INFO', telemetry, zone, distanceMeters,
              `${telemetry.vehicle_id} exited hazard zone "${zone.zone_name}".`
            )
          );
        } else {
          nextStatus = ZONE_STATES.INSIDE;
        }
      } else if (prevStatus === ZONE_STATES.EXITED) {
        if (distanceMeters <= Math.max(0, radius - hysteresis)) {
          nextStatus = ZONE_STATES.INSIDE;
          generatedEvents.push(
            buildEvent(EVENT_TYPES.ZONE_ENTER, 'WARNING', telemetry, zone, distanceMeters,
              `${telemetry.vehicle_id} re-entered hazard zone "${zone.zone_name}" (speed limit ${zone.max_speed_kmh} km/h).`
            )
          );
        } else if (distanceMeters > approachLimit + hysteresis) {
          // Cleared the approach perimeter after exiting; ready for future journeys.
          nextStatus = ZONE_STATES.OUTSIDE;
        } else {
          // Remains EXITED while moving away through the approach band so exit does not trigger false ZONE_APPROACH.
          nextStatus = ZONE_STATES.EXITED;
        }
      }

      // Apply zone-specific speed limit ONLY when INSIDE the hazard zone.
      if (nextStatus === ZONE_STATES.INSIDE) {
        if (telemetry.speed_kmh > zone.max_speed_kmh) {
          if (!state.isSpeeding) {
            state.isSpeeding = true;
            generatedEvents.push(
              buildEvent(
                EVENT_TYPES.SPEED_VIOLATION,
                'CRITICAL',
                telemetry,
                zone,
                distanceMeters,
                `${telemetry.vehicle_id} exceeded speed limit in "${zone.zone_name}": ${telemetry.speed_kmh} km/h > ${zone.max_speed_kmh} km/h.`
              )
            );
          }
        } else {
          // Returned below or equal to limit; allows future legitimate speeding violations to fire.
          state.isSpeeding = false;
        }
      } else {
        state.isSpeeding = false;
      }

      state.status = nextStatus;
      state.lastDistanceMeters = distanceMeters;
      state.lastEvaluatedAt = telemetry.timestamp;

      zoneEvaluations.push({
        zone_id: zone.zone_id,
        zone_name: zone.zone_name,
        status: nextStatus,
        is_speeding: state.isSpeeding,
        max_speed_kmh: zone.max_speed_kmh,
        distance_meters: Math.round(distanceMeters),
      });
    }

    const activeEvaluation = selectPrimaryZoneEvaluation(zoneEvaluations);
    const anySpeeding = zoneEvaluations.some((z) => z.is_speeding);

    let riskStatus = 'NORMAL';
    if (anySpeeding) {
      riskStatus = 'CRITICAL';
    } else if (
      activeEvaluation.status === ZONE_STATES.APPROACHING ||
      activeEvaluation.status === ZONE_STATES.INSIDE
    ) {
      riskStatus = 'WARNING';
    }

    return {
      zone_status: activeEvaluation.status,
      current_zone_id:
        activeEvaluation.status === ZONE_STATES.INSIDE ? activeEvaluation.zone_id : null,
      current_zone_name:
        activeEvaluation.status === ZONE_STATES.INSIDE ? activeEvaluation.zone_name : null,
      nearest_zone_id: activeEvaluation.zone_id,
      nearest_zone_name: activeEvaluation.zone_name,
      distance_to_zone_meters: activeEvaluation.distance_meters,
      zone_speed_limit_kmh:
        activeEvaluation.status === ZONE_STATES.INSIDE ? activeEvaluation.max_speed_kmh : null,
      is_speeding: anySpeeding,
      risk_status: riskStatus,
      zone_evaluations: zoneEvaluations,
      generated_events: generatedEvents,
    };
  }

  function reset() {
    vehicleZoneStates.clear();
  }

  return {
    evaluateTelemetry,
    reset,
  };
}

function buildEvent(eventType, severity, telemetry, zone, distanceMeters, message) {
  return {
    event_type: eventType,
    severity,
    vehicle_id: telemetry.vehicle_id,
    driver_name: telemetry.driver_name,
    zone_id: zone.zone_id,
    zone_name: zone.zone_name,
    speed_kmh: telemetry.speed_kmh,
    speed_limit_kmh: zone.max_speed_kmh,
    distance_meters: distanceMeters,
    coordinates: {
      latitude: telemetry.latitude,
      longitude: telemetry.longitude,
    },
    timestamp: telemetry.timestamp,
    message,
  };
}

function selectPrimaryZoneEvaluation(evaluations) {
  if (!evaluations || evaluations.length === 0) {
    return {
      zone_id: null,
      zone_name: null,
      status: ZONE_STATES.OUTSIDE,
      is_speeding: false,
      max_speed_kmh: null,
      distance_meters: null,
    };
  }

  const priority = {
    [ZONE_STATES.INSIDE]: 4,
    [ZONE_STATES.APPROACHING]: 3,
    [ZONE_STATES.EXITED]: 2,
    [ZONE_STATES.OUTSIDE]: 1,
  };

  return [...evaluations].sort((a, b) => {
    const pDiff = (priority[b.status] || 0) - (priority[a.status] || 0);
    if (pDiff !== 0) return pDiff;
    return a.distance_meters - b.distance_meters;
  })[0];
}

const defaultRiskEngine = createRiskEngine();

module.exports = {
  ZONE_STATES,
  EVENT_TYPES,
  createRiskEngine,
  evaluateTelemetry: (telemetry) => defaultRiskEngine.evaluateTelemetry(telemetry),
  resetRiskEngine: () => defaultRiskEngine.reset(),
};
