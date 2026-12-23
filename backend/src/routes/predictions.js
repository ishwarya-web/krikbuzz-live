import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { publishMatchEvent } from '../realtime/ws.js';

export const predictionsRouter = Router();

function parseId(raw) {
  return /^\d+$/.test(String(raw ?? '')) ? String(raw) : null;
}

async function getNextOpenOver(inningsId, legalBalls) {
  const currentLegalOver = Math.floor(Number(legalBalls) / 6) + 1;
  const { rows: [check] } = await pool.query(
    `SELECT COUNT(*)::int AS cnt
     FROM deliveries
     WHERE innings_id = $1 AND over_number = $2`,
    [inningsId, currentLegalOver]
  );
  return check.cnt > 0 ? currentLegalOver + 1 : currentLegalOver;
}

// Called automatically by admin.js when an over finishes
export async function settleOverPredictions(matchId, inningsId, inningsNumber, overNumber) {
  const { rows: [stats] } = await pool.query(
    `SELECT
       COALESCE(SUM(runs_bat + extras), 0)::int AS actual_runs,
       COALESCE(BOOL_OR(is_wicket), FALSE) AS actual_wicket
     FROM deliveries
     WHERE match_id = $1 AND innings_id = $2 AND over_number = $3`,
    [String(matchId), String(inningsId), Number(overNumber)]
  );

  const actualRuns = stats.actual_runs;
  const actualWicket = stats.actual_wicket;

  const { rows: settled } = await pool.query(
    `UPDATE over_predictions
     SET actual_runs = $1,
         actual_wicket = $2,
         points_awarded = (
           CASE
             WHEN predicted_runs = $1 THEN 10
             WHEN ABS(predicted_runs - $1) <= 2 THEN 5
             ELSE 0
           END
           +
           CASE
             WHEN predicted_wicket = $2 THEN 5
             ELSE 0
           END
         ),
         is_settled = TRUE
     WHERE match_id = $3
       AND innings_number = $4
       AND over_number = $5
       AND is_settled = FALSE
     RETURNING id, user_id, predicted_runs, predicted_wicket, actual_runs, actual_wicket, points_awarded`,
    [actualRuns, actualWicket, String(matchId), Number(inningsNumber), Number(overNumber)]
  );

  if (settled.length > 0) {
    await publishMatchEvent(matchId, {
      type: 'predictions_settled',
      innings_number: Number(inningsNumber),
      over_number: Number(overNumber),
      actual_runs: actualRuns,
      actual_wicket: actualWicket,
      settled_count: settled.length,
    });
  }

  return { actual_runs: actualRuns, actual_wicket: actualWicket, settled_count: settled.length };
}

