const express = require('express');
const simulationService = require('../services/simulation.service');

const router = express.Router();

router.get('/simulation/status', (req, res) => {
  return res.status(200).json(simulationService.getSimulationStatus());
});

router.post('/simulation/start', async (req, res) => {
  try {
    const state = await simulationService.startSimulation();
    return res.status(200).json({
      message: 'Simulation started.',
      simulation: state,
    });
  } catch (err) {
    return res.status(500).json({
      error: 'SimulationError',
      message: err.message,
    });
  }
});

router.post('/simulation/stop', (req, res) => {
  const state = simulationService.stopSimulation();
  return res.status(200).json({
    message: 'Simulation paused.',
    simulation: state,
  });
});

router.post('/simulation/reset', async (req, res) => {
  try {
    const state = await simulationService.resetSimulation();
    return res.status(200).json({
      message: 'Simulation reset to initial baseline.',
      simulation: state,
    });
  } catch (err) {
    return res.status(500).json({
      error: 'SimulationError',
      message: err.message,
    });
  }
});

router.post('/simulation/demo', async (req, res) => {
  try {
    const summary = await simulationService.runDemoScenario();
    return res.status(200).json({
      message: 'Complete deterministic demonstration scenario executed.',
      ...summary,
    });
  } catch (err) {
    return res.status(500).json({
      error: 'SimulationError',
      message: err.message,
    });
  }
});

module.exports = router;
