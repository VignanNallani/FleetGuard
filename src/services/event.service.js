/**
 * In-memory Safety Event Store.
 * Stores generated journey risk events and tracks simulated ERP webhook delivery status.
 */

let eventSequence = 0;
const events = [];

function nextEventId() {
  eventSequence += 1;
  return `EVT-${String(eventSequence).padStart(4, '0')}`;
}

function createEvent(eventInput) {
  const event = {
    event_id: nextEventId(),
    event_type: eventInput.event_type,
    severity: eventInput.severity,
    vehicle_id: eventInput.vehicle_id,
    driver_name: eventInput.driver_name,
    zone_id: eventInput.zone_id,
    zone_name: eventInput.zone_name,
    speed_kmh: eventInput.speed_kmh,
    speed_limit_kmh: eventInput.speed_limit_kmh ?? null,
    distance_meters: Math.round(eventInput.distance_meters ?? 0),
    coordinates: { ...eventInput.coordinates },
    timestamp: eventInput.timestamp,
    message: eventInput.message,
    created_at: new Date().toISOString(),
    webhook_status: 'PENDING',
    webhook_http_status: null,
    webhook_delivered_at: null,
    webhook_target: 'POST /api/webhooks/erp (Simulated ERP)',
    webhook_error: null,
  };

  events.unshift(event);
  return { ...event, coordinates: { ...event.coordinates } };
}

function updateWebhookStatus(eventId, statusPatch) {
  const target = events.find((evt) => evt.event_id === eventId);
  if (!target) {
    return null;
  }

  Object.assign(target, statusPatch);
  return { ...target, coordinates: { ...target.coordinates } };
}

function getEvents(filters = {}) {
  let result = events;

  if (filters.vehicle_id) {
    result = result.filter((evt) => evt.vehicle_id === filters.vehicle_id);
  }
  if (filters.event_type) {
    result = result.filter((evt) => evt.event_type === filters.event_type);
  }
  if (typeof filters.limit === 'number' && filters.limit > 0) {
    result = result.slice(0, filters.limit);
  }

  return result.map((evt) => ({
    ...evt,
    coordinates: { ...evt.coordinates },
  }));
}

function getEventCount() {
  return events.length;
}

function clearEvents() {
  events.length = 0;
  eventSequence = 0;
}

module.exports = {
  createEvent,
  updateWebhookStatus,
  getEvents,
  getEventCount,
  clearEvents,
};
