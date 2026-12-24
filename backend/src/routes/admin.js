import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { cacheMatchSnapshot, publishMatchEvent } from '../realtime/ws.js';
import { settleOverPredictions } from './predictions.js';
import { generateDeliveryCommentary } from '../services/ai.js';
import { assertValidDelivery, assertValidOpeners } from '../utils/deliveryGuard.js';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireAdmin);

const ALLOWED_STATUSES = new Set(['upcoming', 'live', 'break', 'completed']);
const ALLOWED_EXTRAS = new Set(['wide', 'no_ball', 'bye', 'leg_bye', 'penalty']);
const FIELDER_WICKETS = new Set(['caught', 'stumped', 'run_out']);

function formatDismissalLine({ dismissedName, bowlerName, wicketType, fielderName }) {
  const who = dismissedName || 'Batter';
  if (wicketType === 'caught' && fielderName) {
    if (fielderName === bowlerName) return `WICKET! ${who} c & b ${bowlerName}!`;
    return `WICKET! ${who} c ${fielderName} b ${bowlerName}!`;
  }
  if (wicketType === 'stumped' && fielderName) {
    return `WICKET! ${who} st ${fielderName} b ${bowlerName}!`;
  }
  if (wicketType === 'run_out') {
    return fielderName
      ? `WICKET! ${who} run out (${fielderName})!`
      : `WICKET! ${who} run out!`;
  }
  return `WICKET! ${who} is out (${String(wicketType || 'out').replace(/_/g, ' ')}) off ${bowlerName}!`;
}

function parseId(raw) {
  return /^\d+$/.test(String(raw ?? '')) ? String(raw) : null;
}

function formatOvers(legalBalls) {
  const balls = Number(legalBalls) || 0;
  return `${Math.floor(balls / 6)}.${balls % 6}`;
}

function calcRunRate(runs, legalBalls) {
  const balls = Number(legalBalls) || 0;
  if (balls === 0) return '0.00';
  return ((Number(runs) || 0) / (balls / 6)).toFixed(2);
}

function buildAutoCommentary({
  batsmanName,
  dismissedName,
  bowlerName,
  fielderName,
  runsBat,
  extras,
  extraType,
  isWicket,
  wicketType,
}) {
  if (isWicket) {
    return formatDismissalLine({
      dismissedName: dismissedName || batsmanName,
      bowlerName,
      wicketType,
      fielderName,
    });
  }
  if (extraType === 'wide') return `WIDE! ${extras} extra run(s) from ${bowlerName}.`;
  if (extraType === 'no_ball') return `NO BALL! ${runsBat + extras} run(s) off ${bowlerName}.`;
  if (extraType === 'bye' || extraType === 'leg_bye') {
    return `${extras} ${extraType.replace('_', ' ')}(s) taken off ${bowlerName}.`;
  }
  if (extraType === 'penalty') return `${extras} penalty run(s) awarded.`;
  if (runsBat === 6) return `SIX! ${batsmanName} launches ${bowlerName} into the stands!`;
  if (runsBat === 4) return `FOUR! ${batsmanName} threads the gap off ${bowlerName}.`;
  if (runsBat === 0) return `Dot ball. ${bowlerName} keeps ${batsmanName} quiet.`;
  return `${runsBat} run(s) taken by ${batsmanName} off ${bowlerName}.`;
}

async function fetchPlayersMap(client, ids) {
  const uniqueIds = [...new Set(ids.filter(Boolean).map(String))];
  if (uniqueIds.length === 0) return new Map();

  const { rows } = await client.query(
    `SELECT id, name FROM players WHERE id = ANY($1::bigint[])`,
    [uniqueIds]
  );
  return new Map(rows.map((p) => [String(p.id), p.name]));
}

async function fetchTeamOrXiPool(client, matchId, teamId) {
  const { rows: xi } = await client.query(
    `SELECT player_id FROM match_lineups WHERE match_id = $1 AND team_id = $2`,
    [matchId, teamId]
  );
  if (xi.length > 0) return new Set(xi.map((r) => String(r.player_id)));

  const { rows: squad } = await client.query(
    `SELECT id FROM players WHERE team_id = $1`,
    [teamId]
  );
  return new Set(squad.map((r) => String(r.id)));
}

