import { Router } from 'express';
import { pool } from '../db/pool.js';

export const teamsRouter = Router();

function parseId(raw) {
  return /^\d+$/.test(String(raw || '')) ? String(raw) : null;
}

// GET /api/teams
teamsRouter.get('/', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT t.*, COUNT(p.id)::int AS player_count
      FROM teams t
      LEFT JOIN players p ON p.team_id = t.id
      GROUP BY t.id
      ORDER BY t.name ASC
    `);
    res.json({ teams: rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/teams/:id
teamsRouter.get('/:id', async (req, res, next) => {
  try {
    const teamId = parseId(req.params.id);
    if (!teamId) {
      return res.status(400).json({ error: 'Invalid team id' });
    }

    const { rows: [team] } = await pool.query(
      `SELECT * FROM teams WHERE id = $1`,
      [teamId]
    );
    if (!team) {
      return res.status(404).json({ error: 'Team not found' });
    }

    const { rows: players } = await pool.query(
      `SELECT *
       FROM players
       WHERE team_id = $1
       ORDER BY jersey_number ASC NULLS LAST, name ASC`,
      [teamId]
    );

    res.json({ team, players });
  } catch (err) {
    next(err);
  }
});