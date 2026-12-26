import { Router } from 'express';
import { pool } from '../db/pool.js';
import { demoSim } from '../demo/ballSimulator.js';

export const matchesRouter = Router();

const ALLOWED_STATUSES = new Set(['upcoming', 'live', 'break', 'completed']);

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

function formatDismissal(d) {
  const wt = String(d.wicket_type || '').toLowerCase();
  const bowler = d.bowler_name || 'Bowler';
  const fielder = d.fielder_name || '';
  if (wt === 'bowled') return `b ${bowler}`;
  if (wt === 'lbw') return `lbw b ${bowler}`;
  if (wt === 'caught') {
    if (fielder) {
      return fielder === bowler ? `c & b ${bowler}` : `c ${fielder} b ${bowler}`;
    }
    return `caught b ${bowler}`;
  }
  if (wt === 'stumped') return fielder ? `st ${fielder} b ${bowler}` : `st b ${bowler}`;
  if (wt === 'hit_wicket') return `hit wicket b ${bowler}`;
  if (wt === 'run_out') return fielder ? `run out (${fielder})` : 'run out';
  return `${wt.replace(/_/g, ' ') || 'out'} b ${bowler}`;
}

// GET /api/matches?status=
matchesRouter.get('/', async (req, res, next) => {
  try {
    const params = [];
    let whereClause = '';

    if (req.query.status !== undefined) {
      const status = String(req.query.status).trim().toLowerCase();
      if (!ALLOWED_STATUSES.has(status)) {
        return res.status(400).json({ error: 'Invalid status filter' });
      }
      params.push(status);
      whereClause = 'WHERE m.status = $1';
    }

    const { rows } = await pool.query(
      `SELECT
         m.*,
         ta.name AS team_a_name,
         ta.short_name AS team_a_short,
         tb.name AS team_b_name,
         tb.short_name AS team_b_short,
         i.batting_team_id,
         i.runs AS current_runs,
         i.wickets AS current_wickets,
         i.legal_balls AS current_legal_balls,
         i.extras AS current_extras,
         i.target_runs
       FROM matches m
       JOIN teams ta ON ta.id = m.team_a_id
       JOIN teams tb ON tb.id = m.team_b_id
       LEFT JOIN innings i
         ON i.match_id = m.id AND i.innings_number = m.current_innings
       ${whereClause}
       ORDER BY
         CASE m.status
           WHEN 'live' THEN 1
           WHEN 'break' THEN 2
           WHEN 'upcoming' THEN 3
           ELSE 4
         END,
         m.scheduled_at ASC`,
      params
    );

    const matches = rows.map((row) => ({
      ...row,
      current_overs:
        row.current_legal_balls !== null ? formatOvers(row.current_legal_balls) : null,
      current_run_rate:
        row.current_legal_balls !== null
          ? calcRunRate(row.current_runs, row.current_legal_balls)
          : null,
    }));

    const statusFilter =
      req.query.status !== undefined
        ? String(req.query.status).trim().toLowerCase()
        : null;
    if (!statusFilter || statusFilter === 'live') {
      matches.unshift(demoSim.getSummary());
    }

    res.json({ matches });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id
matchesRouter.get('/:id', async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    if (!matchId) {
      return res.status(400).json({ error: 'Invalid match id' });
    }

    const { rows: [match] } = await pool.query(
      `SELECT
         m.*,
         ta.name AS team_a_name,
         ta.short_name AS team_a_short,
         tb.name AS team_b_name,
         tb.short_name AS team_b_short,
         tw.short_name AS toss_winner_short,
         wt.short_name AS winner_short
       FROM matches m
       JOIN teams ta ON ta.id = m.team_a_id
       JOIN teams tb ON tb.id = m.team_b_id
       LEFT JOIN teams tw ON tw.id = m.toss_winner_id
       LEFT JOIN teams wt ON wt.id = m.winner_team_id
       WHERE m.id = $1`,
      [matchId]
    );

    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const { rows: inningsRows } = await pool.query(
      `SELECT
         i.*,
         bt.name AS batting_team_name,
         bt.short_name AS batting_team_short,
         bwt.name AS bowling_team_name,
         bwt.short_name AS bowling_team_short,
         s.name AS striker_name,
         ns.name AS non_striker_name,
         cb.name AS current_bowler_name
       FROM innings i
       JOIN teams bt ON bt.id = i.batting_team_id
       JOIN teams bwt ON bwt.id = i.bowling_team_id
       LEFT JOIN players s ON s.id = i.striker_id
       LEFT JOIN players ns ON ns.id = i.non_striker_id
       LEFT JOIN players cb ON cb.id = i.current_bowler_id
       WHERE i.match_id = $1
       ORDER BY i.innings_number ASC`,
      [matchId]
    );

    const innings = inningsRows.map((inn) => ({
      ...inn,
      overs: formatOvers(inn.legal_balls),
      run_rate: calcRunRate(inn.runs, inn.legal_balls),
    }));

    const { rows: recentDeliveries } = await pool.query(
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
         d.fielder_id,
         fl.name AS fielder_name,
         d.pitch_zone,
         d.shot_zone,
         d.commentary,
         d.created_at
       FROM deliveries d
       JOIN innings i ON i.id = d.innings_id
       JOIN players bat ON bat.id = d.batsman_id
       JOIN players bowl ON bowl.id = d.bowler_id
       LEFT JOIN players dp ON dp.id = d.dismissed_player_id
       LEFT JOIN players fl ON fl.id = d.fielder_id
       WHERE d.match_id = $1
       ORDER BY d.seq DESC
       LIMIT 12`,
      [matchId]
    );

    res.json({
      match,
      innings,
      recent_deliveries: recentDeliveries,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/deliveries?sinceSeq=0&limit=50&over=
matchesRouter.get('/:id/deliveries', async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    if (!matchId) {
      return res.status(400).json({ error: 'Invalid match id' });
    }

    const sinceSeqRaw = req.query.sinceSeq ?? '0';
    if (!/^\d+$/.test(String(sinceSeqRaw))) {
      return res.status(400).json({ error: 'sinceSeq must be a non-negative integer' });
    }
    const sinceSeq = String(sinceSeqRaw);

    const limitRaw = req.query.limit ?? '50';
    const limit = Number(limitRaw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      return res.status(400).json({ error: 'limit must be an integer between 1 and 200' });
    }

    const { rows: [match] } = await pool.query(
      `SELECT id, last_seq FROM matches WHERE id = $1`,
      [matchId]
    );
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const params = [matchId, sinceSeq];
    const conditions = ['d.match_id = $1', 'd.seq > $2'];

    if (req.query.over !== undefined) {
      if (!/^\d+$/.test(String(req.query.over))) {
        return res.status(400).json({ error: 'over must be a positive integer' });
      }
      params.push(Number(req.query.over));
      conditions.push(`d.over_number = $${params.length}`);
    }

    params.push(limit);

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
         d.fielder_id,
         fl.name AS fielder_name,
         d.pitch_zone,
         d.shot_zone,
         d.commentary,
         d.created_at
       FROM deliveries d
       JOIN innings i ON i.id = d.innings_id
       JOIN players bat ON bat.id = d.batsman_id
       JOIN players bowl ON bowl.id = d.bowler_id
       LEFT JOIN players dp ON dp.id = d.dismissed_player_id
       LEFT JOIN players fl ON fl.id = d.fielder_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY d.seq ASC
       LIMIT $${params.length}`,
      params
    );

    res.json({
      match_id: match.id,
      last_seq: match.last_seq,
      count: deliveries.length,
      deliveries,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/lineups
matchesRouter.get('/:id/balls', async (req, res, next) => {
  try {
    const since = String(req.query.since ?? '0');
    if (!/^\d+$/.test(req.params.id) || !/^\d+$/.test(since)) return res.status(400).json({ error: 'Invalid id or since' });
    const { rows } = await pool.query('SELECT * FROM deliveries WHERE match_id = $1 AND seq > $2 ORDER BY seq', [req.params.id, since]);
    res.json({ balls: rows.map((d) => ({ ...d, type: 'ball', seq: Number(d.seq) })) });
  } catch (err) {
    next(err);
  }
});

matchesRouter.get('/:id/lineups', async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    if (!matchId) {
      return res.status(400).json({ error: 'Invalid match id' });
    }

    const { rows: [match] } = await pool.query(
      `SELECT
         m.id,
         m.title,
         m.format,
         m.venue,
         m.total_overs,
         m.status,
         m.status_text,
         m.team_a_id,
         ta.name AS team_a_name,
         ta.short_name AS team_a_short,
         m.team_b_id,
         tb.name AS team_b_name,
         tb.short_name AS team_b_short,
         tw.short_name AS toss_winner_short,
         m.toss_decision
       FROM matches m
       JOIN teams ta ON ta.id = m.team_a_id
       JOIN teams tb ON tb.id = m.team_b_id
       LEFT JOIN teams tw ON tw.id = m.toss_winner_id
       WHERE m.id = $1`,
      [matchId]
    );

    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const { rows } = await pool.query(
      `SELECT
         ml.team_id,
         ml.player_id,
         ml.batting_order,
         ml.is_captain,
         ml.is_wicket_keeper,
         p.name,
         p.role,
         p.jersey_number,
         p.economy_rate,
         t.short_name AS team_short_name
       FROM match_lineups ml
       JOIN players p ON p.id = ml.player_id
       JOIN teams t ON t.id = ml.team_id
       WHERE ml.match_id = $1
       ORDER BY ml.team_id ASC, ml.batting_order ASC`,
      [matchId]
    );

    const teamAPlayers = rows.filter((r) => String(r.team_id) === String(match.team_a_id));
    const teamBPlayers = rows.filter((r) => String(r.team_id) === String(match.team_b_id));

    res.json({
      match,
      team_a: {
        id: match.team_a_id,
        name: match.team_a_name,
        short_name: match.team_a_short,
        players: teamAPlayers,
      },
      team_b: {
        id: match.team_b_id,
        name: match.team_b_name,
        short_name: match.team_b_short,
        players: teamBPlayers,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/scorecard
matchesRouter.get('/:id/scorecard', async (req, res, next) => {
  try {
    const matchId = parseId(req.params.id);
    if (!matchId) {
      return res.status(400).json({ error: 'Invalid match id' });
    }

    const { rows: [match] } = await pool.query(
      `SELECT
         m.*,
         ta.name AS team_a_name,
         ta.short_name AS team_a_short,
         tb.name AS team_b_name,
         tb.short_name AS team_b_short,
         tw.short_name AS toss_winner_short,
         wt.short_name AS winner_short
       FROM matches m
       JOIN teams ta ON ta.id = m.team_a_id
       JOIN teams tb ON tb.id = m.team_b_id
       LEFT JOIN teams tw ON tw.id = m.toss_winner_id
       LEFT JOIN teams wt ON wt.id = m.winner_team_id
       WHERE m.id = $1`,
      [matchId]
    );

    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const [inningsRes, deliveriesRes, lineupsRes] = await Promise.all([
      pool.query(
        `SELECT
           i.*,
           bt.name AS batting_team_name,
           bt.short_name AS batting_team_short,
           bwt.name AS bowling_team_name,
           bwt.short_name AS bowling_team_short,
           s.name AS striker_name,
           ns.name AS non_striker_name,
           cb.name AS current_bowler_name
         FROM innings i
         JOIN teams bt ON bt.id = i.batting_team_id
         JOIN teams bwt ON bwt.id = i.bowling_team_id
         LEFT JOIN players s ON s.id = i.striker_id
         LEFT JOIN players ns ON ns.id = i.non_striker_id
         LEFT JOIN players cb ON cb.id = i.current_bowler_id
         WHERE i.match_id = $1
         ORDER BY i.innings_number ASC`,
        [matchId]
      ),
      pool.query(
        `SELECT
           d.*,
           bat.name AS batsman_name,
           bowl.name AS bowler_name,
           dp.name AS dismissed_player_name,
           fl.name AS fielder_name
         FROM deliveries d
         JOIN players bat ON bat.id = d.batsman_id
         JOIN players bowl ON bowl.id = d.bowler_id
         LEFT JOIN players dp ON dp.id = d.dismissed_player_id
         LEFT JOIN players fl ON fl.id = d.fielder_id
         WHERE d.match_id = $1
         ORDER BY d.seq ASC`,
        [matchId]
      ),
      pool.query(
        `SELECT
           ml.team_id,
           ml.player_id,
           ml.batting_order,
           ml.is_captain,
           ml.is_wicket_keeper,
           p.name,
           p.role,
           p.jersey_number
         FROM match_lineups ml
         JOIN players p ON p.id = ml.player_id
         WHERE ml.match_id = $1
         ORDER BY ml.team_id ASC, ml.batting_order ASC`,
        [matchId]
      ),
    ]);

    const lineupByPlayer = new Map();
    for (const l of lineupsRes.rows) {
      lineupByPlayer.set(String(l.player_id), l);
    }

    const scorecard = inningsRes.rows.map((inn) => {
      const balls = deliveriesRes.rows.filter((d) => String(d.innings_id) === String(inn.id));

      const battingMap = new Map();
      const ensureBatter = (playerId, name) => {
        const key = String(playerId);
        if (!battingMap.has(key)) {
          const meta = lineupByPlayer.get(key);
          battingMap.set(key, {
            player_id: key,
            name: name || meta?.name || 'Batter',
            is_captain: Boolean(meta?.is_captain),
            is_wicket_keeper: Boolean(meta?.is_wicket_keeper),
            runs: 0,
            balls: 0,
            fours: 0,
            sixes: 0,
            is_out: false,
            dismissal_text: 'not out',
          });
        }
        return battingMap.get(key);
      };

      const bowlingMap = new Map();
      const ensureBowler = (playerId, name) => {
        const key = String(playerId);
        if (!bowlingMap.has(key)) {
          const meta = lineupByPlayer.get(key);
          bowlingMap.set(key, {
            player_id: key,
            name: name || meta?.name || 'Bowler',
            is_captain: Boolean(meta?.is_captain),
            is_wicket_keeper: Boolean(meta?.is_wicket_keeper),
            legal_balls: 0,
            runs_conceded: 0,
            wickets: 0,
            dots: 0,
            wides: 0,
            no_balls: 0,
            maidens: 0,
          });
        }
        return bowlingMap.get(key);
      };

      const extrasBreakdown = {
        total: 0,
        wides: 0,
        no_balls: 0,
        byes: 0,
        leg_byes: 0,
        penalties: 0,
      };

      const fallOfWickets = [];
      const bowlerOversMap = new Map();
      const overTotalsMap = new Map();

      let runningRuns = 0;
      let runningWickets = 0;
      let runningLegalBalls = 0;

      for (const d of balls) {
        const batRuns = Number(d.runs_bat) || 0;
        const ex = Number(d.extras) || 0;
        const isWide = d.extra_type === 'wide';
        const isNoBall = d.extra_type === 'no_ball';
        const bowlerCharge = batRuns + (isWide || isNoBall ? ex : 0);

        // Batting update
        const batter = ensureBatter(d.batsman_id, d.batsman_name);
        batter.runs += batRuns;
        if (!isWide) batter.balls += 1;
        if (batRuns === 4) batter.fours += 1;
        if (batRuns === 6) batter.sixes += 1;

        // Bowling update
        const bowler = ensureBowler(d.bowler_id, d.bowler_name);
        bowler.runs_conceded += bowlerCharge;
        if (d.is_legal_ball) {
          bowler.legal_balls += 1;
          if (bowlerCharge === 0) bowler.dots += 1;
        }
        if (isWide) bowler.wides += ex;
        if (isNoBall) bowler.no_balls += 1;

        const wt = String(d.wicket_type || '').toLowerCase();
        if (d.is_wicket && wt !== 'run_out') {
          bowler.wickets += 1;
        }

        // Track bowler overs for maidens
        const boKey = `${d.bowler_id}:${d.over_number}`;
        if (!bowlerOversMap.has(boKey)) {
          bowlerOversMap.set(boKey, { bowlerId: String(d.bowler_id), legalBalls: 0, runs: 0 });
        }
        const bo = bowlerOversMap.get(boKey);
        if (d.is_legal_ball) bo.legalBalls += 1;
        bo.runs += bowlerCharge;

        // Extras breakdown
        if (ex > 0) {
          extrasBreakdown.total += ex;
          if (isWide) extrasBreakdown.wides += ex;
          else if (isNoBall) extrasBreakdown.no_balls += ex;
          else if (d.extra_type === 'bye') extrasBreakdown.byes += ex;
          else if (d.extra_type === 'leg_bye') extrasBreakdown.leg_byes += ex;
          else if (d.extra_type === 'penalty') extrasBreakdown.penalties += ex;
        }

        // Running totals + FOW
        runningRuns += batRuns + ex;
        if (d.is_legal_ball) runningLegalBalls += 1;

        if (d.is_wicket) {
          runningWickets += 1;
          const outId = String(d.dismissed_player_id || d.batsman_id);
          const outName = d.dismissed_player_name || d.batsman_name;
          const outBatter = ensureBatter(outId, outName);
          outBatter.is_out = true;
          outBatter.dismissal_text = formatDismissal(d);

          fallOfWickets.push({
            wicket_number: runningWickets,
            score: runningRuns,
            over: formatOvers(runningLegalBalls),
            player_id: outId,
            player_name: outName,
            wicket_type: d.wicket_type || 'out',
            fielder_id: d.fielder_id ? String(d.fielder_id) : null,
            fielder_name: d.fielder_name || null,
          });
        }

        // Over-by-over summary (Manhattan / Worm)
        const ovNum = Number(d.over_number);
        if (!overTotalsMap.has(ovNum)) {
          overTotalsMap.set(ovNum, {
            over_number: ovNum,
            runs: 0,
            wickets: 0,
            legal_balls: 0,
            fours: 0,
            sixes: 0,
          });
        }
        const ov = overTotalsMap.get(ovNum);
        ov.runs += batRuns + ex;
        if (d.is_wicket) ov.wickets += 1;
        if (d.is_legal_ball) ov.legal_balls += 1;
        if (batRuns === 4) ov.fours += 1;
        if (batRuns === 6) ov.sixes += 1;
      }

      // Ensure active crease batters appear even before facing a ball
      if (inn.striker_id) ensureBatter(inn.striker_id, inn.striker_name);
      if (inn.non_striker_id) ensureBatter(inn.non_striker_id, inn.non_striker_name);

      // Apply maidens
      for (const bo of bowlerOversMap.values()) {
        if (bo.legalBalls === 6 && bo.runs === 0) {
          const bw = bowlingMap.get(bo.bowlerId);
          if (bw) bw.maidens += 1;
        }
      }

      const batting = [...battingMap.values()].map((b) => ({
        ...b,
        is_on_strike: inn.striker_id ? b.player_id === String(inn.striker_id) : false,
        is_at_crease:
          (inn.striker_id && b.player_id === String(inn.striker_id)) ||
          (inn.non_striker_id && b.player_id === String(inn.non_striker_id)),
        strike_rate: b.balls > 0 ? ((b.runs / b.balls) * 100).toFixed(2) : '0.00',
      }));

      const bowling = [...bowlingMap.values()].map((bw) => ({
        ...bw,
        overs: formatOvers(bw.legal_balls),
        economy:
          bw.legal_balls > 0
            ? (bw.runs_conceded / (bw.legal_balls / 6)).toFixed(2)
            : '0.00',
      }));

      const didNotBat = lineupsRes.rows
        .filter(
          (l) =>
            String(l.team_id) === String(inn.batting_team_id) &&
            !battingMap.has(String(l.player_id))
        )
        .map((l) => ({
          player_id: String(l.player_id),
          name: l.name,
          batting_order: l.batting_order,
          is_captain: Boolean(l.is_captain),
          is_wicket_keeper: Boolean(l.is_wicket_keeper),
        }));

      let cumRuns = 0;
      let cumWkts = 0;
      const overs = [...overTotalsMap.values()]
        .sort((a, b) => a.over_number - b.over_number)
        .map((ov) => {
          cumRuns += ov.runs;
          cumWkts += ov.wickets;
          return {
            ...ov,
            cumulative_runs: cumRuns,
            cumulative_wickets: cumWkts,
          };
        });

      return {
        innings_id: inn.id,
        innings_number: Number(inn.innings_number),
        batting_team_id: inn.batting_team_id,
        batting_team_name: inn.batting_team_name,
        batting_team_short: inn.batting_team_short,
        bowling_team_id: inn.bowling_team_id,
        bowling_team_name: inn.bowling_team_name,
        bowling_team_short: inn.bowling_team_short,
        runs: Number(inn.runs),
        wickets: Number(inn.wickets),
        legal_balls: Number(inn.legal_balls),
        overs: formatOvers(inn.legal_balls),
        run_rate: calcRunRate(inn.runs, inn.legal_balls),
        target_runs: inn.target_runs,
        is_completed: Boolean(inn.is_completed),
        extras: extrasBreakdown,
        batting,
        did_not_bat: didNotBat,
        bowling,
        fall_of_wickets: fallOfWickets,
        overs_summary: overs,
      };
    });

    res.json({
      match,
      innings: scorecard,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/field-maps?innings_number=&over_number=
matchesRouter.get('/:id/field-maps', async (req, res, next) => {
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

    const params = [matchId];
    const conditions = ['fm.match_id = $1'];

    if (req.query.innings_number !== undefined && req.query.innings_number !== '') {
      const innNum = Number(req.query.innings_number);
      if (!Number.isInteger(innNum) || innNum < 1 || innNum > 2) {
        return res.status(400).json({ error: 'innings_number must be 1 or 2' });
      }
      params.push(innNum);
      conditions.push(`i.innings_number = $${params.length}`);
    }

    if (req.query.over_number !== undefined && req.query.over_number !== '') {
      const overNum = Number(req.query.over_number);
      if (!Number.isInteger(overNum) || overNum < 1 || overNum > 50) {
        return res.status(400).json({ error: 'over_number must be an integer between 1 and 50' });
      }
      params.push(overNum);
      conditions.push(`fm.over_number = $${params.length}`);
    }

    const { rows } = await pool.query(
      `SELECT
         fm.*,
         i.innings_number
       FROM over_field_maps fm
       JOIN innings i ON i.id = fm.innings_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY i.innings_number ASC, fm.over_number ASC`,
      params
    );

    const fieldMaps = rows.map((row) => ({
      ...row,
      innings_number: Number(row.innings_number),
      over_number: Number(row.over_number),
    }));

    res.json({
      match_id: String(matchId),
      current_innings: Number(match.current_innings),
      field_maps: fieldMaps,
    });
  } catch (err) {
    next(err);
  }
});