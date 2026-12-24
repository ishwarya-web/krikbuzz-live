function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const VALID_WICKET_TYPES = new Set([
  'caught',
  'bowled',
  'lbw',
  'run_out',
  'stumped',
  'hit_wicket',
]);

const WIDE_ALLOWED_WICKETS = new Set(['stumped', 'run_out', 'hit_wicket']);
const BALL_NO_BAT_EXTRAS = new Set(['wide', 'bye', 'leg_bye', 'penalty']);

const VALID_PITCH_ZONES = new Set([
  'short_wide_off', 'short_off', 'short_middle', 'short_leg', 'short_wide_leg',
  'good_wide_off', 'good_off', 'good_middle', 'good_leg', 'good_wide_leg',
  'full_wide_off', 'full_off', 'full_middle', 'full_leg', 'full_wide_leg',
  'yorker_wide_off', 'yorker_off', 'yorker_middle', 'yorker_leg', 'yorker_wide_leg',
]);

const VALID_SHOT_ZONES = new Set([
  'fine_leg',
  'square_leg',
  'mid_wicket',
  'long_on',
  'long_off',
  'extra_cover',
  'point',
  'third_man',
]);

/**
 * Throws an HTTP 400 or 409 error if the delivery would violate cricket rules.
 * Call this inside your DB transaction AFTER locking the match/innings row
 * and BEFORE any INSERT, UPDATE, Redis publish, or WebSocket broadcast.
 */