// POST /api/admin/matches/:id/deliveries
adminRouter.post('/matches/:id/deliveries', async (req, res, next) => {
  const matchId = parseId(req.params.id);
  if (!matchId) {
    return res.status(400).json({ error: 'Invalid match id' });
  }

  const rawExtra = req.body?.extra_type ? String(req.body.extra_type).trim().toLowerCase() : null;
  if (rawExtra && !ALLOWED_EXTRAS.has(rawExtra)) {
    return res.status(400).json({ error: 'Invalid extra_type' });
  }

  const runsBat = req.body?.runs_bat === undefined ? 0 : Number(req.body.runs_bat);
  if (!Number.isInteger(runsBat) || runsBat < 0 || runsBat > 6) {
    return res.status(400).json({ error: 'runs_bat must be an integer between 0 and 6' });
  }

  if ((rawExtra === 'wide' || rawExtra === 'bye' || rawExtra === 'leg_bye') && runsBat !== 0) {
    return res.status(400).json({ error: 'runs_bat must be 0 for wide, bye, or leg_bye' });
  }

  let extras = 0;
  if (rawExtra) {
    const defaultExtras = rawExtra === 'penalty' ? 5 : 1;
    extras = req.body?.extras === undefined ? defaultExtras : Number(req.body.extras);
    if (!Number.isInteger(extras) || extras < 1 || extras > 10) {
      return res.status(400).json({ error: 'extras must be an integer between 1 and 10' });
    }
  }

  const pitchZone =
    req.body?.pitch_zone !== undefined &&
    req.body?.pitch_zone !== null &&
    String(req.body.pitch_zone).trim() !== ''
      ? String(req.body.pitch_zone).trim().toLowerCase()
      : null;

  const shotZone =
    req.body?.shot_zone !== undefined &&
    req.body?.shot_zone !== null &&
    String(req.body.shot_zone).trim() !== ''
      ? String(req.body.shot_zone).trim().toLowerCase()
      : null;

  const isLegalBall = rawExtra !== 'wide' && rawExtra !== 'no_ball' && rawExtra !== 'penalty';
  const isWicket = Boolean(req.body?.is_wicket);
  const wicketType = isWicket
    ? String(req.body?.wicket_type || 'caught').trim().toLowerCase().slice(0, 30)
    : null;

  const client = await pool.connect();
  let responsePayload;
  let overCompleted = false;
  let matchCompleted = false;

  try {
    await client.query('BEGIN');

    const { rows: [match] } = await client.query(
      `SELECT * FROM matches WHERE id = $1 FOR UPDATE`,
      [matchId]
    );
    if (!match) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Match not found' });
    }
    if (match.status !== 'live') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: `Match is currently '${match.status}', not 'live'` });
    }

    const { rows: [innings] } = await client.query(
      `SELECT * FROM innings
       WHERE match_id = $1 AND innings_number = $2
       FOR UPDATE`,
      [matchId, match.current_innings]
    );
    if (!innings || innings.is_completed) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'No active innings available for scoring' });
    }

    const batsmanId = req.body?.batsman_id ? parseId(req.body.batsman_id) : (innings.striker_id ? String(innings.striker_id) : null);
    const bowlerId = req.body?.bowler_id ? parseId(req.body.bowler_id) : (innings.current_bowler_id ? String(innings.current_bowler_id) : null);
    if (!batsmanId || !bowlerId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'batsman_id and bowler_id are required (or must be set on the innings)' });
    }

    const dismissedPlayerId = isWicket
      ? (req.body?.dismissed_player_id ? parseId(req.body.dismissed_player_id) : batsmanId)
      : null;

    const rawFielderId = req.body?.fielder_id;
    const hasRawFielderId =
      rawFielderId !== undefined && rawFielderId !== null && String(rawFielderId).trim() !== '';
    const fielderId =
      isWicket && FIELDER_WICKETS.has(wicketType) && hasRawFielderId
        ? parseId(rawFielderId)
        : null;
    if (isWicket && FIELDER_WICKETS.has(wicketType) && hasRawFielderId && !fielderId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Invalid fielder_id' });
    }

    const newBatsmanId = isWicket && req.body?.new_batsman_id ? parseId(req.body.new_batsman_id) : null;
    const nextBowlerOverride = req.body?.next_bowler_id !== undefined ? parseId(req.body.next_bowler_id) : undefined;
    const nextStrikerOverride = req.body?.next_striker_id !== undefined ? parseId(req.body.next_striker_id) : undefined;
    const nextNonStrikerOverride = req.body?.next_non_striker_id !== undefined ? parseId(req.body.next_non_striker_id) : undefined;

    const playerMap = await fetchPlayersMap(client, [
      batsmanId,
      bowlerId,
      dismissedPlayerId,
      fielderId,
      newBatsmanId,
      nextBowlerOverride,
      nextStrikerOverride,
      nextNonStrikerOverride,
    ]);

    if (!playerMap.has(batsmanId) || !playerMap.has(bowlerId)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'batsman_id or bowler_id does not exist' });
    }
    if (isWicket && (!dismissedPlayerId || !playerMap.has(dismissedPlayerId))) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Invalid dismissed_player_id' });
    }
    if (fielderId && !playerMap.has(fielderId)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'fielder_id does not exist' });
    }
    if (newBatsmanId && !playerMap.has(newBatsmanId)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'new_batsman_id does not exist' });
    }

    if (innings.striker_id && batsmanId !== String(innings.striker_id)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Only the current striker can face the delivery' });
    }

    const { rows: dismissedRows } = await client.query(
      `SELECT dismissed_player_id
       FROM deliveries
       WHERE innings_id = $1 AND is_wicket = TRUE AND dismissed_player_id IS NOT NULL`,
      [innings.id]
    );
    const dismissedIds = new Set(dismissedRows.map((r) => String(r.dismissed_player_id)));

    const { rows: squadRows } = await client.query(
      `SELECT id, team_id FROM players WHERE team_id IN ($1, $2)`,
      [innings.batting_team_id, innings.bowling_team_id]
    );
    const battingTeamIds = new Set();
    const bowlingTeamIds = new Set();
    for (const row of squadRows) {
      if (String(row.team_id) === String(innings.batting_team_id)) {
        battingTeamIds.add(String(row.id));
      } else {
        bowlingTeamIds.add(String(row.id));
      }
    }

    const { rows: xiRows } = await client.query(
      `SELECT team_id, player_id FROM match_lineups WHERE match_id = $1`,
      [matchId]
    );
    const battingXiIds = new Set();
    const bowlingXiIds = new Set();
    for (const row of xiRows) {
      if (String(row.team_id) === String(innings.batting_team_id)) {
        battingXiIds.add(String(row.player_id));
      } else if (String(row.team_id) === String(innings.bowling_team_id)) {
        bowlingXiIds.add(String(row.player_id));
      }
    }

    assertValidDelivery({
      match,
      innings,
      payload: {
        ...req.body,
        bowler_id: bowlerId,
        extra_type: rawExtra,
        runs_bat: runsBat,
        is_wicket: isWicket,
        wicket_type: wicketType,
        dismissed_player_id: dismissedPlayerId,
        fielder_id: fielderId,
        new_batsman_id: newBatsmanId,
        pitch_zone: pitchZone,
        shot_zone: shotZone,
      },
      dismissedIds,
      battingTeamIds,
      bowlingTeamIds,
      battingXiIds,
      bowlingXiIds,
    });

    const { rows: teams } = await client.query(
      `SELECT id, short_name FROM teams WHERE id IN ($1, $2)`,
      [innings.batting_team_id, innings.bowling_team_id]
    );
    const teamShort = Object.fromEntries(teams.map((t) => [String(t.id), t.short_name]));
    const battingShort = teamShort[String(innings.batting_team_id)] || 'BAT';
    const bowlingShort = teamShort[String(innings.bowling_team_id)] || 'BOWL';

    const currentLegalBalls = Number(innings.legal_balls);
    const overNumber = Math.floor(currentLegalBalls / 6) + 1;
    const ballInOver = (currentLegalBalls % 6) + 1;
    const nextSeq = Number(match.last_seq) + 1;

    const newRuns = Number(innings.runs) + runsBat + extras;
    const newExtras = Number(innings.extras) + extras;
    const newWickets = Number(innings.wickets) + (isWicket ? 1 : 0);
    const newLegalBalls = currentLegalBalls + (isLegalBall ? 1 : 0);
    const maxBalls = Number(match.total_overs) * 6;

    overCompleted = isLegalBall && newLegalBalls % 6 === 0;

    let inningsCompleted = false;
    let winnerTeamId = match.winner_team_id ? String(match.winner_team_id) : null;
    let newStatus = match.status;
    const oversText = formatOvers(newLegalBalls);
    let statusText = `${battingShort} ${newRuns}/${newWickets} (${oversText} ov) - Live`;

    if (innings.target_runs !== null && newRuns >= Number(innings.target_runs)) {
      inningsCompleted = true;
      matchCompleted = true;
      winnerTeamId = String(innings.batting_team_id);
      newStatus = 'completed';
      statusText = `${battingShort} won by ${10 - newWickets} wicket(s)`;
    } else if (newWickets >= 10 || newLegalBalls >= maxBalls) {
      inningsCompleted = true;
      if (Number(innings.innings_number) === 1) {
        newStatus = 'break';
        statusText = `${battingShort} ${newRuns}/${newWickets} (${oversText} ov) - Innings break, target ${newRuns + 1}`;
      } else {
        matchCompleted = true;
        newStatus = 'completed';
        if (innings.target_runs !== null && newRuns === Number(innings.target_runs) - 1) {
          statusText = 'Match tied';
        } else if (innings.target_runs !== null) {
          winnerTeamId = String(innings.bowling_team_id);
          statusText = `${bowlingShort} won by ${Number(innings.target_runs) - 1 - newRuns} run(s)`;
        } else {
          statusText = `${battingShort} ${newRuns}/${newWickets} (${oversText} ov) - Completed`;
        }
      }
    } else if (overCompleted) {
      statusText = `${battingShort} ${newRuns}/${newWickets} (${oversText} ov) - End of Over ${overNumber}`;
    } else if (innings.target_runs !== null) {
      statusText = `${battingShort} ${newRuns}/${newWickets} (${oversText} ov) - Need ${Number(innings.target_runs) - newRuns} off ${maxBalls - newLegalBalls} balls`;
    }

    let strikerId = innings.striker_id ? String(innings.striker_id) : batsmanId;
    let nonStrikerId = innings.non_striker_id ? String(innings.non_striker_id) : null;
    let currentBowlerId = bowlerId;

    let swapRuns = runsBat;
    if (rawExtra === 'bye' || rawExtra === 'leg_bye') swapRuns = extras;
    else if (rawExtra === 'wide') swapRuns = Math.max(0, extras - 1);

    if (!isWicket && swapRuns % 2 === 1 && nonStrikerId) {
      [strikerId, nonStrikerId] = [nonStrikerId, strikerId];
    }

    if (isWicket) {
      if (dismissedPlayerId === strikerId) strikerId = newBatsmanId;
      else if (dismissedPlayerId === nonStrikerId) nonStrikerId = newBatsmanId;
    }

    if (overCompleted && !inningsCompleted) {
      if (nonStrikerId) [strikerId, nonStrikerId] = [nonStrikerId, strikerId];
      if (nextBowlerOverride !== undefined) currentBowlerId = nextBowlerOverride;
    }

    if (nextStrikerOverride !== undefined) strikerId = nextStrikerOverride;
    if (nextNonStrikerOverride !== undefined) nonStrikerId = nextNonStrikerOverride;

    const fielderName = fielderId ? playerMap.get(fielderId) : null;
    const dismissedName = dismissedPlayerId ? playerMap.get(dismissedPlayerId) : null;

    const commentary =
      String(req.body?.commentary || '').trim() ||
      buildAutoCommentary({
        batsmanName: playerMap.get(batsmanId),
        dismissedName,
        bowlerName: playerMap.get(bowlerId),
        fielderName,
        runsBat,
        extras,
        extraType: rawExtra,
        isWicket,
        wicketType,
      });

    const { rows: [inserted] } = await client.query(
      `INSERT INTO deliveries (
         match_id, innings_id, seq, over_number, ball_in_over,
         batsman_id, bowler_id, runs_bat, extras, extra_type,
         is_legal_ball, is_wicket, wicket_type, dismissed_player_id, fielder_id,
         pitch_zone, shot_zone, commentary
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       RETURNING *`,
      [
        matchId,
        innings.id,
        nextSeq,
        overNumber,
        ballInOver,
        batsmanId,
        bowlerId,
        runsBat,
        extras,
        rawExtra,
        isLegalBall,
        isWicket,
        wicketType,
        dismissedPlayerId,
        fielderId,
        pitchZone,
        shotZone,
        commentary,
      ]
    );

    await client.query(
      `UPDATE innings
       SET runs = $1,
           wickets = $2,
           legal_balls = $3,
           extras = $4,
           striker_id = $5,
           non_striker_id = $6,
           current_bowler_id = $7,
           is_completed = $8
       WHERE id = $9`,
      [
        newRuns,
        newWickets,
        newLegalBalls,
        newExtras,
        strikerId,
        nonStrikerId,
        currentBowlerId,
        inningsCompleted,
        innings.id,
      ]
    );

    await client.query(
      `UPDATE matches
       SET last_seq = $1,
           status = $2,
           status_text = $3,
           winner_team_id = $4,
           updated_at = NOW()
       WHERE id = $5`,
      [nextSeq, newStatus, statusText, winnerTeamId, matchId]
    );

    await client.query('COMMIT');

    const snapshot = {
      match_id: String(matchId),
      innings_number: Number(innings.innings_number),
      batting_team_short: battingShort,
      runs: newRuns,
      wickets: newWickets,
      legal_balls: newLegalBalls,
      overs: oversText,
      extras: newExtras,
      run_rate: calcRunRate(newRuns, newLegalBalls),
      target_runs: innings.target_runs,
      last_seq: String(nextSeq),
      status: newStatus,
      status_text: statusText,
      winner_team_id: winnerTeamId,
      striker_id: strikerId,
      non_striker_id: nonStrikerId,
      current_bowler_id: currentBowlerId,
    };

    const delivery = {
      ...inserted,
      innings_number: Number(innings.innings_number),
      batsman_name: playerMap.get(batsmanId),
      bowler_name: playerMap.get(bowlerId),
      dismissed_player_name: dismissedPlayerId ? playerMap.get(dismissedPlayerId) : null,
      fielder_name: fielderId ? playerMap.get(fielderId) : null,
    };

    responsePayload = { delivery, snapshot, over_completed: overCompleted };
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.status) {
      return res.status(err.status).json({ error: err.message });
    }
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Duplicate dismissal rejected by database.' });
    }
    return next(err);
  } finally {
    client.release();
  }

  await cacheMatchSnapshot(matchId, responsePayload.snapshot);
  const wantsAiCommentary = Boolean(req.body?.use_ai_commentary) && !String(req.body?.commentary || '').trim();
  if (wantsAiCommentary) {
    const aiLine = await generateDeliveryCommentary({
      inningsNumber: responsePayload.snapshot.innings_number,
      overNumber: responsePayload.delivery.over_number,
      ballInOver: responsePayload.delivery.ball_in_over,
      batsmanName: responsePayload.delivery.batsman_name,
      bowlerName: responsePayload.delivery.bowler_name,
      runsBat: responsePayload.delivery.runs_bat,
      extras: responsePayload.delivery.extras,
      extraType: responsePayload.delivery.extra_type,
      isWicket: responsePayload.delivery.is_wicket,
      wicketType: responsePayload.delivery.wicket_type,
      scoreText: `${responsePayload.snapshot.batting_team_short} ${responsePayload.snapshot.runs}/${responsePayload.snapshot.wickets} (${responsePayload.snapshot.overs} ov)`,
    });
    if (aiLine) {
      const finalLine =
        responsePayload.delivery.is_wicket &&
        responsePayload.delivery.fielder_name &&
        !aiLine.toLowerCase().includes(responsePayload.delivery.fielder_name.toLowerCase())
          ? `${formatDismissalLine({
              dismissedName: responsePayload.delivery.dismissed_player_name,
              bowlerName: responsePayload.delivery.bowler_name,
              wicketType: responsePayload.delivery.wicket_type,
              fielderName: responsePayload.delivery.fielder_name,
            })} ${aiLine}`
          : aiLine;

      await pool.query(
        `UPDATE deliveries SET commentary = $1 WHERE id = $2`,
        [finalLine, responsePayload.delivery.id]
      );
      responsePayload.delivery.commentary = finalLine;
    }
  }
  await publishMatchEvent(matchId, { type: 'delivery', ...responsePayload });

  if (overCompleted) {
    await publishMatchEvent(matchId, {
      type: 'over_complete',
      over_number: responsePayload.delivery.over_number,
      innings_number: responsePayload.snapshot.innings_number,
      snapshot: responsePayload.snapshot,
    });
    await settleOverPredictions(
      matchId,
      responsePayload.delivery.innings_id,
      responsePayload.snapshot.innings_number,
      responsePayload.delivery.over_number
    );
  }

  if (matchCompleted || responsePayload.snapshot.status === 'break') {
    await publishMatchEvent(matchId, {
      type: 'match_status',
      status: responsePayload.snapshot.status,
      status_text: responsePayload.snapshot.status_text,
      snapshot: responsePayload.snapshot,
    });
  }

  res.status(201).json(responsePayload);
});

