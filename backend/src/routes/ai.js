import { Router } from 'express';
import { pool } from '../db/pool.js';
import { redis } from '../db/redis.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { publishMatchEvent } from '../realtime/ws.js';
import { answerMatchQuestion, generateOverSummary } from '../services/ai.js';

export const aiRouter = Router();

const ALLOWED_QA_TYPES = new Set(['ask_match', 'over_break']);

function parseId(raw) {
  return /^\d+$/.test(String(raw ?? '')) ? String(raw) : null;
}

// POST /api/matches/:id/ask
aiRouter.post('/:id/ask', requireAuth, async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    if (!matchId) {
      return res.status(400).json({ error: 'Invalid match id' });
    }

    const question = String(req.body?.question || '').trim();
    if (!question) {
      return res.status(400).json({ error: 'question is required' });
    }
    if (question.length > 300) {
      return res.status(400).json({ error: 'question must be 300 characters or fewer' });
    }

    const qaType = req.body?.qa_type
      ? String(req.body.qa_type).trim().toLowerCase()
      : 'ask_match';
    if (!ALLOWED_QA_TYPES.has(qaType)) {
      return res.status(400).json({ error: "qa_type must be 'ask_match' or 'over_break'" });
    }

    let overNumber = null;
    if (req.body?.over_number !== undefined && req.body.over_number !== null) {
      overNumber = Number(req.body.over_number);
      if (!Number.isInteger(overNumber) || overNumber < 1) {
        return res.status(400).json({ error: 'over_number must be a positive integer' });
      }
    }

    if (redis.isOpen) {
      try {
        const allowed = await redis.set(`ai:rl:${req.user.id}`, '1', { EX: 3, NX: true });
        if (!allowed) {
          return res.status(429).json({ error: 'Please wait 3 seconds between AI questions' });
        }
      } catch (err) {
        console.error('AI rate-limit check skipped:', err.message);
      }
    }

    let result;
    try {
      result = await answerMatchQuestion({ matchId, question, qaType, overNumber });
    } catch (err) {
      if (err.code === 'MATCH_NOT_FOUND') {
        return res.status(404).json({ error: err.message });
      }
      if (err.code === 'AI_NOT_CONFIGURED') {
        return res.status(503).json({ error: err.message });
      }
      console.error('Gemini ask failed:', err.message);
      return res.status(502).json({
        error: 'AI service request failed',
        detail: err.message,
      });
    }

    const { rows: [interaction] } = await pool.query(
      `INSERT INTO qa_interactions (
         match_id, user_id, qa_type, over_number, question, answer, grounded_seq, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'answered')
       RETURNING *`,
      [matchId, req.user.id, qaType, overNumber, question, result.answer, result.groundedSeq]
    );

    const enriched = {
      ...interaction,
      user_name: req.user.name,
    };

    if (qaType === 'over_break') {
      await publishMatchEvent(matchId, {
        type: 'qa_answered',
        interaction: enriched,
      });
    }

    res.status(201).json({
      interaction: enriched,
      model: result.model,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/qa?type=&limit=20
aiRouter.get('/:id/qa', async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    if (!matchId) {
      return res.status(400).json({ error: 'Invalid match id' });
    }

    const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      return res.status(400).json({ error: 'limit must be an integer between 1 and 50' });
    }

    const params = [matchId];
    const conditions = ['q.match_id = $1', `q.status = 'answered'`];

    if (req.query.type !== undefined) {
      const qaType = String(req.query.type).trim().toLowerCase();
      if (!ALLOWED_QA_TYPES.has(qaType)) {
        return res.status(400).json({ error: "type must be 'ask_match' or 'over_break'" });
      }
      params.push(qaType);
      conditions.push(`q.qa_type = $${params.length}`);
    }

    params.push(limit);

    const { rows: interactions } = await pool.query(
      `SELECT
         q.*,
         u.name AS user_name
       FROM qa_interactions q
       LEFT JOIN users u ON u.id = q.user_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY q.created_at DESC
       LIMIT $${params.length}`,
      params
    );

    res.json({ match_id: matchId, interactions });
  } catch (err) {
    next(err);
  }
});

// POST /api/matches/:id/over-summary  (admin)
aiRouter.post('/:id/over-summary', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    if (!matchId) {
      return res.status(400).json({ error: 'Invalid match id' });
    }

    const inningsNumber = req.body?.innings_number;
    const overNumber = req.body?.over_number;

    let summaryData;
    try {
      summaryData = await generateOverSummary({ matchId, inningsNumber, overNumber });
    } catch (err) {
      if (err.code === 'MATCH_NOT_FOUND' || err.code === 'OVER_NOT_FOUND') {
        return res.status(404).json({ error: err.message });
      }
      if (err.code === 'AI_NOT_CONFIGURED') {
        return res.status(503).json({ error: err.message });
      }
      console.error('Gemini over summary failed:', err.message);
      return res.status(502).json({
        error: 'AI service request failed',
        detail: err.message,
      });
    }

    await publishMatchEvent(matchId, {
      type: 'over_summary',
      ...summaryData,
    });

    res.status(201).json(summaryData);
  } catch (err) {
    next(err);
  }
});