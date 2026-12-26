import 'dotenv/config';
import http from 'http';
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from './db/pool.js';
import { connectRedis, redis } from './db/redis.js';
import { authRouter } from './routes/auth.js';
import { teamsRouter } from './routes/teams.js';
import { playersRouter } from './routes/players.js';
import { liveRouter } from './demo/live.js';
import { demoRouter } from './routes/demo.js';
import { matchesRouter } from './routes/matches.js';
import { adminRouter } from './routes/admin.js';
import { predictionsRouter } from './routes/predictions.js';
import { chatRouter } from './routes/chat.js';
import { aiRouter } from './routes/ai.js';
import { initWebSocket } from './realtime/ws.js';
import { demoSim, loadDemoTeamsFromPool } from './demo/ballSimulator.js';

const PORT = Number(process.env.PORT) || 4000;

export const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    const pong = await redis.ping();
    res.json({
      status: 'ok',
      service: 'krikbuzz-live-api',
      postgres: 'connected',
      redis: pong === 'PONG' ? 'connected' : pong,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Health check failed:', err.message);
    res.status(503).json({
      status: 'error',
      error: 'Database or cache check failed',
    });
  }
});

app.use('/api/auth', authRouter);
app.use('/api/teams', teamsRouter);
app.use('/api/players', playersRouter);
app.use('/api/matches/demo', liveRouter); // must stay before demoRouter
app.use('/api/matches/demo', demoRouter);
app.use('/api/matches', matchesRouter);
app.use('/api/matches', predictionsRouter);
app.use('/api/matches', chatRouter);
app.use('/api/matches', aiRouter);
app.use('/api/admin', adminRouter);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDist = path.resolve(__dirname, '../../frontend/dist');

if (fs.existsSync(frontendDist)) {
  console.log(`Serving frontend from ${frontendDist}`);
  app.use(express.static(frontendDist));
  app.use((req, res, next) => {
    if (
      req.method === 'GET' &&
      req.path !== '/api' &&
      !req.path.startsWith('/api/') &&
      !req.path.startsWith('/ws')
    ) {
      return res.sendFile(path.join(frontendDist, 'index.html'));
    }
    next();
  });
} else {
  console.warn(`frontend/dist not found at ${frontendDist} — API-only mode`);
}

// 404 fallback
app.use((_req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// Global error handler
app.use((err, _req, res, _next) => {
  console.error('Unhandled error:', err);
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error',
  });
});

export const server = http.createServer(app);

function shutdown() {
  demoSim.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

async function start() {
  try {
    await pool.query('SELECT 1');
    console.log('PostgreSQL (Neon) connected');

    await connectRedis();
    console.log('Redis (Upstash) connected');

    await initWebSocket(server);

    const demoTeams = await loadDemoTeamsFromPool(pool);
    demoSim.setTeams(demoTeams);
    demoSim.start();
    console.log('Demo ball simulator started (id: demo, interval: 2500ms)');

    server.listen(PORT, '0.0.0.0', () => {
      console.log(`Krikbuzz Live listening on http://0.0.0.0:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  }
}

start();