// PATCH /api/admin/matches/:id/status
adminRouter.patch('/matches/:id/status', async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    if (!matchId) {
      return res.status(400).json({ error: 'Invalid match id' });
    }

    const status = String(req.body?.status || '').trim().toLowerCase();
    if (!ALLOWED_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const statusText = req.body?.status_text !== undefined
      ? String(req.body.status_text).trim().slice(0, 255)
      : null;

    const { rows: [updated] } = await pool.query(
      `UPDATE matches
       SET status = $1,
           status_text = COALESCE($2, status_text),
           updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [status, statusText, matchId]
    );

    if (!updated) {
      return res.status(404).json({ error: 'Match not found' });
    }

    await publishMatchEvent(matchId, {
      type: 'match_status',
      status: updated.status,
      status_text: updated.status_text,
      last_seq: updated.last_seq,
    });

    res.json({ match: updated });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/matches/:id/innings  (starts 2nd innings)
adminRouter.post('/matches/:id/innings', async (req, res, next) => {
  const matchId = parseId(req.params.id);
  if (!matchId) {
    return res.status(400).json({ error: 'Invalid match id' });
  }

  const strikerId = parseId(req.body?.striker_id);
  const nonStrikerId = parseId(req.body?.non_striker_id);
  const bowlerId = parseId(req.body?.current_bowler_id);
  if (!strikerId || !nonStrikerId || !bowlerId) {
    return res.status(400).json({
      error: 'striker_id, non_striker_id, and current_bowler_id are required',
    });
  }

  const client = await pool.connect();
  let innings2;
  let updatedMatch;

  try {
    await client.query('BEGIN');

    const { rows: [match] } = await client.query(
      `SELECT * FROM matches WHERE id = $1 FOR UPDATE`,
      [matchId]
    );
    if (!match) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Match not found' });
    }

    const { rows: [inn1] } = await client.query(
      `SELECT * FROM innings WHERE match_id = $1 AND innings_number = 1`,
      [matchId]
    );
    if (!inn1) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'First innings does not exist yet' });
    }

    const battingPool = await fetchTeamOrXiPool(client, matchId, inn1.bowling_team_id);
    const bowlingPool = await fetchTeamOrXiPool(client, matchId, inn1.batting_team_id);
    assertValidOpeners({ strikerId, nonStrikerId, bowlerId, battingPool, bowlingPool });

    const targetRuns = Number(inn1.runs) + 1;

    const { rows: [created] } = await client.query(
      `INSERT INTO innings (
         match_id, innings_number, batting_team_id, bowling_team_id,
         target_runs, striker_id, non_striker_id, current_bowler_id
       ) VALUES ($1, 2, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        matchId,
        inn1.bowling_team_id,
        inn1.batting_team_id,
        targetRuns,
        strikerId,
        nonStrikerId,
        bowlerId,
      ]
    );
    innings2 = created;

    const { rows: [m] } = await client.query(
      `UPDATE matches
       SET current_innings = 2,
           status = 'live',
           status_text = $1,
           updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [`2nd innings started - Target ${targetRuns}`, matchId]
    );
    updatedMatch = m;

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.status) {
      return res.status(err.status).json({ error: err.message });
    }
    if (err.code === '23505') {
      return res.status(409).json({ error: '2nd innings already exists' });
    }
    return next(err);
  } finally {
    client.release();
  }

  await publishMatchEvent(matchId, {
    type: 'match_status',
    status: updatedMatch.status,
    status_text: updatedMatch.status_text,
    innings_number: 2,
    target_runs: innings2.target_runs,
  });

  res.status(201).json({ match: updatedMatch, innings: innings2 });
});

// ─── Step 20: Create Match, Manage Playing XI & Start Match ───

function defaultOversForFormat(format) {
  const f = String(format || 'T20').toUpperCase();
  if (f === 'ODI') return 50;
  if (f === 'T10') return 10;
  return 20;
}

async function normalizeLineup(client, rawLineup, teamId, autoFill = true) {
  if (rawLineup === undefined || rawLineup === null) {
    if (!autoFill) {
      const err = new Error('Lineup array is required');
      err.status = 400;
      throw err;
    }
    const { rows } = await client.query(
      `SELECT id, role
       FROM players
       WHERE team_id = $1
       ORDER BY jersey_number ASC NULLS LAST, id ASC
       LIMIT 11`,
      [teamId]
    );
    const keeperIdx = rows.findIndex((p) => p.role === 'wicket_keeper');
    return rows.map((p, idx) => ({
      player_id: String(p.id),
      batting_order: idx + 1,
      is_captain: idx === 0,
      is_wicket_keeper: keeperIdx !== -1 ? idx === keeperIdx : false,
    }));
  }

  if (!Array.isArray(rawLineup) || rawLineup.length < 1 || rawLineup.length > 11) {
    const err = new Error('Lineup must be an array of 1 to 11 players');
    err.status = 400;
    throw err;
  }

  const seen = new Set();
  const parsed = rawLineup.map((item, idx) => {
    const isObj = typeof item === 'object' && item !== null;
    const pid = parseId(isObj ? item.player_id : item);
    if (!pid) {
      const err = new Error(`Invalid player_id at lineup position ${idx + 1}`);
      err.status = 400;
      throw err;
    }
    if (seen.has(pid)) {
      const err = new Error(`Duplicate player_id (${pid}) in lineup`);
      err.status = 400;
      throw err;
    }
    seen.add(pid);
    return {
      player_id: pid,
      batting_order: idx + 1,
      is_captain: isObj ? Boolean(item.is_captain) : false,
      is_wicket_keeper: isObj ? Boolean(item.is_wicket_keeper) : false,
    };
  });

  const ids = parsed.map((p) => p.player_id);
  const { rows: dbPlayers } = await client.query(
    `SELECT id, team_id FROM players WHERE id = ANY($1::bigint[])`,
    [ids]
  );
  const dbMap = new Map(dbPlayers.map((p) => [String(p.id), String(p.team_id)]));

  for (const entry of parsed) {
    const ownerTeam = dbMap.get(entry.player_id);
    if (!ownerTeam) {
      const err = new Error(`Player ${entry.player_id} does not exist`);
      err.status = 400;
      throw err;
    }
    if (ownerTeam !== String(teamId)) {
      const err = new Error(`Player ${entry.player_id} does not belong to team ${teamId}`);
      err.status = 400;
      throw err;
    }
  }

  return parsed;
}

async function saveTeamLineup(client, matchId, teamId, lineup) {
  await client.query(
    `DELETE FROM match_lineups WHERE match_id = $1 AND team_id = $2`,
    [matchId, teamId]
  );

  for (const entry of lineup) {
    await client.query(
      `INSERT INTO match_lineups (
         match_id, team_id, player_id, batting_order, is_captain, is_wicket_keeper
       ) VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        matchId,
        teamId,
        entry.player_id,
        entry.batting_order,
        entry.is_captain,
        entry.is_wicket_keeper,
      ]
    );
  }
}