// POST /api/matches/:id/predictions
predictionsRouter.post('/:id/predictions', requireAuth, async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    if (!matchId) {
      return res.status(400).json({ error: 'Invalid match id' });
    }

    const predictedRuns = Number(req.body?.predicted_runs);
    if (!Number.isInteger(predictedRuns) || predictedRuns < 0 || predictedRuns > 60) {
      return res.status(400).json({ error: 'predicted_runs must be an integer between 0 and 60' });
    }

    const predictedWicket = req.body?.predicted_wicket === undefined
      ? false
      : req.body.predicted_wicket;
    if (typeof predictedWicket !== 'boolean') {
      return res.status(400).json({ error: 'predicted_wicket must be a boolean' });
    }

    const { rows: [match] } = await pool.query(
      `SELECT id, status, total_overs, current_innings
       FROM matches
       WHERE id = $1`,
      [matchId]
    );
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    if (match.status !== 'live' && match.status !== 'break') {
      return res.status(409).json({ error: `Predictions are closed while match is '${match.status}'` });
    }

    const { rows: [innings] } = await pool.query(
      `SELECT id, innings_number, legal_balls, is_completed
       FROM innings
       WHERE match_id = $1 AND innings_number = $2`,
      [matchId, match.current_innings]
    );
    if (!innings || innings.is_completed) {
      return res.status(409).json({ error: 'No active innings open for predictions' });
    }

    const nextOpenOver = await getNextOpenOver(innings.id, innings.legal_balls);
    let overNumber = nextOpenOver;

    if (req.body?.over_number !== undefined) {
      overNumber = Number(req.body.over_number);
      if (!Number.isInteger(overNumber) || overNumber < 1) {
        return res.status(400).json({ error: 'over_number must be a positive integer' });
      }
      if (overNumber < nextOpenOver) {
        return res.status(409).json({
          error: `Over ${overNumber} has already started. Predict over ${nextOpenOver} or later.`,
          next_open_over: nextOpenOver,
        });
      }
    }

    if (overNumber > Number(match.total_overs)) {
      return res.status(409).json({ error: `Over ${overNumber} exceeds match length (${match.total_overs} overs)` });
    }

    const { rows: [prediction] } = await pool.query(
      `INSERT INTO over_predictions (
         match_id, innings_number, over_number, user_id, predicted_runs, predicted_wicket
       ) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (match_id, innings_number, over_number, user_id)
       DO UPDATE SET
         predicted_runs = EXCLUDED.predicted_runs,
         predicted_wicket = EXCLUDED.predicted_wicket,
         created_at = NOW()
       WHERE over_predictions.is_settled = FALSE
       RETURNING *`,
      [matchId, innings.innings_number, overNumber, req.user.id, predictedRuns, predictedWicket]
    );

    if (!prediction) {
      return res.status(409).json({ error: 'This prediction has already been settled' });
    }

    const { rows: [summary] } = await pool.query(
      `SELECT
         COUNT(*)::int AS total_predictions,
         ROUND(AVG(predicted_runs)::numeric, 1) AS avg_predicted_runs,
         COUNT(*) FILTER (WHERE predicted_wicket = TRUE)::int AS wicket_votes
       FROM over_predictions
       WHERE match_id = $1 AND innings_number = $2 AND over_number = $3`,
      [matchId, innings.innings_number, overNumber]
    );

    res.status(201).json({ prediction, summary });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/predictions/me
predictionsRouter.get('/:id/predictions/me', requireAuth, async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    if (!matchId) {
      return res.status(400).json({ error: 'Invalid match id' });
    }

    const { rows: predictions } = await pool.query(
      `SELECT *
       FROM over_predictions
       WHERE match_id = $1 AND user_id = $2
       ORDER BY innings_number DESC, over_number DESC`,
      [matchId, req.user.id]
    );

    const totalPoints = predictions.reduce((sum, p) => sum + Number(p.points_awarded || 0), 0);
    res.json({ match_id: matchId, total_points: totalPoints, predictions });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/predictions/summary?innings=&over=
predictionsRouter.get('/:id/predictions/summary', async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    if (!matchId) {
      return res.status(400).json({ error: 'Invalid match id' });
    }

    const { rows: [match] } = await pool.query(
      `SELECT id, current_innings FROM matches WHERE id = $1`,
      [matchId]
    );
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const inningsNumber = req.query.innings !== undefined
      ? Number(req.query.innings)
      : Number(match.current_innings);
    if (!Number.isInteger(inningsNumber) || inningsNumber < 1 || inningsNumber > 4) {
      return res.status(400).json({ error: 'Invalid innings parameter' });
    }

    let overNumber;
    if (req.query.over !== undefined) {
      overNumber = Number(req.query.over);
      if (!Number.isInteger(overNumber) || overNumber < 1) {
        return res.status(400).json({ error: 'Invalid over parameter' });
      }
    } else {
      const { rows: [innings] } = await pool.query(
        `SELECT id, legal_balls FROM innings WHERE match_id = $1 AND innings_number = $2`,
        [matchId, inningsNumber]
      );
      overNumber = innings ? await getNextOpenOver(innings.id, innings.legal_balls) : 1;
    }

    const { rows: [stats] } = await pool.query(
      `SELECT
         COUNT(*)::int AS total_predictions,
         ROUND(AVG(predicted_runs)::numeric, 1) AS avg_predicted_runs,
         COUNT(*) FILTER (WHERE predicted_wicket = TRUE)::int AS wicket_votes
       FROM over_predictions
       WHERE match_id = $1 AND innings_number = $2 AND over_number = $3`,
      [matchId, inningsNumber, overNumber]
    );

    const wicketPct = stats.total_predictions > 0
      ? Math.round((stats.wicket_votes / stats.total_predictions) * 100)
      : 0;

    res.json({
      match_id: matchId,
      innings_number: inningsNumber,
      over_number: overNumber,
      total_predictions: stats.total_predictions,
      avg_predicted_runs: stats.avg_predicted_runs,
      wicket_votes: stats.wicket_votes,
      wicket_pct: wicketPct,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/leaderboard
predictionsRouter.get('/:id/leaderboard', async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    if (!matchId) {
      return res.status(400).json({ error: 'Invalid match id' });
    }

    const { rows: leaderboard } = await pool.query(
      `SELECT
         u.id AS user_id,
         u.name,
         COALESCE(SUM(op.points_awarded), 0)::int AS total_points,
         COUNT(*) FILTER (WHERE op.is_settled = TRUE)::int AS overs_settled,
         COUNT(*) FILTER (WHERE op.is_settled = TRUE AND op.predicted_runs = op.actual_runs)::int AS exact_runs_hits,
         COUNT(*) FILTER (WHERE op.is_settled = TRUE AND op.predicted_wicket = op.actual_wicket)::int AS wicket_hits
       FROM over_predictions op
       JOIN users u ON u.id = op.user_id
       WHERE op.match_id = $1 AND op.is_settled = TRUE
       GROUP BY u.id, u.name
       ORDER BY total_points DESC, exact_runs_hits DESC, u.name ASC
       LIMIT 25`,
      [matchId]
    );

    res.json({ match_id: matchId, leaderboard });
  } catch (err) {
    next(err);
  }
});