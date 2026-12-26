import { WebSocketServer } from 'ws';
import { pool } from '../db/pool.js';
import { redis } from '../db/redis.js';
import { demoSim, DEMO_MATCH_ID } from '../demo/ballSimulator.js';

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

  const serialized = JSON.stringify(payload);
  for (const client of set) {
    if (client.readyState === client.OPEN) {
      client.send(serialized);
    }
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

async function sendCatchup(ws, matchId, sinceSeq) {
  if (String(matchId) === DEMO_MATCH_ID) {
    const deliveries = demoSim.getDeliveries(sinceSeq, 100);
    if (deliveries.length > 0) {
      sendJson(ws, {
        type: 'catchup',
        match_id: DEMO_MATCH_ID,
        since_seq: String(sinceSeq),
        deliveries,
      });
    }
    return;
  }

  const { rows: deliveries } = await pool.query(
    `SELECT
       d.id,
       d.seq,
       d.innings_id,
       i.innings_number,
       d.over_number,
       d.ball_in_over,
       d.batsman_id,
       bat.name AS batsman_name,
       d.bowler_id,
       bowl.name AS bowler_name,
       d.runs_bat,
       d.extras,
       d.extra_type,
       d.is_legal_ball,
       d.is_wicket,
       d.wicket_type,
       d.dismissed_player_id,
       dp.name AS dismissed_player_name,
       d.pitch_zone,
       d.shot_zone,
       d.commentary,
       d.created_at
     FROM deliveries d
     JOIN innings i ON i.id = d.innings_id
     JOIN players bat ON bat.id = d.batsman_id
     JOIN players bowl ON bowl.id = d.bowler_id
     LEFT JOIN players dp ON dp.id = d.dismissed_player_id
     WHERE d.match_id = $1 AND d.seq > $2
     ORDER BY d.seq ASC
     LIMIT 100`,
    [String(matchId), String(sinceSeq)]
  );

  if (deliveries.length > 0) {
    sendJson(ws, {
      type: 'catchup',
      match_id: String(matchId),
      since_seq: String(sinceSeq),
      deliveries,
    });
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

  // Uses broadcastToRoom directly to avoid burning Upstash Redis commands every 2.5s.
  // If you later run multiple backend instances, swap broadcastToRoom -> publishMatchEvent on a single leader node.
  demoSim.setBroadcast((matchId, event) => {
    broadcastToRoom(matchId, {
      ...event,
      match_id: String(matchId),
      ts: new Date().toISOString(),
    });
  });

  wss.on('connection', (ws) => {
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
        addToRoom(ws, matchId);
        sendJson(ws, { type: 'subscribed', match_id: matchId });

        if (msg.sinceSeq !== undefined && /^\d+$/.test(String(msg.sinceSeq))) {
          try {
            await sendCatchup(ws, matchId, msg.sinceSeq);
          } catch (err) {
            console.error('Catchup failed:', err.message);
          }
        }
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