// POST /api/admin/matches  (create new match + Playing XIs)
adminRouter.post('/matches', async (req, res, next) => {
  const title = String(req.body?.title || '').trim().slice(0, 160);
  const venue = String(req.body?.venue || '').trim().slice(0, 160);
  const format = String(req.body?.format || 'T20').trim().toUpperCase().slice(0, 20);
  const teamAId = parseId(req.body?.team_a_id);
  const teamBId = parseId(req.body?.team_b_id);

  if (!title || !venue || !teamAId || !teamBId) {
    return res.status(400).json({
      error: 'title, venue, team_a_id, and team_b_id are required',
    });
  }
  if (teamAId === teamBId) {
    return res.status(400).json({ error: 'team_a_id and team_b_id must be different teams' });
  }

  const totalOvers =
    req.body?.total_overs === undefined || req.body?.total_overs === ''
      ? defaultOversForFormat(format)
      : Number(req.body.total_overs);
  if (!Number.isInteger(totalOvers) || totalOvers < 1 || totalOvers > 50) {
    return res.status(400).json({ error: 'total_overs must be an integer between 1 and 50' });
  }

  let scheduledAt = new Date().toISOString();
  if (req.body?.scheduled_at) {
    const parsedDate = new Date(req.body.scheduled_at);
    if (Number.isNaN(parsedDate.getTime())) {
      return res.status(400).json({ error: 'Invalid scheduled_at date' });
    }
    scheduledAt = parsedDate.toISOString();
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: teams } = await client.query(
      `SELECT id, name, short_name FROM teams WHERE id IN ($1, $2)`,
      [teamAId, teamBId]
    );
    if (teams.length !== 2) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'One or both teams do not exist' });
    }

    const lineupA = await normalizeLineup(client, req.body?.team_a_lineup, teamAId, true);
    const lineupB = await normalizeLineup(client, req.body?.team_b_lineup, teamBId, true);

    const { rows: [match] } = await client.query(
      `INSERT INTO matches (
         title, format, venue, team_a_id, team_b_id, total_overs,
         status, status_text, current_innings, last_seq, scheduled_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 'upcoming', 'Upcoming - Toss awaited', 1, 0, $7)
       RETURNING *`,
      [title, format, venue, teamAId, teamBId, totalOvers, scheduledAt]
    );

    await saveTeamLineup(client, match.id, teamAId, lineupA);
    await saveTeamLineup(client, match.id, teamBId, lineupB);

    await client.query('COMMIT');

    res.status(201).json({
      match,
      lineups: {
        team_a_count: lineupA.length,
        team_b_count: lineupB.length,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.status === 400) {
      return res.status(400).json({ error: err.message });
    }
    next(err);
  } finally {
    client.release();
  }
});

