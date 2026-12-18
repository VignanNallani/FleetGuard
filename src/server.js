const http = require('http');
const { createApp } = require('./app');
const simulationService = require('./services/simulation.service');

const PORT = Number.parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '127.0.0.1';

async function startServer() {
  const app = createApp();
  const server = http.createServer(app);

  await new Promise((resolve) => {
    server.listen(PORT, HOST, () => {
      const address = server.address();
      const boundPort = typeof address === 'object' && address ? address.port : PORT;
      const baseUrl = `http://${HOST}:${boundPort}`;
      app.setWebhookBaseUrl(baseUrl);
      console.log(`FleetGuard Journey Risk Monitor running at ${baseUrl}`);
      console.log('Notice: Simulated GPS telemetry & local ERP webhook demo only.');
      resolve();
    });
  });

  await simulationService.initializeSimulation();
  return { app, server };
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start FleetGuard server:', err);
    process.exit(1);
  });
}

module.exports = {
  startServer,
};
