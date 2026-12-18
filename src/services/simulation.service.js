const telemetryService = require('./telemetry.service');

const TICK_INTERVAL_MS = 1200;

const SIMULATED_ROUTES = [
  {
    vehicle_id: 'TRUCK-001',
    driver_name: 'Raghav Menon',
    cargo_type: 'Industrial Solvents (Class 3)',
    route_name: 'SW-NE Chemical Transit Corridor',
    waypoints: [
      { latitude: 12.973, longitude: 77.598, speed_kmh: 46, phase: 'Outside zone (corridor start)' },
      { latitude: 12.976, longitude: 77.601, speed_kmh: 48, phase: 'Outside zone (cruising)' },
      { latitude: 12.979, longitude: 77.604, speed_kmh: 44, phase: 'Approaching hazard zone perimeter' },
      { latitude: 12.9805, longitude: 77.6055, speed_kmh: 36, phase: 'Decelerating near zone entry' },
      { latitude: 12.982, longitude: 77.607, speed_kmh: 26, phase: 'Entered hazard zone (compliant)' },
      { latitude: 12.9835, longitude: 77.6085, speed_kmh: 28, phase: 'Inside hazard zone (compliant)' },
      { latitude: 12.985, longitude: 77.61, speed_kmh: 48, phase: 'Speeding violation inside zone' },
      { latitude: 12.9865, longitude: 77.6115, speed_kmh: 52, phase: 'Sustained speeding (deduplicated)' },
      { latitude: 12.988, longitude: 77.613, speed_kmh: 24, phase: 'Returned below speed limit' },
      { latitude: 12.9895, longitude: 77.6145, speed_kmh: 40, phase: 'Exited hazard zone' },
      { latitude: 12.991, longitude: 77.616, speed_kmh: 50, phase: 'Clearing exit perimeter' },
      { latitude: 12.994, longitude: 77.619, speed_kmh: 54, phase: 'Outside zone (resuming highway speed)' },
      { latitude: 12.997, longitude: 77.622, speed_kmh: 55, phase: 'Outside zone (corridor complete)' },
    ],
  },
  {
    vehicle_id: 'TRUCK-002',
    driver_name: 'Ananya Rao',
    cargo_type: 'Compressed Gases (Class 2)',
    route_name: 'Eastern Safe Bypass Route',
    waypoints: [
      { latitude: 12.971, longitude: 77.629, speed_kmh: 46, phase: 'Safe bypass start' },
      { latitude: 12.9735, longitude: 77.6295, speed_kmh: 48, phase: 'Safe bypass cruising' },
      { latitude: 12.976, longitude: 77.63, speed_kmh: 50, phase: 'Safe bypass cruising' },
      { latitude: 12.9785, longitude: 77.6305, speed_kmh: 49, phase: 'Safe bypass cruising' },
      { latitude: 12.981, longitude: 77.631, speed_kmh: 47, phase: 'Safe bypass cruising' },
      { latitude: 12.9835, longitude: 77.6315, speed_kmh: 48, phase: 'Safe bypass cruising' },
      { latitude: 12.986, longitude: 77.632, speed_kmh: 51, phase: 'Safe bypass cruising' },
      { latitude: 12.9885, longitude: 77.6325, speed_kmh: 50, phase: 'Safe bypass cruising' },
      { latitude: 12.991, longitude: 77.633, speed_kmh: 48, phase: 'Safe bypass cruising' },
      { latitude: 12.9935, longitude: 77.6335, speed_kmh: 49, phase: 'Safe bypass cruising' },
      { latitude: 12.996, longitude: 77.634, speed_kmh: 52, phase: 'Safe bypass cruising' },
      { latitude: 12.9985, longitude: 77.6345, speed_kmh: 50, phase: 'Safe bypass cruising' },
      { latitude: 13.001, longitude: 77.635, speed_kmh: 48, phase: 'Safe bypass complete' },
    ],
  },
];

const TOTAL_STEPS = SIMULATED_ROUTES[0].waypoints.length;

let timerId = null;
let status = 'IDLE'; // IDLE | RUNNING | PAUSED | COMPLETED
let currentStep = 0;
let activeTickPromise = null;
let simulationEpoch = 0;

function buildTelemetryForStep(stepIndex, timestampIso) {
  return SIMULATED_ROUTES.map((route) => {
    const clampedIndex = Math.min(Math.max(stepIndex, 0), route.waypoints.length - 1);
    const wp = route.waypoints[clampedIndex];
    return {
      vehicle_id: route.vehicle_id,
      driver_name: route.driver_name,
      latitude: wp.latitude,
      longitude: wp.longitude,
      speed_kmh: wp.speed_kmh,
      timestamp: timestampIso,
    };
  });
}

