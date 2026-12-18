const express = require('express');
const telemetryService = require('../services/telemetry.service');

const router = express.Router();

router.post('/telemetry', async (req, res) => {
  try {
    const result = await telemetryService.processTelemetry(req.body);
    return res.status(200).json({
      status: 'processed',
      vehicle: result.vehicle,
      events_generated: result.events,
    });
  } catch (err) {
    if (err.statusCode === 400) {
      return res.status(400).json({
        error: 'ValidationError',
        message: err.message,
        details: err.details,
      });
    }
    return res.status(500).json({
      error: 'InternalServerError',
      message: 'Failed to process telemetry payload.',
    });
  }
});

router.get('/vehicles', (req, res) => {
  const vehicles = telemetryService.getVehicles();
  const overview = telemetryService.getOverviewMetrics();
  return res.status(200).json({
    overview,
    vehicles,
  });
});

module.exports = router;
