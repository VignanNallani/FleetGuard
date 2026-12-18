/**
 * Fictional Hazard Zone Configuration (Bengaluru Logistics Corridor Demo).
 *
 * IMPORTANT: Coordinates represent a clearly documented fictional demonstration
 * hazard zone near Bengaluru for educational journey risk monitoring.
 * No live Sensel hardware or production map feeds are connected.
 */

const HAZARD_ZONES = [
  {
    zone_id: 'HZ-001',
    zone_name: 'Peenya Chemical Depot Corridor (Demo)',
    description:
      'Simulated hazardous cargo restricted zone with elevated pedestrian and depot density.',
    center: {
      latitude: 12.985,
      longitude: 77.61,
    },
    radius_meters: 600,
    approach_threshold_meters: 500, // Triggers APPROACHING within 500 m outside the 600 m boundary (<= 1100 m from center)
    hysteresis_meters: 40, // Minimum boundary buffer to suppress GPS jitter flapping
    max_speed_kmh: 30,
  },
];

function getHazardZones() {
  return HAZARD_ZONES.map((zone) => ({
    ...zone,
    center: { ...zone.center },
  }));
}

module.exports = {
  HAZARD_ZONES,
  getHazardZones,
};