async function applyStep(stepIndex, timestampIso = new Date().toISOString()) {
  const payloads = buildTelemetryForStep(stepIndex, timestampIso);
  const results = [];
  for (const payload of payloads) {
    const result = await telemetryService.processTelemetry(payload);
    results.push(result);
  }
  currentStep = stepIndex;
  return results;
}

function clearTimer() {
  if (timerId) {
    clearInterval(timerId);
    timerId = null;
  }
}

async function waitForActiveTick() {
  if (activeTickPromise) {
    try {
      await activeTickPromise;
    } catch {
      // Ignore errors from superseded tick
    }
  }
}

async function initializeSimulation() {
  simulationEpoch += 1;
  clearTimer();
  await waitForActiveTick();
  telemetryService.resetTelemetryState();
  status = 'IDLE';
  currentStep = 0;
  await applyStep(0, new Date().toISOString());
}

async function stepForward() {
  if (activeTickPromise) {
    return null;
  }
  const epoch = simulationEpoch;
  activeTickPromise = (async () => {
    const nextStep = currentStep + 1;
    if (nextStep >= TOTAL_STEPS) {
      clearTimer();
      status = 'COMPLETED';
      return { completed: true, step: currentStep };
    }
    if (epoch !== simulationEpoch) {
      return null;
    }
    const results = await applyStep(nextStep, new Date().toISOString());
    if (epoch !== simulationEpoch) {
      return null;
    }
    if (nextStep === TOTAL_STEPS - 1) {
      clearTimer();
      status = 'COMPLETED';
    }
    return { completed: status === 'COMPLETED', step: nextStep, results };
  })();

  try {
    return await activeTickPromise;
  } finally {
    activeTickPromise = null;
  }
}

async function startSimulation() {
  if (status === 'RUNNING') {
    return getSimulationStatus();
  }

  if (status === 'COMPLETED' || currentStep >= TOTAL_STEPS - 1) {
    await initializeSimulation();
  } else if (telemetryService.getVehicles().length === 0) {
    await initializeSimulation();
  }

  status = 'RUNNING';
  clearTimer();
  timerId = setInterval(() => {
    stepForward().catch((err) => {
      console.error('Simulation tick error:', err);
    });
  }, TICK_INTERVAL_MS);

  return getSimulationStatus();
}

function stopSimulation() {
  clearTimer();
  if (status === 'RUNNING') {
    status = 'PAUSED';
  }
  return getSimulationStatus();
}

async function resetSimulation() {
  await initializeSimulation();
  return getSimulationStatus();
}

/**
 * Executes the full deterministic demonstration scenario from step 0 through completion,
 * processing every waypoint through the standard telemetry ingestion pipeline.
 */
async function runDemoScenario() {
  simulationEpoch += 1;
  clearTimer();
  await waitForActiveTick();
  telemetryService.resetTelemetryState();
  status = 'RUNNING';
  currentStep = 0;

  const baseMs = Date.now() - TOTAL_STEPS * 10000;
  const stepSummaries = [];

  for (let i = 0; i < TOTAL_STEPS; i += 1) {
    const stepTimestamp = new Date(baseMs + i * 10000).toISOString();
    const results = await applyStep(i, stepTimestamp);
    const truck1 = results.find((r) => r.vehicle.vehicle_id === 'TRUCK-001');
    stepSummaries.push({
      step: i,
      phase: SIMULATED_ROUTES[0].waypoints[i].phase,
      truck1_zone_status: truck1?.vehicle.zone_status,
      truck1_risk_status: truck1?.vehicle.risk_status,
      truck1_speed_kmh: truck1?.vehicle.speed_kmh,
      events_generated: results.flatMap((r) => r.events.map((e) => e.event_type)),
    });
  }

  status = 'COMPLETED';
  return {
    simulation: getSimulationStatus(),
    steps_executed: TOTAL_STEPS,
    step_summaries: stepSummaries,
  };
}

function getSimulationStatus() {
  return {
    status,
    current_step: currentStep,
    total_steps: TOTAL_STEPS,
    tick_interval_ms: TICK_INTERVAL_MS,
    current_phase: SIMULATED_ROUTES[0].waypoints[currentStep]?.phase ?? '',
    routes: SIMULATED_ROUTES.map((route) => ({
      vehicle_id: route.vehicle_id,
      driver_name: route.driver_name,
      cargo_type: route.cargo_type,
      route_name: route.route_name,
      waypoints: route.waypoints.map((wp) => ({
        latitude: wp.latitude,
        longitude: wp.longitude,
        speed_kmh: wp.speed_kmh,
      })),
    })),
  };
}

module.exports = {
  SIMULATED_ROUTES,
  initializeSimulation,
  startSimulation,
  stopSimulation,
  resetSimulation,
  runDemoScenario,
  stepForward,
  getSimulationStatus,
};