export function assertValidDelivery({
  match,
  innings,
  payload,
  dismissedIds,       // Set<string> of player IDs already out in this innings
  battingTeamIds,     // Set<string> of player IDs in batting team
  bowlingTeamIds,     // Set<string> of player IDs in bowling team
  battingXiIds = null, // Optional Set<string> of Playing XI IDs (if configured)
  bowlingXiIds = null, // Optional Set<string> of Playing XI IDs (if configured)
}) {
  if (!match || !innings) {
    throw httpError(404, 'Active match or innings not found.');
  }

  if (match.status !== 'live') {
    throw httpError(409, `Match is "${match.status}", not live. Delivery rejected.`);
  }

  if (innings.is_completed) {
    throw httpError(409, 'This innings is already completed. Delivery rejected.');
  }

  const battingPool = battingXiIds?.size > 0 ? battingXiIds : battingTeamIds;
  const bowlingPool = bowlingXiIds?.size > 0 ? bowlingXiIds : bowlingTeamIds;
  const xiSize = battingPool.size || 11;
  const maxWickets = Math.max(1, xiSize - 1);
  const currentWickets = Number(innings.wickets || 0);
  const maxLegalBalls = Number(match.total_overs || 20) * 6;

  if (currentWickets >= maxWickets) {
    throw httpError(409, `Team is already all out (${currentWickets} wickets).`);
  }

  if (Number(innings.legal_balls || 0) >= maxLegalBalls) {
    throw httpError(409, 'Maximum overs for this innings have already been bowled.');
  }

  // 1. Verify current crease state before taking the new ball
  const strikerId = innings.striker_id ? String(innings.striker_id) : '';
  const nonStrikerId = innings.non_striker_id ? String(innings.non_striker_id) : '';

  if (!strikerId || !nonStrikerId) {
    throw httpError(
      409,
      'Both striker and non-striker must be set on the crease before recording a delivery.'
    );
  }
  if (strikerId === nonStrikerId) {
    throw httpError(409, 'Striker and non-striker cannot be the same player.');
  }
  if (dismissedIds.has(strikerId)) {
    throw httpError(409, `Current striker (#${strikerId}) is already dismissed.`);
  }
  if (dismissedIds.has(nonStrikerId)) {
    throw httpError(409, `Current non-striker (#${nonStrikerId}) is already dismissed.`);
  }

  // 2. Validate bowler
  const bowlerId = payload.bowler_id
    ? String(payload.bowler_id)
    : innings.current_bowler_id
      ? String(innings.current_bowler_id)
      : '';

  if (!bowlerId || !bowlingPool.has(bowlerId)) {
    throw httpError(400, 'Selected bowler is not in the bowling team Playing XI.');
  }

  // 3. Validate runs & extras combinations
  const extraType = payload.extra_type || '';
  const runsBat = Number(payload.runs_bat ?? 0);
  const isWicket = Boolean(payload.is_wicket);

  if (!Number.isInteger(runsBat) || runsBat < 0 || runsBat > 6) {
    throw httpError(400, 'runs_bat must be an integer between 0 and 6.');
  }

  if (extraType && BALL_NO_BAT_EXTRAS.has(extraType) && runsBat > 0) {
    throw httpError(400, `Cannot record bat runs (${runsBat}) on a ${extraType}.`);
  }

  // 4. Validate wicket rules
  if (isWicket) {
    const wicketType = String(payload.wicket_type || '').toLowerCase();
    if (!VALID_WICKET_TYPES.has(wicketType)) {
      throw httpError(400, `Invalid wicket_type "${wicketType}".`);
    }

    if (extraType === 'no_ball' && wicketType !== 'run_out') {
      throw httpError(400, `Cannot be out "${wicketType}" on a no ball (only run_out allowed).`);
    }
    if (extraType === 'wide' && !WIDE_ALLOWED_WICKETS.has(wicketType)) {
      throw httpError(
        400,
        `Cannot be out "${wicketType}" on a wide (only stumped, run_out, or hit_wicket allowed).`
      );
    }
    if ((extraType === 'bye' || extraType === 'leg_bye') && wicketType !== 'run_out') {
      throw httpError(
        400,
        `Cannot be out "${wicketType}" on a ${extraType} (only run_out allowed).`
      );
    }

    const dismissedId = payload.dismissed_player_id
      ? String(payload.dismissed_player_id)
      : '';

    if (!dismissedId) {
      throw httpError(400, 'dismissed_player_id is required when is_wicket is true.');
    }
    if (dismissedIds.has(dismissedId)) {
      throw httpError(
        409,
        `Player #${dismissedId} is already out and cannot be dismissed again.`
      );
    }
    if (dismissedId !== strikerId && dismissedId !== nonStrikerId) {
      throw httpError(409, 'Dismissed batter must currently be on the crease.');
    }
    if (wicketType !== 'run_out' && dismissedId !== strikerId) {
      throw httpError(
        400,
        `Only the striker can be dismissed by "${wicketType}". Use "run_out" for the non-striker.`
      );
    }

    // Validate fielder for caught, stumped, and (if provided) run_out
    const fielderId = payload.fielder_id ? String(payload.fielder_id) : '';
    if (wicketType === 'caught' || wicketType === 'stumped') {
      if (!fielderId) {
        throw httpError(
          400,
          `Select the bowling-team fielder who took the ${wicketType === 'caught' ? 'catch' : 'stumping'}.`
        );
      }
      if (!bowlingPool.has(fielderId)) {
        throw httpError(
          400,
          'Selected fielder must belong to the bowling team Playing XI.'
        );
      }
    } else if (wicketType === 'run_out' && fielderId && !bowlingPool.has(fielderId)) {
      throw httpError(
        400,
        'Run-out fielder must belong to the bowling team Playing XI.'
      );
    }

    // Check next batter requirement
    const isAllOutAfterThisBall = currentWickets + 1 >= maxWickets;
    const newBatsmanId = payload.new_batsman_id ? String(payload.new_batsman_id) : '';

    if (isAllOutAfterThisBall) {
      if (newBatsmanId) {
        throw httpError(400, 'This is the final wicket (all out) — do not send new_batsman_id.');
      }
    } else {
      if (!newBatsmanId) {
        throw httpError(
          400,
          'new_batsman_id is required for a wicket so the crease is not left empty.'
        );
      }
      if (!battingPool.has(newBatsmanId)) {
        throw httpError(400, 'New batter is not in the batting team Playing XI.');
      }
      if (dismissedIds.has(newBatsmanId)) {
        throw httpError(409, 'New batter has already been dismissed in this innings.');
      }
      if (newBatsmanId === strikerId || newBatsmanId === nonStrikerId) {
        throw httpError(409, 'New batter is already on the crease.');
      }
    }
  }

  // 5. Validate optional heat-map zones
  if (
    payload.pitch_zone !== undefined &&
    payload.pitch_zone !== null &&
    String(payload.pitch_zone).trim() !== ''
  ) {
    const pitchZone = String(payload.pitch_zone).trim().toLowerCase();
    if (!VALID_PITCH_ZONES.has(pitchZone)) {
      throw httpError(400, `Invalid pitch_zone "${pitchZone}".`);
    }
  }

  if (
    payload.shot_zone !== undefined &&
    payload.shot_zone !== null &&
    String(payload.shot_zone).trim() !== ''
  ) {
    const shotZone = String(payload.shot_zone).trim().toLowerCase();
    if (!VALID_SHOT_ZONES.has(shotZone)) {
      throw httpError(400, `Invalid shot_zone "${shotZone}".`);
    }
  }
}

/**
 * Use inside POST /api/admin/matches/:id/start and POST /api/admin/matches/:id/innings
 */
export function assertValidOpeners({
  strikerId,
  nonStrikerId,
  bowlerId,
  battingPool,
  bowlingPool,
}) {
  const s = String(strikerId || '');
  const ns = String(nonStrikerId || '');
  const b = String(bowlerId || '');

  if (!s || !ns || !b) {
    throw httpError(400, 'striker_id, non_striker_id, and current_bowler_id are required.');
  }
  if (s === ns) {
    throw httpError(400, 'Striker and non-striker must be two different players.');
  }
  if (!battingPool.has(s) || !battingPool.has(ns)) {
    throw httpError(400, 'Both opening batters must be in the batting team Playing XI.');
  }
  if (!bowlingPool.has(b)) {
    throw httpError(400, 'Opening bowler must be in the bowling team Playing XI.');
  }
}