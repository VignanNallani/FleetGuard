const path = require('path');
const express = require('express');
const telemetryRoutes = require('./routes/telemetry.routes');
const simulationRoutes = require('./routes/simulation.routes');
const eventsRoutes = require('./routes/events.routes');
const webhookService = require('./services/webhook.service');

function createApp() {
  const app = express();

  app.use(express.json({ limit: '256kb' }));

  // Handle malformed JSON cleanly instead of returning HTML stack traces
  app.use((err, req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({
        error: 'InvalidJSON',
        message: 'Malformed JSON request body.',
      });
    }
    return next(err);
  });

  app.get('/api/health', (req, res) => {
    return res.status(200).json({
      status: 'ok',
      service: 'FleetGuard Journey Risk Monitoring Prototype',
      disclaimer:
        'Independent educational prototype using simulated GPS telemetry. Not connected to Sensel hardware or production systems.',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', telemetryRoutes);
  app.use('/api', simulationRoutes);
  app.use('/api', eventsRoutes);

  app.use('/api', (req, res) => {
    return res.status(404).json({
      error: 'NotFound',
      message: `API route ${req.method} ${req.originalUrl} not found.`,
    });
  });

  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir));

  app.setWebhookBaseUrl = (baseUrl) => {
    webhookService.setTargetBaseUrl(baseUrl);
  };

  return app;
}

module.exports = {
  createApp,
};