// PUT /api/admin/matches/:id/lineups  (replace Playing XI for one or both teams)
adminRouter.put('/matches/:id/lineups', async (req, res, next) => {
  const matchId = parseId(req.params.id);
  if (!matchId) {
    return res.status(400).json({ error: 'Invalid match id' });
  }

  const client = await pool.connect();
  const updatedTeams = [];

  try {
    await client.query('BEGIN');

    const { rows: [match] } = await client.query(
      `SELECT id, team_a_id, team_b_id FROM matches WHERE id = $1 FOR UPDATE`,
      [matchId]
    );
    if (!match) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Match not found' });
    }

    if (req.body?.team_id !== undefined) {
      const teamId = parseId(req.body.team_id);
      if (
        !teamId ||
        (teamId !== String(match.team_a_id) && teamId !== String(match.team_b_id))
      ) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'team_id must be one of the teams in this match' });
      }
      const lineup = await normalizeLineup(client, req.body?.players, teamId, false);
      await saveTeamLineup(client, matchId, teamId, lineup);
      updatedTeams.push(teamId);
    } else {
      if (req.body?.team_a_lineup !== undefined) {
        const lineupA = await normalizeLineup(client, req.body.team_a_lineup, match.team_a_id, false);
        await saveTeamLineup(client, matchId, match.team_a_id, lineupA);
        updatedTeams.push(String(match.team_a_id));
      }
      if (req.body?.team_b_lineup !== undefined) {
        const lineupB = await normalizeLineup(client, req.body.team_b_lineup, match.team_b_id, false);
        await saveTeamLineup(client, matchId, match.team_b_id, lineupB);
        updatedTeams.push(String(match.team_b_id));
      }
      if (updatedTeams.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: 'Provide team_id + players, or team_a_lineup / team_b_lineup',
        });
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.status === 400) {
      return res.status(400).json({ error: err.message });
    }
    return next(err);
  } finally {
    client.release();
  }

  await publishMatchEvent(matchId, {
    type: 'lineup_updated',
    updated_teams: updatedTeams,
  });

  res.json({ ok: true, match_id: matchId, updated_teams: updatedTeams });
});

