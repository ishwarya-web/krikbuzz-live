import { Router } from 'express';
import { pool } from '../db/pool.js';

export const playersRouter = Router();

const ALLOWED_ROLES = new Set(['batsman', 'bowler', 'all_rounder', 'wicket_keeper']);

function parseId(raw) {
  return /^\d+$/.test(String(raw || '')) ? String(raw) : null;
}

function formatOvers(legalBalls) {
  const balls = Number(legalBalls) || 0;
  return `${Math.floor(balls / 6)}.${balls % 6}`;
}

// GET /api/players?teamId=&role=&q=
playersRouter.get('/', async (req, res, next) => {
  try {
    const conditions = [];
    const params = [];

    if (req.query.teamId !== undefined) {
      const teamId = parseId(req.query.teamId);
      if (!teamId) {
        return res.status(400).json({ error: 'Invalid teamId filter' });
      }
      params.push(teamId);
      conditions.push(`p.team_id = $${params.length}`);
    }

    if (req.query.role !== undefined) {
      const role = String(req.query.role).trim().toLowerCase();
      if (!ALLOWED_ROLES.has(role)) {
        return res.status(400).json({ error: 'Invalid role filter' });
      }
      params.push(role);
      conditions.push(`p.role = $${params.length}`);
    }

    if (req.query.q !== undefined && String(req.query.q).trim() !== '') {
      params.push(`%${String(req.query.q).trim()}%`);
      conditions.push(`p.name ILIKE $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const { rows } = await pool.query(
      `SELECT
         p.*,
         t.name AS team_name,
         t.short_name AS team_short_name
       FROM players p
       JOIN teams t ON t.id = p.team_id
       ${whereClause}
       ORDER BY t.short_name ASC, p.jersey_number ASC NULLS LAST, p.name ASC`,
      params
    );

    res.json({ players: rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/players/:id
playersRouter.get('/:id', async (req, res, next) => {
  try {
    const playerId = parseId(req.params.id);
    if (!playerId) {
      return res.status(400).json({ error: 'Invalid player id' });
    }

    const { rows: [player] } = await pool.query(
      `SELECT
         p.*,
         t.name AS team_name,
         t.short_name AS team_short_name
       FROM players p
       JOIN teams t ON t.id = p.team_id
       WHERE p.id = $1`,
      [playerId]
    );

    if (!player) {
      return res.status(404).json({ error: 'Player not found' });
    }

    const { rows: [batting] } = await pool.query(
      `SELECT
         COALESCE(SUM(runs_bat), 0)::int AS runs,
         COUNT(*) FILTER (WHERE extra_type IS DISTINCT FROM 'wide')::int AS balls_faced,
         COUNT(*) FILTER (WHERE runs_bat = 4)::int AS fours,
         COUNT(*) FILTER (WHERE runs_bat = 6)::int AS sixes
       FROM deliveries
       WHERE batsman_id = $1`,
      [playerId]
    );

    const { rows: [bowling] } = await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE is_legal_ball = TRUE)::int AS legal_balls,
         COALESCE(SUM(
           runs_bat + CASE WHEN extra_type IN ('wide', 'no_ball') THEN extras ELSE 0 END
         ), 0)::int AS runs_conceded,
         COUNT(*) FILTER (
           WHERE is_wicket = TRUE AND COALESCE(wicket_type, '') <> 'run_out'
         )::int AS wickets
       FROM deliveries
       WHERE bowler_id = $1`,
      [playerId]
    );

    res.json({
      player,
      live_stats: {
        batting,
        bowling: {
          ...bowling,
          overs: formatOvers(bowling.legal_balls),
        },
      },
    });
  } catch (err) {
    next(err);
  }
});