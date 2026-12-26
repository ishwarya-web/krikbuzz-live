// backend/src/routes/demo.js
import { Router } from 'express';
import { demoSim, DEMO_MATCH_ID } from '../demo/ballSimulator.js';

export const demoRouter = Router();

demoRouter.get('/', (_req, res) => {
  res.json(demoSim.getDetail());
});

demoRouter.get('/deliveries', (req, res) => {
  const sinceSeqRaw = req.query.sinceSeq ?? '0';
  if (!/^\d+$/.test(String(sinceSeqRaw))) {
    return res.status(400).json({ error: 'sinceSeq must be a non-negative integer' });
  }

  const limit = Number(req.query.limit ?? '50');
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    return res.status(400).json({ error: 'limit must be an integer between 1 and 200' });
  }

  let overFilter;
  if (req.query.over !== undefined) {
    if (!/^\d+$/.test(String(req.query.over))) {
      return res.status(400).json({ error: 'over must be a non-negative integer' });
    }
    overFilter = req.query.over;
  }

  const deliveries = demoSim.getDeliveries(sinceSeqRaw, limit, overFilter);
  res.json({
    match_id: DEMO_MATCH_ID,
    last_seq: demoSim.match.last_seq,
    count: deliveries.length,
    deliveries,
  });
});

demoRouter.get('/lineups', (_req, res) => {
  res.json(demoSim.getLineups());
});

demoRouter.get('/scorecard', (_req, res) => {
  res.json(demoSim.getScorecard());
});

demoRouter.get('/field-maps', (_req, res) => {
  res.json({
    match_id: DEMO_MATCH_ID,
    current_innings: demoSim.currentInningsNumber,
    field_maps: [],
  });
});

demoRouter.get('/chat', (_req, res) => {
  res.json({ messages: [] });
});

demoRouter.get('/qa', (_req, res) => {
  res.json({ interactions: [] });
});

demoRouter.get('/predictions/summary', (_req, res) => {
  const inn = demoSim.getDetail().innings.at(-1);
  const nextOver = Math.floor((inn?.legal_balls || 0) / 6) + 1;
  res.json({
    over_number: nextOver,
    total_predictions: 0,
    avg_predicted_runs: null,
    wicket_pct: 0,
  });
});

demoRouter.get('/predictions/me', (_req, res) => {
  res.json({ total_points: 0, predictions: [] });
});

demoRouter.get('/leaderboard', (_req, res) => {
  res.json({ leaderboard: [] });
});

// Block writes so they never fall through to BIGINT-backed PostgreSQL routers
demoRouter.post('/predictions', (_req, res) => {
  res.status(400).json({ error: 'Predictions are disabled on the looping demo match.' });
});

demoRouter.post('/chat', (_req, res) => {
  res.status(400).json({ error: 'Chat is disabled on the looping demo match.' });
});

demoRouter.post('/ask', (_req, res) => {
  res.status(400).json({ error: 'AI Q&A is disabled on the looping demo match.' });
});