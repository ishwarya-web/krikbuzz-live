// backend/src/demo/ballSimulator.js
export const DEMO_MATCH_ID = 'demo';

const FALLBACK_TEAM_A = {
  id: 'demo-team-a',
  name: 'India Demo XI',
  short_name: 'IND',
  players: [
    { team_id: 'demo-team-a', team_short_name: 'IND', player_id: 'demo-a-1', name: 'R. Sharma', role: 'batsman', batting_order: 1, jersey_number: 45, economy_rate: '0.00', is_captain: true, is_wicket_keeper: false },
    { team_id: 'demo-team-a', team_short_name: 'IND', player_id: 'demo-a-2', name: 'Y. Jaiswal', role: 'batsman', batting_order: 2, jersey_number: 64, economy_rate: '0.00', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-a', team_short_name: 'IND', player_id: 'demo-a-3', name: 'V. Kohli', role: 'batsman', batting_order: 3, jersey_number: 18, economy_rate: '6.20', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-a', team_short_name: 'IND', player_id: 'demo-a-4', name: 'S. Yadav', role: 'batsman', batting_order: 4, jersey_number: 63, economy_rate: '0.00', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-a', team_short_name: 'IND', player_id: 'demo-a-5', name: 'R. Pant', role: 'wicket_keeper', batting_order: 5, jersey_number: 17, economy_rate: '0.00', is_captain: false, is_wicket_keeper: true },
    { team_id: 'demo-team-a', team_short_name: 'IND', player_id: 'demo-a-6', name: 'H. Pandya', role: 'all_rounder', batting_order: 6, jersey_number: 33, economy_rate: '8.15', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-a', team_short_name: 'IND', player_id: 'demo-a-7', name: 'R. Jadeja', role: 'all_rounder', batting_order: 7, jersey_number: 8, economy_rate: '7.10', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-a', team_short_name: 'IND', player_id: 'demo-a-8', name: 'A. Patel', role: 'all_rounder', batting_order: 8, jersey_number: 20, economy_rate: '7.25', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-a', team_short_name: 'IND', player_id: 'demo-a-9', name: 'K. Yadav', role: 'bowler', batting_order: 9, jersey_number: 23, economy_rate: '6.80', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-a', team_short_name: 'IND', player_id: 'demo-a-10', name: 'J. Bumrah', role: 'bowler', batting_order: 10, jersey_number: 93, economy_rate: '6.35', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-a', team_short_name: 'IND', player_id: 'demo-a-11', name: 'M. Siraj', role: 'bowler', batting_order: 11, jersey_number: 73, economy_rate: '7.90', is_captain: false, is_wicket_keeper: false },
  ],
};

const FALLBACK_TEAM_B = {
  id: 'demo-team-b',
  name: 'Australia Demo XI',
  short_name: 'AUS',
  players: [
    { team_id: 'demo-team-b', team_short_name: 'AUS', player_id: 'demo-b-1', name: 'T. Head', role: 'batsman', batting_order: 1, jersey_number: 62, economy_rate: '7.80', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-b', team_short_name: 'AUS', player_id: 'demo-b-2', name: 'M. Marsh', role: 'all_rounder', batting_order: 2, jersey_number: 8, economy_rate: '8.30', is_captain: true, is_wicket_keeper: false },
    { team_id: 'demo-team-b', team_short_name: 'AUS', player_id: 'demo-b-3', name: 'S. Smith', role: 'batsman', batting_order: 3, jersey_number: 49, economy_rate: '0.00', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-b', team_short_name: 'AUS', player_id: 'demo-b-4', name: 'G. Maxwell', role: 'all_rounder', batting_order: 4, jersey_number: 32, economy_rate: '7.55', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-b', team_short_name: 'AUS', player_id: 'demo-b-5', name: 'M. Stoinis', role: 'all_rounder', batting_order: 5, jersey_number: 17, economy_rate: '8.60', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-b', team_short_name: 'AUS', player_id: 'demo-b-6', name: 'J. Inglis', role: 'wicket_keeper', batting_order: 6, jersey_number: 48, economy_rate: '0.00', is_captain: false, is_wicket_keeper: true },
    { team_id: 'demo-team-b', team_short_name: 'AUS', player_id: 'demo-b-7', name: 'T. David', role: 'batsman', batting_order: 7, jersey_number: 85, economy_rate: '0.00', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-b', team_short_name: 'AUS', player_id: 'demo-b-8', name: 'P. Cummins', role: 'bowler', batting_order: 8, jersey_number: 30, economy_rate: '7.85', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-b', team_short_name: 'AUS', player_id: 'demo-b-9', name: 'M. Starc', role: 'bowler', batting_order: 9, jersey_number: 56, economy_rate: '8.25', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-b', team_short_name: 'AUS', player_id: 'demo-b-10', name: 'A. Zampa', role: 'bowler', batting_order: 10, jersey_number: 88, economy_rate: '7.20', is_captain: false, is_wicket_keeper: false },
    { team_id: 'demo-team-b', team_short_name: 'AUS', player_id: 'demo-b-11', name: 'J. Hazlewood', role: 'bowler', batting_order: 11, jersey_number: 38, economy_rate: '7.40', is_captain: false, is_wicket_keeper: false },
  ],
};

// Exact zone IDs expected by HeatMapPanel.jsx
const PITCH_LENGTHS = ['short', 'good', 'full', 'yorker'];
const PITCH_LINES = ['wide_off', 'off', 'middle', 'leg', 'wide_leg'];
const SHOT_ZONES = [
  'long_off',
  'extra_cover',
  'point',
  'third_man',
  'fine_leg',
  'square_leg',
  'mid_wicket',
  'long_on',
];
const BIG_HIT_ZONES = ['long_on', 'long_off', 'mid_wicket', 'square_leg'];

function pickOne(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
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

function formatDismissal(wicketType, bowlerName, fielderName) {
  const wt = String(wicketType || '').toLowerCase();
  if (wt === 'bowled') return `b ${bowlerName}`;
  if (wt === 'lbw') return `lbw b ${bowlerName}`;
  if (wt === 'caught') {
    if (fielderName) {
      return fielderName === bowlerName
        ? `c & b ${bowlerName}`
        : `c ${fielderName} b ${bowlerName}`;
    }
    return `caught b ${bowlerName}`;
  }
  if (wt === 'run_out') return fielderName ? `run out (${fielderName})` : 'run out';
  return `${wt.replace(/_/g, ' ') || 'out'} b ${bowlerName}`;
}

function pickWeightedOutcome() {
  const r = Math.random() * 100;
  if (r < 24) return { runsBat: 0, extras: 0, extraType: null, isWicket: false, legal: true };
  if (r < 52) return { runsBat: 1, extras: 0, extraType: null, isWicket: false, legal: true };
  if (r < 62) return { runsBat: 2, extras: 0, extraType: null, isWicket: false, legal: true };
  if (r < 64) return { runsBat: 3, extras: 0, extraType: null, isWicket: false, legal: true };
  if (r < 77) return { runsBat: 4, extras: 0, extraType: null, isWicket: false, legal: true };
  if (r < 84) return { runsBat: 6, extras: 0, extraType: null, isWicket: false, legal: true };
  if (r < 89) return { runsBat: 0, extras: 1, extraType: 'wide', isWicket: false, legal: false };
  if (r < 92) {
    const batHit = Math.random() < 0.25 ? 4 : Math.random() < 0.4 ? 1 : 0;
    return { runsBat: batHit, extras: 1, extraType: 'no_ball', isWicket: false, legal: false };
  }
  if (r < 95) {
    return {
      runsBat: 0,
      extras: Math.random() < 0.7 ? 1 : 2,
      extraType: Math.random() < 0.5 ? 'bye' : 'leg_bye',
      isWicket: false,
      legal: true,
    };
  }
  const wTypes = ['caught', 'bowled', 'lbw', 'run_out'];
  return {
    runsBat: 0,
    extras: 0,
    extraType: null,
    isWicket: true,
    wicketType: pickOne(wTypes),
    legal: true,
  };
}

function pickZones(outcome) {
  let length;
  let line;

  if (outcome.extraType === 'wide') {
    length = pickOne(['short', 'good', 'full']);
    line = Math.random() < 0.65 ? 'wide_off' : 'wide_leg';
    return { pitch_zone: `${length}_${line}`, shot_zone: null };
  }

  if (outcome.isWicket && (outcome.wicketType === 'bowled' || outcome.wicketType === 'lbw')) {
    length = pickOne(['yorker', 'full', 'good']);
    line = pickOne(['off', 'middle', 'leg']);
    return { pitch_zone: `${length}_${line}`, shot_zone: null };
  }

  length = pickOne(PITCH_LENGTHS);
  line = pickOne(PITCH_LINES);
  const pitch_zone = `${length}_${line}`;

  if (outcome.extraType === 'bye' || outcome.extraType === 'leg_bye') {
    return { pitch_zone, shot_zone: null };
  }
  if (outcome.isWicket && outcome.wicketType === 'caught') {
    return { pitch_zone, shot_zone: pickOne(SHOT_ZONES) };
  }
  if (outcome.runsBat === 6) {
    return { pitch_zone, shot_zone: pickOne(BIG_HIT_ZONES) };
  }
  if (outcome.runsBat > 0) {
    return { pitch_zone, shot_zone: pickOne(SHOT_ZONES) };
  }
  return {
    pitch_zone,
    shot_zone: Math.random() < 0.45 ? pickOne(SHOT_ZONES) : null,
  };
}

function buildCommentary(outcome, batterName, bowlerName, fielderName, overNum, ballInOver) {
  const prefix = `${overNum}.${ballInOver}`;
  if (outcome.isWicket) {
    if (outcome.wicketType === 'bowled') return `${prefix} OUT! ${bowlerName} castles ${batterName}! Timber!`;
    if (outcome.wicketType === 'lbw') return `${prefix} OUT! Plumb LBW! ${bowlerName} traps ${batterName} in front.`;
    if (outcome.wicketType === 'run_out') {
      return `${prefix} OUT! Direct hit from ${fielderName}! ${batterName} is short of the crease.`;
    }
    return fielderName === bowlerName
      ? `${prefix} OUT! Caught & bowled! ${bowlerName} grabs the return catch to dismiss ${batterName}.`
      : `${prefix} OUT! Caught by ${fielderName}! ${batterName} skies ${bowlerName} and departs.`;
  }
  if (outcome.extraType === 'wide') return `${prefix} Wide ball from ${bowlerName}. Extra run added.`;
  if (outcome.extraType === 'no_ball') {
    return outcome.runsBat > 0
      ? `${prefix} No ball! And ${batterName} puts it away for ${outcome.runsBat}!`
      : `${prefix} No ball by ${bowlerName}. Free hit incoming.`;
  }
  if (outcome.extraType === 'bye') return `${prefix} Beats everyone, ${outcome.extras} bye(s) sneaked.`;
  if (outcome.extraType === 'leg_bye') return `${prefix} Off the pads, ${outcome.extras} leg bye(s).`;
  if (outcome.runsBat === 6) return `${prefix} SIX! ${batterName} launches ${bowlerName} into the stands!`;
  if (outcome.runsBat === 4) return `${prefix} FOUR! Cracked through the gap by ${batterName}!`;
  if (outcome.runsBat === 0) return `${prefix} Dot ball. Tight line from ${bowlerName} to ${batterName}.`;
  return `${prefix} ${batterName} works ${bowlerName} for ${outcome.runsBat} run(s).`;
}

export async function loadDemoTeamsFromPool(pool) {
  try {
    const { rows: teamRows } = await pool.query(
      'SELECT id, name, short_name FROM teams ORDER BY id ASC LIMIT 6'
    );
    const { rows: playerRows } = await pool.query(
      'SELECT id, team_id, name, jersey_number, role, economy_rate FROM players ORDER BY team_id ASC, id ASC'
    );

    const byTeam = new Map();
    for (const p of playerRows) {
      const key = String(p.team_id);
      if (!byTeam.has(key)) byTeam.set(key, []);
      byTeam.get(key).push(p);
    }

    const eligible = teamRows
      .filter((t) => (byTeam.get(String(t.id)) || []).length >= 11)
      .slice(0, 2);

    if (eligible.length < 2) {
      return { teamA: FALLBACK_TEAM_A, teamB: FALLBACK_TEAM_B };
    }

    const toTeamObj = (team) => {
      const squad = byTeam.get(String(team.id)).slice(0, 11);
      let keeperAssigned = false;
      return {
        id: String(team.id),
        name: team.name,
        short_name: team.short_name,
        players: squad.map((p, idx) => {
          const isWk = !keeperAssigned && p.role === 'wicket_keeper';
          if (isWk) keeperAssigned = true;
          return {
            team_id: String(team.id),
            team_short_name: team.short_name,
            player_id: String(p.id),
            name: p.name,
            role: p.role,
            batting_order: idx + 1,
            jersey_number: p.jersey_number,
            economy_rate: p.economy_rate,
            is_captain: idx === 0,
            is_wicket_keeper: isWk,
          };
        }),
      };
    };

    return {
      teamA: toTeamObj(eligible[0]),
      teamB: toTeamObj(eligible[1]),
    };
  } catch (err) {
    console.warn('[DemoBallSimulator] DB squad load failed, using fallback:', err.message);
    return { teamA: FALLBACK_TEAM_A, teamB: FALLBACK_TEAM_B };
  }
}

export class DemoBallSimulator {
  constructor({
    broadcast,
    intervalMs = 2500,
    totalOvers = 5,
    maxStoredDeliveries = 200,
    initialSeq = 0,
    teamA = FALLBACK_TEAM_A,
    teamB = FALLBACK_TEAM_B,
  } = {}) {
    this.broadcast = broadcast;
    this.intervalMs = intervalMs;
    this.totalOvers = totalOvers;
    this.maxStoredDeliveries = maxStoredDeliveries;
    this.teamA = teamA;
    this.teamB = teamB;

    this.seq = Number(initialSeq) || 0;
    this.matchLoop = 0;
    this.prevResultText = null;
    this.timer = null;

    this.deliveries = [];
    this.innings = [];
    this.match = null;
    this.currentInningsNumber = 1;

    this._initMatch();
  }

  setBroadcast(fn) {
    this.broadcast = fn;
  }

  setTeams({ teamA, teamB }) {
    if (teamA && teamB) {
      this.teamA = teamA;
      this.teamB = teamB;
      this._initMatch();
    }
  }

  _getBowlers(team) {
    const picked = team.players.filter((p) => p.role === 'bowler' || p.role === 'all_rounder');
    return picked.length >= 2 ? picked : team.players.slice(-5);
  }

  _ensureBatRow(inn, player) {
    if (!inn.batMap.has(player.player_id)) {
      inn.batMap.set(player.player_id, {
        player_id: player.player_id,
        name: player.name,
        is_captain: Boolean(player.is_captain),
        is_wicket_keeper: Boolean(player.is_wicket_keeper),
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        is_out: false,
        dismissal_text: 'not out',
      });
    }
    return inn.batMap.get(player.player_id);
  }

  _ensureBowlRow(inn, player) {
    if (!inn.bowlMap.has(player.player_id)) {
      inn.bowlMap.set(player.player_id, {
        player_id: player.player_id,
        name: player.name,
        is_captain: Boolean(player.is_captain),
        is_wicket_keeper: Boolean(player.is_wicket_keeper),
        legal_balls: 0,
        runs_conceded: 0,
        wickets: 0,
        dots: 0,
        wides: 0,
        no_balls: 0,
        maidens: 0,
      });
    }
    return inn.bowlMap.get(player.player_id);
  }

  _createInnings(inningsNumber, battingTeam, bowlingTeam, targetRuns = null) {
    const bowlers = this._getBowlers(bowlingTeam);
    const striker = battingTeam.players[0];
    const nonStriker = battingTeam.players[1];
    const openingBowler = bowlers[0];

    const inn = {
      id: `demo-inn-${this.matchLoop}-${inningsNumber}`,
      innings_number: inningsNumber,
      batting_team_id: battingTeam.id,
      batting_team_name: battingTeam.name,
      batting_team_short: battingTeam.short_name,
      bowling_team_id: bowlingTeam.id,
      bowling_team_name: bowlingTeam.name,
      bowling_team_short: bowlingTeam.short_name,
      battingTeam,
      bowlingTeam,
      bowlers,
      bowlerIdx: 0,
      nextBatterIdx: 2,
      striker,
      nonStriker,
      currentBowler: openingBowler,
      target_runs: targetRuns,
      runs: 0,
      wickets: 0,
      legal_balls: 0,
      extras: 0,
      extrasBreakdown: { wides: 0, no_balls: 0, byes: 0, leg_byes: 0, penalties: 0 },
      batMap: new Map(),
      bowlMap: new Map(),
      fall_of_wickets: [],
      oversMap: new Map(),
      currentOverBowlerRuns: 0,
      is_completed: false,
    };

    this._ensureBatRow(inn, striker);
    this._ensureBatRow(inn, nonStriker);
    this._ensureBowlRow(inn, openingBowler);
    return inn;
  }

  _initMatch() {
    this.matchLoop += 1;
    this.startSeq = this.seq;
    const swapSides = this.matchLoop % 2 === 0;
    const firstBat = swapSides ? this.teamB : this.teamA;
    const firstBowl = swapSides ? this.teamA : this.teamB;

    this.deliveries = [];
    this.innings = [this._createInnings(1, firstBat, firstBowl, null)];
    this.currentInningsNumber = 1;

    const statusBase = `Live Demo • Match #${this.matchLoop} • 1st innings`;
    this.match = {
      id: DEMO_MATCH_ID,
      title: `${this.teamA.short_name} vs ${this.teamB.short_name} (Live Demo)`,
      format: 'T20',
      total_overs: this.totalOvers,
      venue: 'Krikbuzz Simulator Arena',
      team_a_id: this.teamA.id,
      team_a_name: this.teamA.name,
      team_a_short: this.teamA.short_name,
      team_b_id: this.teamB.id,
      team_b_name: this.teamB.name,
      team_b_short: this.teamB.short_name,
      toss_winner_id: firstBat.id,
      toss_winner_short: firstBat.short_name,
      toss_decision: 'bat',
      batting_team_id: firstBat.id,
      current_innings: 1,
      status: 'live',
      status_text: this.prevResultText ? `${statusBase} • Prev: ${this.prevResultText}` : statusBase,
      winner_team_id: null,
      winner_short: null,
      scheduled_at: new Date().toISOString(),
      last_seq: String(this.seq),
    };
  }

  _activeInnings() {
    return this.innings[this.innings.length - 1];
  }

  _toInningsDTO(inn) {
    return {
      id: inn.id,
      innings_number: inn.innings_number,
      batting_team_id: inn.batting_team_id,
      batting_team_name: inn.batting_team_name,
      batting_team_short: inn.batting_team_short,
      bowling_team_id: inn.bowling_team_id,
      bowling_team_name: inn.bowling_team_name,
      bowling_team_short: inn.bowling_team_short,
      runs: inn.runs,
      wickets: inn.wickets,
      legal_balls: inn.legal_balls,
      extras: inn.extras,
      overs: formatOvers(inn.legal_balls),
      run_rate: calcRunRate(inn.runs, inn.legal_balls),
      target_runs: inn.target_runs,
      striker_id: inn.striker?.player_id || null,
      striker_name: inn.striker?.name || null,
      non_striker_id: inn.nonStriker?.player_id || null,
      non_striker_name: inn.nonStriker?.name || null,
      current_bowler_id: inn.currentBowler?.player_id || null,
      current_bowler_name: inn.currentBowler?.name || null,
      is_completed: inn.is_completed,
    };
  }

  _buildSnapshot(inn) {
    return {
      match_id: DEMO_MATCH_ID,
      innings_number: inn.innings_number,
      batting_team_short: inn.batting_team_short,
      runs: inn.runs,
      wickets: inn.wickets,
      legal_balls: inn.legal_balls,
      extras: inn.extras,
      overs: formatOvers(inn.legal_balls),
      run_rate: calcRunRate(inn.runs, inn.legal_balls),
      status: this.match.status,
      status_text: this.match.status_text,
      last_seq: String(this.seq),
      striker_id: inn.striker?.player_id || null,
      non_striker_id: inn.nonStriker?.player_id || null,
      current_bowler_id: inn.currentBowler?.player_id || null,
      winner_team_id: this.match.winner_team_id,
    };
  }

  start() {
    if (this.timer) return;
    this.tick();
    this.timer = setInterval(() => {
      try {
        this.tick();
      } catch (err) {
        console.error('[DemoBallSimulator] tick error:', err);
      }
    }, this.intervalMs);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  tick() {
    if (this.match.status === 'completed') {
      this._initMatch();
      this.broadcast?.(DEMO_MATCH_ID, {
        type: 'match_reset',
        status: this.match.status,
        status_text: this.match.status_text,
      });
      this.broadcast?.(DEMO_MATCH_ID, {
        type: 'match_status',
        status: this.match.status,
        status_text: this.match.status_text,
      });
    }

    const inn = this._activeInnings();
    const overNum = Math.floor(inn.legal_balls / 6); // 0-based for commentary (0.1..0.6)
    const ballInOver = (inn.legal_balls % 6) + 1;
    const outcome = pickWeightedOutcome();

    const striker = inn.striker;
    const bowler = inn.currentBowler;
    const batRow = this._ensureBatRow(inn, striker);
    const bowlRow = this._ensureBowlRow(inn, bowler);

    const isWide = outcome.extraType === 'wide';
    const isNoBall = outcome.extraType === 'no_ball';
    const bowlerCharge = outcome.runsBat + (isWide || isNoBall ? outcome.extras : 0);

    this.seq += 1;
    const totalRunsOnBall = outcome.runsBat + outcome.extras;
    inn.runs += totalRunsOnBall;
    inn.extras += outcome.extras;

    // Batting update (matches matches.js scorecard rules)
    batRow.runs += outcome.runsBat;
    if (!isWide) batRow.balls += 1;
    if (outcome.runsBat === 4) batRow.fours += 1;
    if (outcome.runsBat === 6) batRow.sixes += 1;

    // Bowling update (matches matches.js scorecard rules)
    bowlRow.runs_conceded += bowlerCharge;
    inn.currentOverBowlerRuns += bowlerCharge;
    if (outcome.legal) {
      inn.legal_balls += 1;
      bowlRow.legal_balls += 1;
      if (bowlerCharge === 0) bowlRow.dots += 1;
    }
    if (isWide) {
      inn.extrasBreakdown.wides += outcome.extras;
      bowlRow.wides += outcome.extras;
    } else if (isNoBall) {
      inn.extrasBreakdown.no_balls += outcome.extras;
      bowlRow.no_balls += 1;
    } else if (outcome.extraType === 'bye') {
      inn.extrasBreakdown.byes += outcome.extras;
    } else if (outcome.extraType === 'leg_bye') {
      inn.extrasBreakdown.leg_byes += outcome.extras;
    }

    // 1-based over index for Manhattan chart (Over 1, Over 2, ...)
    const displayOverNum = overNum + 1;
    if (!inn.oversMap.has(displayOverNum)) {
      inn.oversMap.set(displayOverNum, {
        over_number: displayOverNum,
        runs: 0,
        wickets: 0,
        legal_balls: 0,
        fours: 0,
        sixes: 0,
        cumulative_runs: 0,
        cumulative_wickets: 0,
      });
    }
    const ovStat = inn.oversMap.get(displayOverNum);
    ovStat.runs += totalRunsOnBall;
    if (outcome.legal) ovStat.legal_balls += 1;
    if (outcome.runsBat === 4) ovStat.fours += 1;
    if (outcome.runsBat === 6) ovStat.sixes += 1;

    let dismissedName = null;
    let fielder = null;
    if (outcome.isWicket) {
      inn.wickets += 1;
      ovStat.wickets += 1;
      dismissedName = striker.name;

      if (outcome.wicketType === 'caught' || outcome.wicketType === 'run_out') {
        fielder = pickOne(inn.bowlingTeam.players);
      }

      batRow.is_out = true;
      batRow.dismissal_text = formatDismissal(
        outcome.wicketType,
        bowler.name,
        fielder?.name || ''
      );

      if (outcome.wicketType !== 'run_out') {
        bowlRow.wickets += 1;
      }

      inn.fall_of_wickets.push({
        wicket_number: inn.wickets,
        score: inn.runs,
        over: formatOvers(inn.legal_balls),
        player_id: striker.player_id,
        player_name: striker.name,
        wicket_type: outcome.wicketType,
        fielder_id: fielder?.player_id || null,
        fielder_name: fielder?.name || null,
      });

      if (inn.wickets < 10 && inn.nextBatterIdx < inn.battingTeam.players.length) {
        inn.striker = inn.battingTeam.players[inn.nextBatterIdx];
        inn.nextBatterIdx += 1;
        this._ensureBatRow(inn, inn.striker);
      }
    } else {
      const rotateRuns =
        outcome.extraType === 'bye' || outcome.extraType === 'leg_bye'
          ? outcome.extras
          : outcome.runsBat;
      if (rotateRuns % 2 === 1) {
        [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
      }
    }

    ovStat.cumulative_runs = inn.runs;
    ovStat.cumulative_wickets = inn.wickets;

    const { pitch_zone, shot_zone } = pickZones(outcome);
    const commentary = buildCommentary(
      outcome,
      striker.name,
      bowler.name,
      fielder?.name || '',
      overNum,
      ballInOver
    );

    const delivery = {
      id: `demo-d-${this.seq}`,
      seq: String(this.seq),
      innings_id: inn.id,
      innings_number: inn.innings_number,
      over_number: overNum,
      ball_in_over: ballInOver,
      batsman_id: striker.player_id,
      batsman_name: striker.name,
      bowler_id: bowler.player_id,
      bowler_name: bowler.name,
      runs_bat: outcome.runsBat,
      extras: outcome.extras,
      extra_type: outcome.extraType,
      is_legal_ball: outcome.legal,
      is_wicket: outcome.isWicket,
      wicket_type: outcome.isWicket ? outcome.wicketType : null,
      dismissed_player_id: outcome.isWicket ? striker.player_id : null,
      dismissed_player_name: dismissedName,
      fielder_id: fielder?.player_id || null,
      fielder_name: fielder?.name || null,
      pitch_zone,
      shot_zone,
      commentary,
      created_at: new Date().toISOString(),
    };

    this.deliveries.push(delivery);
    if (this.deliveries.length > this.maxStoredDeliveries) {
      this.deliveries.splice(0, this.deliveries.length - this.maxStoredDeliveries);
    }

    this.match.last_seq = String(this.seq);

    const overComplete = outcome.legal && inn.legal_balls % 6 === 0 && inn.legal_balls > 0;
    const maxBalls = this.totalOvers * 6;
    const chaseWon = inn.innings_number === 2 && inn.target_runs !== null && inn.runs >= inn.target_runs;
    const inningsEnded = chaseWon || inn.wickets >= 10 || inn.legal_balls >= maxBalls;

    if (overComplete && inn.currentOverBowlerRuns === 0) {
      bowlRow.maidens += 1;
    }

    if (chaseWon) {
      const wktsLeft = 10 - inn.wickets;
      this.match.status = 'completed';
      this.match.winner_team_id = inn.batting_team_id;
      this.match.winner_short = inn.batting_team_short;
      this.match.status_text = `${inn.batting_team_short} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
      this.prevResultText = this.match.status_text;
    } else if (inningsEnded && inn.innings_number === 2) {
      const inn1 = this.innings[0];
      if (inn.runs < inn1.runs) {
        const diff = inn1.runs - inn.runs;
        this.match.status = 'completed';
        this.match.winner_team_id = inn.bowling_team_id;
        this.match.winner_short = inn.bowling_team_short;
        this.match.status_text = `${inn.bowling_team_short} won by ${diff} run${diff === 1 ? '' : 's'}`;
      } else {
        this.match.status = 'completed';
        this.match.winner_team_id = null;
        this.match.winner_short = null;
        this.match.status_text = 'Match tied!';
      }
      this.prevResultText = this.match.status_text;
    } else if (inningsEnded && inn.innings_number === 1) {
      const target = inn.runs + 1;
      this.match.status_text = `Innings break • ${inn.bowling_team_short} need ${target} runs in ${this.totalOvers} overs`;
    } else if (inn.innings_number === 2) {
      const need = Math.max(0, inn.target_runs - inn.runs);
      const ballsLeft = Math.max(0, maxBalls - inn.legal_balls);
      this.match.status_text = `${inn.batting_team_short} need ${need} off ${ballsLeft} ball${ballsLeft === 1 ? '' : 's'}`;
    }

    if (overComplete && !inningsEnded) {
      [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
      inn.bowlerIdx = (inn.bowlerIdx + 1) % inn.bowlers.length;
      inn.currentBowler = inn.bowlers[inn.bowlerIdx];
      inn.currentOverBowlerRuns = 0;
      this._ensureBowlRow(inn, inn.currentBowler);
    }

    const snapshot = this._buildSnapshot(inn);
    this.broadcast?.(DEMO_MATCH_ID, { type: 'delivery', delivery, snapshot });

    if (overComplete) {
      this.broadcast?.(DEMO_MATCH_ID, {
        type: 'over_complete',
        over_number: displayOverNum,
        snapshot,
      });
    }

    if (inningsEnded && inn.innings_number === 1) {
      inn.is_completed = true;
      const inn2 = this._createInnings(2, inn.bowlingTeam, inn.battingTeam, inn.runs + 1);
      this.innings.push(inn2);
      this.currentInningsNumber = 2;
      this.match.current_innings = 2;
      this.match.batting_team_id = inn2.batting_team_id;
      this.broadcast?.(DEMO_MATCH_ID, {
        type: 'match_status',
        status: this.match.status,
        status_text: this.match.status_text,
      });
    } else if (inningsEnded && inn.innings_number === 2) {
      inn.is_completed = true;
      this.broadcast?.(DEMO_MATCH_ID, {
        type: 'match_status',
        status: this.match.status,
        status_text: this.match.status_text,
      });
    }
  }

  // ── Read methods matching matches.js shapes ──

  getSummary() {
    const inn = this._activeInnings();
    return {
      ...this.match,
      current_runs: inn.runs,
      current_wickets: inn.wickets,
      current_legal_balls: inn.legal_balls,
      current_extras: inn.extras,
      target_runs: inn.target_runs,
      current_overs: formatOvers(inn.legal_balls),
      current_run_rate: calcRunRate(inn.runs, inn.legal_balls),
    };
  }

  getDetail() {
    return {
      match: { ...this.match },
      innings: this.innings.map((inn) => this._toInningsDTO(inn)),
      recent_deliveries: [...this.deliveries].reverse().slice(0, 12),
    };
  }

  getDeliveries(sinceSeq = 0, limit = 200, overFilter = undefined) {
    const cutoff = Number(sinceSeq) || 0;
    let filtered = this.deliveries.filter((d) => Number(d.seq) > cutoff);
    if (overFilter !== undefined && overFilter !== '') {
      const ov = Number(overFilter);
      filtered = filtered.filter((d) => d.over_number === ov);
    }
    return filtered.slice(-limit); // ascending seq order, matching matches.js
  }

  getLineups() {
    return {
      match: {
        id: DEMO_MATCH_ID,
        title: this.match.title,
        format: this.match.format,
        venue: this.match.venue,
        total_overs: this.totalOvers,
        status: this.match.status,
        status_text: this.match.status_text,
        team_a_id: this.teamA.id,
        team_a_name: this.teamA.name,
        team_a_short: this.teamA.short_name,
        team_b_id: this.teamB.id,
        team_b_name: this.teamB.name,
        team_b_short: this.teamB.short_name,
        toss_winner_short: this.match.toss_winner_short,
        toss_decision: this.match.toss_decision,
      },
      team_a: { ...this.teamA },
      team_b: { ...this.teamB },
    };
  }

  getScorecard() {
    return {
      match: { ...this.match },
      innings: this.innings.map((inn) => {
        const isCurrent = inn.innings_number === this.currentInningsNumber && !inn.is_completed;
        const batting = [...inn.batMap.values()].map((b) => ({
          ...b,
          is_on_strike: isCurrent && b.player_id === inn.striker?.player_id,
          is_at_crease:
            isCurrent &&
            (b.player_id === inn.striker?.player_id || b.player_id === inn.nonStriker?.player_id),
          strike_rate: b.balls > 0 ? ((b.runs / b.balls) * 100).toFixed(2) : '0.00',
        }));

        const bowling = [...inn.bowlMap.values()].map((bw) => ({
          ...bw,
          overs: formatOvers(bw.legal_balls),
          economy:
            bw.legal_balls > 0
              ? (bw.runs_conceded / (bw.legal_balls / 6)).toFixed(2)
              : '0.00',
        }));

        const did_not_bat = inn.battingTeam.players
          .filter((p) => !inn.batMap.has(p.player_id))
          .map((p) => ({
            player_id: p.player_id,
            name: p.name,
            batting_order: p.batting_order,
            is_captain: Boolean(p.is_captain),
            is_wicket_keeper: Boolean(p.is_wicket_keeper),
          }));

        return {
          innings_id: inn.id,
          innings_number: inn.innings_number,
          batting_team_id: inn.batting_team_id,
          batting_team_name: inn.batting_team_name,
          batting_team_short: inn.batting_team_short,
          bowling_team_id: inn.bowling_team_id,
          bowling_team_name: inn.bowling_team_name,
          bowling_team_short: inn.bowling_team_short,
          runs: inn.runs,
          wickets: inn.wickets,
          legal_balls: inn.legal_balls,
          overs: formatOvers(inn.legal_balls),
          run_rate: calcRunRate(inn.runs, inn.legal_balls),
          target_runs: inn.target_runs,
          is_completed: inn.is_completed,
          extras: { total: inn.extras, ...inn.extrasBreakdown },
          batting,
          did_not_bat,
          bowling,
          fall_of_wickets: inn.fall_of_wickets,
          overs_summary: [...inn.oversMap.values()],
        };
      }),
    };
  }
}

export const demoSim = new DemoBallSimulator({
  intervalMs: 2500, // strictly under 3 seconds
  totalOvers: 5,
});