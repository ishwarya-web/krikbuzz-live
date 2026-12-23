import { Router } from 'express';
import { pool } from '../db/pool.js';
import { redis } from '../db/redis.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { publishMatchEvent } from '../realtime/ws.js';

export const chatRouter = Router();

const ALLOWED_MOD_STATUSES = new Set(['approved', 'flagged', 'removed']);
const SPAM_KEYWORDS = ['free crypto', 'telegram', 'whatsapp', 'dm for', 'guaranteed win', 'phishing', 'scam'];

function parseId(raw) {
  return /^\d+$/.test(String(raw ?? '')) ? String(raw) : null;
}

function checkModeration(body) {
  const lower = body.toLowerCase();

  if (/(https?:\/\/|www\.)/i.test(body)) {
    return { status: 'flagged', reason: 'External links require review' };
  }
  if (/(.)\1{9,}/.test(body)) {
    return { status: 'flagged', reason: 'Excessive repeated characters' };
  }
  for (const term of SPAM_KEYWORDS) {
    if (lower.includes(term)) {
      return { status: 'flagged', reason: 'Potential spam content' };
    }
  }
  return { status: 'approved', reason: null };
}

// GET /api/matches/:id/chat?limit=50&beforeId=
chatRouter.get('/:id/chat', async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    if (!matchId) {
      return res.status(400).json({ error: 'Invalid match id' });
    }

    const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ error: 'limit must be an integer between 1 and 100' });
    }

    const { rows: [match] } = await pool.query(
      `SELECT id FROM matches WHERE id = $1`,
      [matchId]
    );
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const params = [matchId];
    const conditions = ['cm.match_id = $1', `cm.moderation_status = 'approved'`];

    if (req.query.beforeId !== undefined) {
      const beforeId = parseId(req.query.beforeId);
      if (!beforeId) {
        return res.status(400).json({ error: 'Invalid beforeId parameter' });
      }
      params.push(beforeId);
      conditions.push(`cm.id < $${params.length}`);
    }

    params.push(limit);

    const { rows } = await pool.query(
      `SELECT
         cm.id,
         cm.match_id,
         cm.user_id,
         u.name AS user_name,
         u.role AS user_role,
         cm.body,
         cm.created_at
       FROM chat_messages cm
       JOIN users u ON u.id = cm.user_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY cm.id DESC
       LIMIT $${params.length}`,
      params
    );

    res.json({ match_id: matchId, messages: rows.reverse() });
  } catch (err) {
    next(err);
  }
});

// POST /api/matches/:id/chat
chatRouter.post('/:id/chat', requireAuth, async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    if (!matchId) {
      return res.status(400).json({ error: 'Invalid match id' });
    }

    if (req.user.is_muted) {
      return res.status(403).json({ error: 'You are currently muted from chat' });
    }

    const body = String(req.body?.body || '').trim();
    if (!body) {
      return res.status(400).json({ error: 'Message body is required' });
    }
    if (body.length > 300) {
      return res.status(400).json({ error: 'Message must be 300 characters or fewer' });
    }

    const { rows: [match] } = await pool.query(
      `SELECT id FROM matches WHERE id = $1`,
      [matchId]
    );
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    if (redis.isOpen) {
      try {
        const allowed = await redis.set(`chat:rl:${req.user.id}`, '1', { EX: 2, NX: true });
        if (!allowed) {
          return res.status(429).json({ error: 'Slow down—wait 2 seconds between messages' });
        }
      } catch (err) {
        console.error('Chat rate-limit check skipped:', err.message);
      }
    }

    const mod = checkModeration(body);

    const { rows: [inserted] } = await pool.query(
      `INSERT INTO chat_messages (match_id, user_id, body, moderation_status, moderation_reason)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, match_id, user_id, body, moderation_status, moderation_reason, created_at`,
      [matchId, req.user.id, body, mod.status, mod.reason]
    );

    const message = {
      id: inserted.id,
      match_id: inserted.match_id,
      user_id: inserted.user_id,
      user_name: req.user.name,
      user_role: req.user.role,
      body: inserted.body,
      moderation_status: inserted.moderation_status,
      moderation_reason: inserted.moderation_reason,
      created_at: inserted.created_at,
    };

    if (mod.status === 'approved') {
      await publishMatchEvent(matchId, {
        type: 'chat_message',
        message,
      });
      return res.status(201).json({ message, held_for_review: false });
    }

    res.status(201).json({ message, held_for_review: true });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/chat/flagged  (admin review queue)
chatRouter.get('/:id/chat/flagged', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    if (!matchId) {
      return res.status(400).json({ error: 'Invalid match id' });
    }

    const { rows: messages } = await pool.query(
      `SELECT
         cm.id,
         cm.match_id,
         cm.user_id,
         u.name AS user_name,
         u.email AS user_email,
         cm.body,
         cm.moderation_status,
         cm.moderation_reason,
         cm.created_at
       FROM chat_messages cm
       JOIN users u ON u.id = cm.user_id
       WHERE cm.match_id = $1 AND cm.moderation_status IN ('flagged', 'removed')
       ORDER BY cm.created_at DESC
       LIMIT 50`,
      [matchId]
    );

    res.json({ match_id: matchId, messages });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/matches/:id/chat/:messageId  (admin approve/remove)
chatRouter.patch('/:id/chat/:messageId', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    const messageId = parseId(req.params.messageId);
    if (!matchId || !messageId) {
      return res.status(400).json({ error: 'Invalid match or message id' });
    }

    const status = String(req.body?.moderation_status || '').trim().toLowerCase();
    if (!ALLOWED_MOD_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Invalid moderation_status' });
    }

    const reason = req.body?.moderation_reason !== undefined
      ? String(req.body.moderation_reason).trim().slice(0, 120)
      : null;

    const { rows: [updated] } = await pool.query(
      `UPDATE chat_messages
       SET moderation_status = $1,
           moderation_reason = $2
       WHERE id = $3 AND match_id = $4
       RETURNING *`,
      [status, reason, messageId, matchId]
    );

    if (!updated) {
      return res.status(404).json({ error: 'Message not found' });
    }

    if (status === 'removed') {
      await publishMatchEvent(matchId, { type: 'chat_removed', message_id: updated.id });
    } else if (status === 'approved') {
      const { rows: [author] } = await pool.query(
        `SELECT name, role FROM users WHERE id = $1`,
        [updated.user_id]
      );
      await publishMatchEvent(matchId, {
        type: 'chat_message',
        message: {
          id: updated.id,
          match_id: updated.match_id,
          user_id: updated.user_id,
          user_name: author?.name || 'Fan',
          user_role: author?.role || 'fan',
          body: updated.body,
          moderation_status: updated.moderation_status,
          created_at: updated.created_at,
        },
      });
    }

    res.json({ message: updated });
  } catch (err) {
    next(err);
  }
});