/**
 * Simulated External Enterprise Webhook Service.
 *
 * Clearly labeled as a local simulated ERP integration endpoint for demonstration.
 * Includes explicit loop-prevention guards so received webhooks never re-trigger
 * telemetry processing or outbound forwarding.
 */

const eventService = require('./event.service');

let webhookSequence = 0;
let deliverySequence = 0;
let targetBaseUrl = null;
const receivedWebhooks = [];
const dispatchedEventIds = new Set();

function setTargetBaseUrl(baseUrl) {
  targetBaseUrl = baseUrl ? baseUrl.replace(/\/+$/, '') : null;
}

function getTargetBaseUrl() {
  return targetBaseUrl;
}

function nextDeliveryId() {
  deliverySequence += 1;
  return `DLV-${String(deliverySequence).padStart(4, '0')}`;
}

function nextWebhookReceiptId() {
  webhookSequence += 1;
  return `WHK-${String(webhookSequence).padStart(4, '0')}`;
}

/**
 * Dispatches a safety event to the simulated external ERP endpoint.
 * Loop prevention: refuses to dispatch payloads already marked as dispatched/forwarded.
 */
async function dispatchEvent(event) {
  if (!event || event._dispatched === true || event.simulated_erp_forwarded === true) {
    return { skipped: true, reason: 'Loop prevention guard triggered.' };
  }

  if (event.event_id && dispatchedEventIds.has(event.event_id)) {
    return { skipped: true, reason: 'Duplicate dispatch prevented for event_id.' };
  }

  if (!targetBaseUrl) {
    eventService.updateWebhookStatus(event.event_id, {
      webhook_status: 'SKIPPED',
      webhook_error: 'HTTP server base URL is not bound.',
    });
    return { skipped: true, reason: 'No targetBaseUrl configured.' };
  }

  if (event.event_id) {
    dispatchedEventIds.add(event.event_id);
  }

  const endpointUrl = `${targetBaseUrl}/api/webhooks/erp`;
  const payload = {
    webhook_delivery_id: nextDeliveryId(),
    simulated_erp_integration: true,
    integration_note: 'Simulated local ERP webhook integration — not an actual ERP system.',
    event_id: event.event_id,
    event_type: event.event_type,
    severity: event.severity,
    vehicle_id: event.vehicle_id,
    driver_name: event.driver_name,
    zone_id: event.zone_id,
    zone_name: event.zone_name,
    speed_kmh: event.speed_kmh,
    speed_limit_kmh: event.speed_limit_kmh,
    distance_meters: event.distance_meters,
    coordinates: { ...event.coordinates },
    timestamp: event.timestamp,
    message: event.message,
    dispatched_at: new Date().toISOString(),
    _dispatched: true,
  };

  try {
    const response = await fetch(endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-FleetGuard-Webhook-Source': 'fleetguard-event-dispatcher',
        'X-FleetGuard-Loop-Guard': '1',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(2500),
    });

    if (!response.ok) {
      eventService.updateWebhookStatus(event.event_id, {
        webhook_status: 'FAILED',
        webhook_http_status: response.status,
        webhook_error: `HTTP ${response.status}`,
      });
      return { delivered: false, status: response.status };
    }

    const deliveredAt = new Date().toISOString();
    eventService.updateWebhookStatus(event.event_id, {
      webhook_status: 'DELIVERED',
      webhook_http_status: response.status,
      webhook_delivered_at: deliveredAt,
      webhook_error: null,
    });

    return { delivered: true, status: response.status, delivered_at: deliveredAt };
  } catch (err) {
    eventService.updateWebhookStatus(event.event_id, {
      webhook_status: 'FAILED',
      webhook_http_status: null,
      webhook_error: err.message,
    });
    return { delivered: false, error: err.message };
  }
}

/**
 * Records a webhook received by POST /api/webhooks/erp.
 * Never triggers telemetry ingestion or outbound dispatch (loop-safe sink).
 */
function recordReceivedWebhook(payload, headers = {}) {
  const receipt = {
    webhook_id: nextWebhookReceiptId(),
    received_at: new Date().toISOString(),
    simulated_erp_integration: true,
    integration_label: 'Simulated External ERP Endpoint (Local Sink)',
    loop_guard_verified: headers['x-fleetguard-loop-guard'] === '1' || Boolean(payload?._dispatched),
    event_id: payload?.event_id ?? null,
    event_type: payload?.event_type ?? 'EXTERNAL_WEBHOOK',
    severity: payload?.severity ?? 'INFO',
    vehicle_id: payload?.vehicle_id ?? null,
    payload: payload && typeof payload === 'object' ? { ...payload } : payload,
  };

  receivedWebhooks.unshift(receipt);
  return { ...receipt };
}

function getReceivedWebhooks() {
  return receivedWebhooks.map((item) => ({
    ...item,
    payload:
      item.payload && typeof item.payload === 'object'
        ? { ...item.payload }
        : item.payload,
  }));
}

function clearWebhooks() {
  receivedWebhooks.length = 0;
  dispatchedEventIds.clear();
  webhookSequence = 0;
  deliverySequence = 0;
}

module.exports = {
  setTargetBaseUrl,
  getTargetBaseUrl,
  dispatchEvent,
  recordReceivedWebhook,
  getReceivedWebhooks,
  clearWebhooks,
};