// POST /api/admin/matches/:id/start  (toss + create Innings 1 + go live)
adminRouter.post('/matches/:id/start', async (req, res, next) => {
  const matchId = parseId(req.params.id);
  if (!matchId) {
    return res.status(400).json({ error: 'Invalid match id' });
  }

  const tossWinnerId = parseId(req.body?.toss_winner_id);
  const tossDecision = String(req.body?.toss_decision || '').trim().toLowerCase();
  const strikerId = parseId(req.body?.striker_id);
  const nonStrikerId = parseId(req.body?.non_striker_id);
  const bowlerId = parseId(req.body?.current_bowler_id);

  if (!tossWinnerId || !['bat', 'bowl'].includes(tossDecision)) {
    return res.status(400).json({
      error: "toss_winner_id and toss_decision ('bat' or 'bowl') are required",
    });
  }
  if (!strikerId || !nonStrikerId || !bowlerId) {
    return res.status(400).json({
      error: 'striker_id, non_striker_id, and current_bowler_id are required',
    });
  }
  if (strikerId === nonStrikerId) {
    return res.status(400).json({ error: 'striker_id and non_striker_id must be different players' });
  }

  const client = await pool.connect();
  let updatedMatch;
  let innings1;

  try {
    await client.query('BEGIN');

    const { rows: [match] } = await client.query(
      `SELECT * FROM matches WHERE id = $1 FOR UPDATE`,
      [matchId]
    );
    if (!match) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Match not found' });
    }

    const teamA = String(match.team_a_id);
    const teamB = String(match.team_b_id);
    if (tossWinnerId !== teamA && tossWinnerId !== teamB) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'toss_winner_id must be one of the teams in this match' });
    }

    const otherTeam = tossWinnerId === teamA ? teamB : teamA;
    const battingTeamId = tossDecision === 'bat' ? tossWinnerId : otherTeam;
    const bowlingTeamId = tossDecision === 'bat' ? otherTeam : tossWinnerId;

    const battingPool = await fetchTeamOrXiPool(client, matchId, battingTeamId);
    const bowlingPool = await fetchTeamOrXiPool(client, matchId, bowlingTeamId);
    assertValidOpeners({ strikerId, nonStrikerId, bowlerId, battingPool, bowlingPool });

    const { rows: teams } = await client.query(
      `SELECT id, short_name FROM teams WHERE id IN ($1, $2)`,
      [battingTeamId, bowlingTeamId]
    );
    const batShort =
      teams.find((t) => String(t.id) === battingTeamId)?.short_name || 'BAT';

    const { rows: [createdInn] } = await client.query(
      `INSERT INTO innings (
         match_id, innings_number, batting_team_id, bowling_team_id,
         striker_id, non_striker_id, current_bowler_id
       ) VALUES ($1, 1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [matchId, battingTeamId, bowlingTeamId, strikerId, nonStrikerId, bowlerId]
    );
    innings1 = createdInn;

    const { rows: [m] } = await client.query(
      `UPDATE matches
       SET toss_winner_id = $1,
           toss_decision = $2,
           current_innings = 1,
           status = 'live',
           status_text = $3,
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [tossWinnerId, tossDecision, `${batShort} 0/0 (0.0 ov) - Live`, matchId]
    );
    updatedMatch = m;

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.status) {
      return res.status(err.status).json({ error: err.message });
    }
    if (err.code === '23505') {
      return res.status(409).json({ error: 'First innings already exists for this match' });
    }
    return next(err);
  } finally {
    client.release();
  }

  await publishMatchEvent(matchId, {
    type: 'match_status',
    status: updatedMatch.status,
    status_text: updatedMatch.status_text,
    innings_number: 1,
  });

  res.status(201).json({ match: updatedMatch, innings: innings1 });
});

