import { WebSocketServer } from 'ws';
import { pool } from '../db/pool.js';
import { redis } from '../db/redis.js';
import { DEMO_MATCH_ID, demoSim } from '../demo/ballSimulator.js';
import { initLive, recordBall, ballsSince } from '../demo/live.js';

const rooms = new Map();
let subscriber = null;
let subscriberReady = false;
let wss = null;

function isValidId(raw) {
  const s = String(raw ?? '');
  return s === DEMO_MATCH_ID || /^\d+$/.test(s);
}

function sendJson(ws, payload) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function addToRoom(ws, matchId) {
  const key = String(matchId);
  if (!rooms.has(key)) {
    rooms.set(key, new Set());
  }
  rooms.get(key).add(ws);
  ws.subscriptions.add(key);
}

function removeFromRoom(ws, matchId) {
  const key = String(matchId);
  const set = rooms.get(key);
  if (set) {
    set.delete(ws);
    if (set.size === 0) {
      rooms.delete(key);
    }
  }
  ws.subscriptions.delete(key);
}

function cleanupSocket(ws) {
  for (const matchId of ws.subscriptions) {
    const set = rooms.get(matchId);
    if (set) {
      set.delete(ws);
      if (set.size === 0) {
        rooms.delete(matchId);
      }
    }
  }
  ws.subscriptions.clear();
}

export function broadcastToRoom(matchId, payload) {
  const set = rooms.get(String(matchId));
  if (!set || set.size === 0) return;

  // admin-scored matches publish 'delivery'; clients get 'ball' with an integer seq
  const msg = payload.type === 'delivery'
    ? { ...payload.delivery, ...payload, type: 'ball', seq: Number(payload.delivery.seq) }
    : payload;
  const serialized = JSON.stringify(msg);
  for (const client of set) {
    if (client.buffer) client.buffer.push(msg); // replay in progress
    else if (client.readyState === client.OPEN) client.send(serialized);
  }
}

export async function publishMatchEvent(matchId, event) {
  const key = String(matchId);
  const payload = {
    ...event,
    match_id: key,
    ts: new Date().toISOString(),
  };

  if (subscriberReady && redis.isOpen) {
    try {
      await redis.publish(`match:${key}:events`, JSON.stringify(payload));
      return payload;
    } catch (err) {
      console.error('Redis publish failed, broadcasting locally:', err.message);
    }
  }

  broadcastToRoom(key, payload);
  return payload;
}

export async function cacheMatchSnapshot(matchId, snapshot) {
  if (!redis.isOpen) return;
  try {
    await redis.set(`match:${matchId}:snapshot`, JSON.stringify(snapshot), {
      EX: 60 * 60 * 24,
    });
  } catch (err) {
    console.error('Redis snapshot cache failed:', err.message);
  }
}

async function joinWithReplay(ws, matchId, since) {
  ws.buffer = [];
  addToRoom(ws, matchId);
  let last = since === null ? 0 : Number(since);
  try {
    if (since !== null) {
      let balls;
      if (matchId === DEMO_MATCH_ID) balls = await ballsSince(last);
      else {
        const { rows } = await pool.query(
          `SELECT d.*, p.name AS batsman_name, b.name AS bowler_name, i.innings_number
           FROM deliveries d JOIN innings i ON i.id = d.innings_id
           JOIN players p ON p.id = d.batsman_id JOIN players b ON b.id = d.bowler_id
           WHERE d.match_id = $1 AND d.seq > $2 ORDER BY d.seq`, [matchId, last]);
        balls = rows.map((d) => ({ ...d, type: 'ball', seq: Number(d.seq), delivery: d }));
      }
      for (const ball of balls) {
        sendJson(ws, ball);
        last = ball.seq;
      }
    }
  } finally {
    // then release live messages, skipping balls already replayed
    for (const msg of ws.buffer) if (msg.type !== 'ball' || msg.seq > last) sendJson(ws, msg);
    ws.buffer = null;
  }
}

export async function initWebSocket(server) {
  // Dedicated subscriber client (a subscribed client cannot run normal commands)
  subscriber = redis.duplicate();
  subscriber.on('error', (err) => {
    console.error('Redis subscriber error:', err.message);
    subscriberReady = false;
  });
  subscriber.on('ready', () => {
    subscriberReady = true;
  });

  await subscriber.connect();
  await subscriber.pSubscribe('match:*:events', (message, channel) => {
    const matchId = channel.split(':')[1];
    if (!matchId) return;

    try {
      broadcastToRoom(matchId, JSON.parse(message));
    } catch (err) {
      console.error('Invalid pub/sub payload:', err.message);
    }
  });
  subscriberReady = true;
  console.log('Redis Pub/Sub listening on match:*:events');

  wss = new WebSocketServer({ server, path: '/ws' });

  await initLive(broadcastToRoom);
  demoSim.setBroadcast((matchId, event) => {
    if (event.type === 'delivery') recordBall(event);
    else broadcastToRoom(matchId, { ...event, match_id: String(matchId), ts: new Date().toISOString() });
  });

  wss.on('connection', (ws, req) => {
    ws.isAlive = true;
    ws.subscriptions = new Set();

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    sendJson(ws, {
      type: 'connected',
      message: 'Connected to Krikbuzz Live WebSocket',
      ts: new Date().toISOString(),
    });

    const query = new URL(req.url, 'http://localhost').searchParams;
    const matchId = query.get('matchId');
    if (matchId && isValidId(matchId)) {
      const since = query.get('since');
      joinWithReplay(ws, matchId, /^\d+$/.test(since ?? '') ? since : null)
        .catch((err) => console.error('Replay failed:', err.message));
    }

    ws.on('message', async (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return sendJson(ws, { type: 'error', error: 'Message must be valid JSON' });
      }

      if (msg.type === 'ping') {
        return sendJson(ws, { type: 'pong', ts: new Date().toISOString() });
      }

      if (msg.type === 'subscribe') {
        if (!isValidId(msg.matchId)) {
          return sendJson(ws, { type: 'error', error: 'Invalid matchId' });
        }
        const matchId = String(msg.matchId);
        sendJson(ws, { type: 'subscribed', match_id: matchId });
        const since = /^\d+$/.test(String(msg.sinceSeq)) ? msg.sinceSeq : null;
        await joinWithReplay(ws, matchId, since).catch((err) => console.error('Replay failed:', err.message));
        return;
      }

      if (msg.type === 'unsubscribe') {
        if (!isValidId(msg.matchId)) {
          return sendJson(ws, { type: 'error', error: 'Invalid matchId' });
        }
        const matchId = String(msg.matchId);
        removeFromRoom(ws, matchId);
        return sendJson(ws, { type: 'unsubscribed', match_id: matchId });
      }

      sendJson(ws, { type: 'error', error: `Unknown message type: ${String(msg.type)}` });
    });

    ws.on('close', () => cleanupSocket(ws));
    ws.on('error', () => cleanupSocket(ws));
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        cleanupSocket(ws);
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000);

  wss.on('close', () => clearInterval(heartbeat));
  return wss;
}