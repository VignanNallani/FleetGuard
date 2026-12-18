const express = require('express');
const eventService = require('../services/event.service');
const webhookService = require('../services/webhook.service');
const { getHazardZones } = require('../config/zones');

const router = express.Router();

router.get('/events', (req, res) => {
  const { vehicle_id, event_type, limit } = req.query;
  const parsedLimit = limit ? Number.parseInt(limit, 10) : undefined;
  const matching = eventService.getEvents({
    vehicle_id: typeof vehicle_id === 'string' && vehicle_id.trim() ? vehicle_id.trim() : undefined,
    event_type: typeof event_type === 'string' && event_type.trim() ? event_type.trim() : undefined,
  });
  const limited =
    Number.isFinite(parsedLimit) && parsedLimit > 0 ? matching.slice(0, parsedLimit) : matching;

  return res.status(200).json({
    total: matching.length,
    events: limited,
  });
});

router.get('/zones', (req, res) => {
  return res.status(200).json({
    zones: getHazardZones(),
  });
});

router.get('/webhooks/received', (req, res) => {
  const webhooks = webhookService.getReceivedWebhooks();
  return res.status(200).json({
    simulated_erp_integration: true,
    note: 'Local simulated enterprise ERP webhook sink for demonstration only.',
    total: webhooks.length,
    webhooks,
  });
});

router.post('/webhooks/erp', (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({
      error: 'ValidationError',
      message: 'Webhook payload must be a JSON object.',
    });
  }

  const receipt = webhookService.recordReceivedWebhook(req.body, req.headers);
  return res.status(202).json({
    status: 'accepted',
    simulated_erp_integration: true,
    webhook_id: receipt.webhook_id,
    received_at: receipt.received_at,
    event_id: receipt.event_id,
  });
});

module.exports = router;