// PUT /api/admin/matches/:id/field-map  (save fielder positions for an over)
adminRouter.put('/matches/:id/field-map', async (req, res, next) => {
  const matchId = parseId(req.params.id);
  if (!matchId) {
    return res.status(400).json({ error: 'Invalid match id' });
  }

  const overNumber = Number(req.body?.over_number);
  if (!Number.isInteger(overNumber) || overNumber < 1 || overNumber > 50) {
    return res.status(400).json({ error: 'over_number must be an integer between 1 and 50' });
  }

  const presetName = String(req.body?.preset_name || 'Custom').trim().slice(0, 50) || 'Custom';
  const rawPositions = req.body?.positions;
  if (!Array.isArray(rawPositions) || rawPositions.length < 1 || rawPositions.length > 11) {
    return res.status(400).json({ error: 'positions must be an array of 1 to 11 fielders' });
  }

  const positions = [];
  for (const item of rawPositions) {
    if (
      !item ||
      typeof item !== 'object' ||
      item.x === '' ||
      item.x === null ||
      item.y === '' ||
      item.y === null
    ) {
      return res.status(400).json({
        error: 'Each fielder needs numeric x and y coordinates between 0 and 100',
      });
    }
    const x = Number(item.x);
    const y = Number(item.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 100 || y < 0 || y > 100) {
      return res.status(400).json({ error: 'Fielder coordinates must be between 0 and 100' });
    }
    const rawPid = item?.player_id;
    const hasPid = rawPid !== undefined && rawPid !== null && String(rawPid).trim() !== '';
    const playerId = hasPid ? parseId(rawPid) : null;
    if (hasPid && !playerId) {
      return res.status(400).json({ error: 'Invalid player_id in field map positions' });
    }
    const role = ['bowler', 'wk', 'fielder'].includes(item?.role) ? item.role : 'fielder';
    positions.push({
      id: String(item?.id || `f-${positions.length + 1}`).slice(0, 32),
      label: String(item?.label || role.toUpperCase()).trim().slice(0, 28),
      role,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      player_id: playerId,
    });
  }

  const client = await pool.connect();
  let saved;
  try {
    await client.query('BEGIN');

    const { rows: [match] } = await client.query(
      `SELECT id, current_innings, total_overs FROM matches WHERE id = $1`,
      [matchId]
    );
    if (!match) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Match not found' });
    }
    if (overNumber > Number(match.total_overs)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `over_number cannot exceed match total_overs (${match.total_overs})`,
      });
    }

    const inningsNumber =
      req.body?.innings_number !== undefined
        ? Number(req.body.innings_number)
        : Number(match.current_innings);
    if (!Number.isInteger(inningsNumber) || inningsNumber < 1 || inningsNumber > 2) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'innings_number must be 1 or 2' });
    }

    const { rows: [innings] } = await client.query(
      `SELECT id, innings_number, bowling_team_id
       FROM innings
       WHERE match_id = $1 AND innings_number = $2`,
      [matchId, inningsNumber]
    );
    if (!innings) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Innings not found for this match' });
    }

    const assignedPlayerIds = positions.map((p) => p.player_id).filter(Boolean);
    if (assignedPlayerIds.length > 0) {
      if (new Set(assignedPlayerIds).size !== assignedPlayerIds.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: 'Same player cannot be placed in two field positions',
        });
      }
      const bowlingPool = await fetchTeamOrXiPool(client, matchId, innings.bowling_team_id);
      for (const pid of assignedPlayerIds) {
        if (!bowlingPool.has(pid)) {
          await client.query('ROLLBACK');
          return res.status(400).json({
            error: `Player #${pid} is not in the bowling team Playing XI`,
          });
        }
      }
    }

    const { rows: [row] } = await client.query(
      `INSERT INTO over_field_maps (match_id, innings_id, over_number, preset_name, positions, updated_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, NOW())
       ON CONFLICT (innings_id, over_number)
       DO UPDATE SET
         preset_name = EXCLUDED.preset_name,
         positions = EXCLUDED.positions,
         updated_at = NOW()
       RETURNING *`,
      [matchId, innings.id, overNumber, presetName, JSON.stringify(positions)]
    );

    await client.query('COMMIT');
    saved = { ...row, innings_number: Number(innings.innings_number) };
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }

  await publishMatchEvent(matchId, {
    type: 'field_map_updated',
    field_map: saved,
  });

  res.json({ field_map: saved });
});