import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../api.js';
import FieldMapEditor from './FieldMapEditor.jsx';

const ALL_WICKET_TYPES = ['caught', 'bowled', 'lbw', 'run_out', 'stumped', 'hit_wicket'];
const FIELDER_WICKETS = new Set(['caught', 'stumped', 'run_out']);

const PITCH_LENGTHS = [
  { id: 'short', label: 'Short' },
  { id: 'good', label: 'Good' },
  { id: 'full', label: 'Full' },
  { id: 'yorker', label: 'Yorker' },
];

const PITCH_LINES = [
  { id: 'wide_off', label: 'W.Off' },
  { id: 'off', label: 'Off' },
  { id: 'middle', label: 'Mid' },
  { id: 'leg', label: 'Leg' },
  { id: 'wide_leg', label: 'W.Leg' },
];

const SHOT_ZONES = [
  { id: 'fine_leg', label: 'Fine Leg' },
  { id: 'square_leg', label: 'Square Leg' },
  { id: 'mid_wicket', label: 'Mid-Wicket' },
  { id: 'long_on', label: 'Long On' },
  { id: 'long_off', label: 'Long Off' },
  { id: 'extra_cover', label: 'Extra Cover' },
  { id: 'point', label: 'Point' },
  { id: 'third_man', label: 'Third Man' },
];

function formatPitchZone(zoneId) {
  if (!zoneId) return '';
  for (const len of PITCH_LENGTHS) {
    if (zoneId.startsWith(`${len.id}_`)) {
      const lineId = zoneId.slice(len.id.length + 1);
      const line = PITCH_LINES.find((l) => l.id === lineId);
      return `${len.label} ${line ? line.label : lineId}`;
    }
  }
  return zoneId;
}

function formatShotZone(zoneId) {
  if (!zoneId) return '';
  return SHOT_ZONES.find((z) => z.id === zoneId)?.label || zoneId;
}

function formatWicketLabel(type) {
  const labels = {
    caught: 'Caught',
    bowled: 'Bowled',
    lbw: 'LBW',
    run_out: 'Run Out',
    stumped: 'Stumped',
    hit_wicket: 'Hit Wicket',
  };
  return labels[type] || type;
}

export default function AdminPanel({
  match,
  innings,
  players,
  teams,
  lineups,
  scorecard,
  deliveries,
  fieldMaps = [],
  onFieldMapSaved,
  onRefreshMatch,
  onMatchCreated,
  onToast,
}) {
  const [section, setSection] = useState('scorer');

  const activeInnings =
    innings.find((i) => Number(i.innings_number) === Number(match.current_innings)) ||
    innings[innings.length - 1] ||
    null;

  const activeScorecardInn =
    scorecard?.innings?.find(
      (i) => Number(i.innings_number) === Number(activeInnings?.innings_number)
    ) || null;

  const playerById = useMemo(() => {
    const map = new Map();
    for (const p of players) map.set(String(p.id), p);
    return map;
  }, [players]);

  const getTeamPool = useCallback(
    (teamId) => {
      if (!teamId) return [];
      const side =
        String(teamId) === String(match.team_b_id)
          ? lineups?.team_b?.players
          : lineups?.team_a?.players;
      if (Array.isArray(side) && side.length > 0) {
        return side.map((p) => ({
          id: String(p.player_id),
          name: p.name,
          role: p.role,
          batting_order: p.batting_order,
          is_captain: Boolean(p.is_captain),
          is_wicket_keeper: Boolean(p.is_wicket_keeper),
        }));
      }
      return players
        .filter((p) => String(p.team_id) === String(teamId))
        .map((p) => ({
          id: String(p.id),
          name: p.name,
          role: p.role,
          is_captain: false,
          is_wicket_keeper: p.role === 'wicket_keeper',
        }));
    },
    [match.team_b_id, lineups, players]
  );

  // Use Playing XI when saved so bench players cannot enter
  const battingLineupPlayers = useMemo(
    () => (activeInnings ? getTeamPool(activeInnings.batting_team_id) : []),
    [activeInnings, getTeamPool]
  );

  const bowlingLineupPlayers = useMemo(
    () => (activeInnings ? getTeamPool(activeInnings.bowling_team_id) : []),
    [activeInnings, getTeamPool]
  );

  const getPlayerName = useCallback(
    (id) => {
      if (!id) return '—';
      const key = String(id);
      return (
        playerById.get(key)?.name ||
        battingLineupPlayers.find((p) => p.id === key)?.name ||
        bowlingLineupPlayers.find((p) => p.id === key)?.name ||
        `Player #${key}`
      );
    },
    [playerById, battingLineupPlayers, bowlingLineupPlayers]
  );

  // Track dismissed players from Fall of Wickets + live deliveries
  const { dismissedIdSet, duplicateDismissals } = useMemo(() => {
    const idSet = new Set();
    const counts = new Map();

    if (!activeInnings) {
      return { dismissedIdSet: idSet, duplicateDismissals: [] };
    }

    const fow = activeScorecardInn?.fall_of_wickets || [];
    for (const fw of fow) {
      if (!fw.player_id) continue;
      const pid = String(fw.player_id);
      idSet.add(pid);
      const arr = counts.get(pid) || [];
      arr.push(`${fw.wicket_number}-${fw.score} (${fw.over} ov)`);
      counts.set(pid, arr);
    }

    const seenSeq = new Set();
    if (Array.isArray(deliveries)) {
      for (const d of deliveries) {
        const sameInn =
          d.innings_number == null ||
          Number(d.innings_number) === Number(activeInnings.innings_number);
        if (!sameInn || !d.is_wicket || !d.dismissed_player_id) continue;
        const pid = String(d.dismissed_player_id);
        idSet.add(pid);

        if (fow.length === 0 && !seenSeq.has(String(d.seq))) {
          seenSeq.add(String(d.seq));
          const arr = counts.get(pid) || [];
          arr.push(`Over ${d.over_number}.${d.ball_in_over}`);
          counts.set(pid, arr);
        }
      }
    }

    const duplicates = [];
    for (const [pid, events] of counts.entries()) {
      if (events.length > 1) {
        duplicates.push({
          playerId: pid,
          name: getPlayerName(pid),
          events,
        });
      }
    }

    return { dismissedIdSet: idSet, duplicateDismissals: duplicates };
  }, [activeInnings, activeScorecardInn, deliveries, getPlayerName]);

  // Ball-by-ball scorer state
  const [runsBat, setRunsBat] = useState(0);
  const [extraType, setExtraType] = useState('');
  const [extras, setExtras] = useState(1);
  const [isWicket, setIsWicket] = useState(false);
  const [wicketType, setWicketType] = useState('caught');
  const [dismissedId, setDismissedId] = useState('');
  const [fielderId, setFielderId] = useState('');
  const [newBatsmanId, setNewBatsmanId] = useState('');
  const [bowlerId, setBowlerId] = useState('');
  const [pitchZone, setPitchZone] = useState('');
  const [shotZone, setShotZone] = useState('');
  const [showZonePicker, setShowZonePicker] = useState(true);
  const [commentary, setCommentary] = useState('');
  const [useAi, setUseAi] = useState(true);
  const [pendingConfirm, setPendingConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  // Match status state
  const [statusVal, setStatusVal] = useState(match.status);
  const [statusText, setStatusText] = useState(match.status_text || '');

  // Start Match (Innings 1 + Toss) state
  const [tossWinnerId, setTossWinnerId] = useState(String(match.team_a_id || ''));
  const [tossDecision, setTossDecision] = useState('bat');
  const [startStriker, setStartStriker] = useState('');
  const [startNonStriker, setStartNonStriker] = useState('');
  const [startBowler, setStartBowler] = useState('');

  // Start 2nd Innings state
  const [inn2Striker, setInn2Striker] = useState('');
  const [inn2NonStriker, setInn2NonStriker] = useState('');
  const [inn2Bowler, setInn2Bowler] = useState('');

  // Moderation state
  const [flagged, setFlagged] = useState([]);
  const [loadingFlagged, setLoadingFlagged] = useState(false);

  // Edit Playing XI state
  const [editTeamSide, setEditTeamSide] = useState('a');
  const [draftLineup, setDraftLineup] = useState([]);

  // Create New Match state
  const [newTitle, setNewTitle] = useState('');
  const [newFormat, setNewFormat] = useState('T20');
  const [newOvers, setNewOvers] = useState('20');
  const [newVenue, setNewVenue] = useState('');
  const [newTeamA, setNewTeamA] = useState('');
  const [newTeamB, setNewTeamB] = useState('');
  const [newScheduledAt, setNewScheduledAt] = useState('');

  const strikerId = activeInnings?.striker_id ? String(activeInnings.striker_id) : '';
  const nonStrikerId = activeInnings?.non_striker_id
    ? String(activeInnings.non_striker_id)
    : '';
  const currentWickets = Number(activeInnings?.wickets || 0);
  const xiSize = battingLineupPlayers.length || 11;
  const maxWickets = Math.max(1, xiSize - 1);
  const isAllOutAlready = currentWickets >= maxWickets;
  const isLastWicket = isWicket && currentWickets + 1 >= maxWickets;

  // Match backend wicket rules per extra type
  const allowedWicketTypes = useMemo(() => {
    if (extraType === 'no_ball' || extraType === 'bye' || extraType === 'leg_bye') {
      return ['run_out'];
    }
    if (extraType === 'wide') {
      return ['stumped', 'run_out', 'hit_wicket'];
    }
    return ALL_WICKET_TYPES;
  }, [extraType]);

  // Only non-dismissed batters currently at the crease
  const creaseBatters = useMemo(() => {
    const list = [];
    const candidates = wicketType === 'run_out' ? [strikerId, nonStrikerId] : [strikerId];
    for (const id of candidates) {
      if (!id || dismissedIdSet.has(id) || list.some((x) => x.id === id)) continue;
      list.push({
        id,
        name: getPlayerName(id),
        tag: id === strikerId ? 'Striker' : 'Non-striker',
      });
    }
    return list;
  }, [wicketType, strikerId, nonStrikerId, dismissedIdSet, getPlayerName]);

  // Only Playing XI batters who are not dismissed and not at the crease
  const eligibleNewBatters = useMemo(() => {
    return battingLineupPlayers.filter(
      (p) => !dismissedIdSet.has(p.id) && p.id !== strikerId && p.id !== nonStrikerId
    );
  }, [battingLineupPlayers, dismissedIdSet, strikerId, nonStrikerId]);

  // Guard against broken match state
  const integrityIssues = useMemo(() => {
    if (!activeInnings || activeInnings.is_completed) return [];
    const issues = [];

    for (const dup of duplicateDismissals) {
      issues.push(
        `${dup.name} is recorded as out ${dup.events.length} times (${dup.events.join(', ')}). A batter cannot be dismissed twice.`
      );
    }

    if (!isAllOutAlready) {
      if (!strikerId) {
        issues.push('Striker is missing on the crease — cannot record a delivery.');
      }
      if (!nonStrikerId) {
        issues.push(
          `Non-striker is missing on the crease while only ${currentWickets} wicket(s) have fallen.`
        );
      }
      if (strikerId && nonStrikerId && strikerId === nonStrikerId) {
        issues.push('Striker and non-striker are set to the same player.');
      }
      if (strikerId && dismissedIdSet.has(strikerId)) {
        issues.push(`Striker (${getPlayerName(strikerId)}) is already out and cannot bat again.`);
      }
      if (nonStrikerId && dismissedIdSet.has(nonStrikerId)) {
        issues.push(
          `Non-striker (${getPlayerName(nonStrikerId)}) is already out and cannot remain on the crease.`
        );
      }
    }

    if (activeScorecardInn && xiSize >= 2) {
      const activeIds = new Set(
        [strikerId, nonStrikerId].filter((id) => id && !dismissedIdSet.has(id))
      );
      const dnbCount = activeScorecardInn.did_not_bat?.length || 0;
      const accounted = currentWickets + activeIds.size + dnbCount;
      if (!isAllOutAlready && accounted !== xiSize) {
        issues.push(
          `Lineup count mismatch: ${currentWickets} wicket(s) + ${activeIds.size} at crease + ${dnbCount} did not bat = ${accounted} (expected ${xiSize}).`
        );
      }
    }

    return issues;
  }, [
    activeInnings,
    activeScorecardInn,
    duplicateDismissals,
    isAllOutAlready,
    strikerId,
    nonStrikerId,
    currentWickets,
    dismissedIdSet,
    xiSize,
    getPlayerName,
  ]);

  // Pre-submit checks for the current form input
  const deliveryErrors = useMemo(() => {
    if (!activeInnings || activeInnings.is_completed) return [];
    const errs = [];

    if (!bowlerId || !bowlingLineupPlayers.some((p) => p.id === bowlerId)) {
      errs.push('Select a bowler from the bowling team Playing XI.');
    }

    if (isWicket) {
      if (!allowedWicketTypes.includes(wicketType)) {
        errs.push(`"${formatWicketLabel(wicketType)}" is not valid on a ${extraType.replace('_', ' ')}.`);
      }

      if (!dismissedId) {
        errs.push('No valid active batter available to dismiss.');
      } else {
        if (dismissedIdSet.has(dismissedId)) {
          errs.push(`${getPlayerName(dismissedId)} is already out and cannot be dismissed again.`);
        }
        if (dismissedId !== strikerId && dismissedId !== nonStrikerId) {
          errs.push('Out batter must be currently at the crease.');
        }
        if (wicketType !== 'run_out' && dismissedId !== strikerId) {
          errs.push(
            `Only the striker can be dismissed by "${formatWicketLabel(wicketType)}". Choose Run Out if the non-striker is out.`
          );
        }
      }

      if (wicketType === 'caught' || wicketType === 'stumped') {
        if (!fielderId) {
          errs.push(
            `Select the bowling-team fielder who took the ${wicketType === 'caught' ? 'catch' : 'stumping'}.`
          );
        } else if (!bowlingLineupPlayers.some((p) => p.id === fielderId)) {
          errs.push('Selected fielder must belong to the bowling team Playing XI.');
        }
      } else if (
        wicketType === 'run_out' &&
        fielderId &&
        !bowlingLineupPlayers.some((p) => p.id === fielderId)
      ) {
        errs.push('Run-out fielder must belong to the bowling team Playing XI.');
      }

      if (!isLastWicket) {
        if (!newBatsmanId) {
          errs.push('Select a New batter before submitting this wicket.');
        } else {
          if (dismissedIdSet.has(newBatsmanId)) {
            errs.push(`${getPlayerName(newBatsmanId)} is already out and cannot come in again.`);
          }
          if (newBatsmanId === strikerId || newBatsmanId === nonStrikerId) {
            errs.push(`${getPlayerName(newBatsmanId)} is already on the crease.`);
          }
        }
      }
    }

    return errs;
  }, [
    activeInnings,
    bowlerId,
    bowlingLineupPlayers,
    isWicket,
    allowedWicketTypes,
    wicketType,
    extraType,
    dismissedId,
    fielderId,
    strikerId,
    nonStrikerId,
    dismissedIdSet,
    isLastWicket,
    newBatsmanId,
    getPlayerName,
  ]);

  const hasBlockingErrors = integrityIssues.length > 0 || deliveryErrors.length > 0;

  useEffect(() => {
    setStatusVal(match.status);
    setStatusText(match.status_text || '');
    setTossWinnerId(String(match.team_a_id || ''));
    setTossDecision('bat');
    setFielderId('');
    setPitchZone('');
    setShotZone('');
    setPendingConfirm(false);
    setFormError('');
  }, [match.id, match.status, match.status_text, match.team_a_id]);

  // Sync bowler from innings when match/innings updates
  useEffect(() => {
    if (activeInnings?.current_bowler_id) {
      setBowlerId(String(activeInnings.current_bowler_id));
    }
  }, [activeInnings?.id, activeInnings?.current_bowler_id]);

  // Ensure bowlerId stays inside the active Playing XI
  useEffect(() => {
    if (bowlingLineupPlayers.length === 0) return;
    setBowlerId((prev) =>
      bowlingLineupPlayers.some((p) => p.id === prev) ? prev : bowlingLineupPlayers[0].id
    );
  }, [bowlingLineupPlayers]);

  // Auto-reset dismissal type (and fielder) if extra type disallows it
  useEffect(() => {
    if (!allowedWicketTypes.includes(wicketType)) {
      setWicketType(allowedWicketTypes[0]);
      setFielderId('');
    }
  }, [allowedWicketTypes, wicketType]);

  // Keep Out batter strictly valid for the selected dismissal type
  useEffect(() => {
    if (!isWicket) return;
    if (wicketType !== 'run_out') {
      setDismissedId(strikerId);
    } else {
      setDismissedId((prev) =>
        creaseBatters.some((b) => b.id === prev) ? prev : creaseBatters[0]?.id || ''
      );
    }
  }, [isWicket, wicketType, strikerId, creaseBatters]);

  // Keep fielderId valid for the selected dismissal type and auto-pick WK for stumped
  useEffect(() => {
    if (!isWicket || !FIELDER_WICKETS.has(wicketType)) {
      if (fielderId) setFielderId('');
      return;
    }
    if (fielderId && !bowlingLineupPlayers.some((p) => p.id === fielderId)) {
      setFielderId('');
      return;
    }
    if (wicketType === 'stumped' && !fielderId) {
      const wk =
        bowlingLineupPlayers.find((p) => p.is_wicket_keeper) ||
        bowlingLineupPlayers.find((p) => p.role === 'wicket_keeper');
      if (wk) setFielderId(wk.id);
    }
  }, [isWicket, wicketType, bowlingLineupPlayers, fielderId]);

  // Clear New batter if they become ineligible
  useEffect(() => {
    if (newBatsmanId && !eligibleNewBatters.some((p) => p.id === newBatsmanId)) {
      setNewBatsmanId('');
    }
  }, [eligibleNewBatters, newBatsmanId]);

  // Cancel pending confirmation if any ball input changes
  useEffect(() => {
    setPendingConfirm(false);
  }, [
    runsBat,
    extraType,
    extras,
    isWicket,
    wicketType,
    dismissedId,
    fielderId,
    newBatsmanId,
    bowlerId,
    pitchZone,
    shotZone,
    match.id,
  ]);

  // Default Create Match teams
  useEffect(() => {
    if (teams.length >= 2 && !newTeamA && !newTeamB) {
      setNewTeamA(String(teams[0].id));
      setNewTeamB(String(teams[1].id));
    }
  }, [teams, newTeamA, newTeamB]);

  // Derive Playing XI pools for Start Match
  const startTeams = useMemo(() => {
    const a = String(match.team_a_id || '');
    const b = String(match.team_b_id || '');
    const winner = tossWinnerId === b ? b : a;
    const loser = winner === a ? b : a;
    const batId = tossDecision === 'bat' ? winner : loser;
    const bowlId = tossDecision === 'bat' ? loser : winner;
    return {
      batId,
      bowlId,
      batPool: getTeamPool(batId),
      bowlPool: getTeamPool(bowlId),
    };
  }, [match.team_a_id, match.team_b_id, tossWinnerId, tossDecision, getTeamPool]);

  useEffect(() => {
    const batIds = new Set(startTeams.batPool.map((p) => p.id));
    const bowlIds = new Set(startTeams.bowlPool.map((p) => p.id));
    setStartStriker((prev) => (batIds.has(prev) ? prev : startTeams.batPool[0]?.id || ''));
    setStartNonStriker((prev) => (batIds.has(prev) ? prev : startTeams.batPool[1]?.id || ''));
    setStartBowler((prev) => {
      if (bowlIds.has(prev)) return prev;
      const prefBowler =
        startTeams.bowlPool.find((p) => p.role === 'bowler') || startTeams.bowlPool[0];
      return prefBowler?.id || '';
    });
  }, [startTeams]);

  // Sync Draft Lineup editor
  const editTeamId = editTeamSide === 'b' ? String(match.team_b_id) : String(match.team_a_id);
  const editTeamName = editTeamSide === 'b' ? match.team_b_short : match.team_a_short;

  useEffect(() => {
    const source = editTeamSide === 'b' ? lineups?.team_b?.players : lineups?.team_a?.players;
    if (Array.isArray(source) && source.length > 0) {
      setDraftLineup(
        source.map((p) => ({
          player_id: String(p.player_id),
          is_captain: Boolean(p.is_captain),
          is_wicket_keeper: Boolean(p.is_wicket_keeper),
        }))
      );
    } else {
      setDraftLineup([]);
    }
  }, [match.id, editTeamSide, lineups]);

  const benchPlayers = useMemo(() => {
    const chosen = new Set(draftLineup.map((d) => d.player_id));
    return players.filter((p) => String(p.team_id) === editTeamId && !chosen.has(String(p.id)));
  }, [players, editTeamId, draftLineup]);

  async function loadFlagged() {
    setLoadingFlagged(true);
    try {
      const data = await apiFetch(`/api/matches/${match.id}/chat/flagged`);
      setFlagged(data.messages || []);
    } catch (err) {
      onToast(err.message, 'error');
    } finally {
      setLoadingFlagged(false);
    }
  }

  useEffect(() => {
    loadFlagged();
  }, [match.id]);

  const lockBatRuns =
    extraType === 'wide' ||
    extraType === 'bye' ||
    extraType === 'leg_bye' ||
    extraType === 'penalty';

  const newOverReady =
    activeInnings &&
    Number(activeInnings.legal_balls) > 0 &&
    Number(activeInnings.legal_balls) % 6 === 0;

  async function submitDelivery() {
    if (integrityIssues.length > 0 || deliveryErrors.length > 0) {
      setFormError(integrityIssues[0] || deliveryErrors[0]);
      setPendingConfirm(false);
      return;
    }

    setFormError('');
    setBusy(true);

    try {
      const payload = {
        runs_bat: lockBatRuns ? 0 : Number(runsBat),
        bowler_id: bowlerId || undefined,
        is_wicket: isWicket,
        use_ai_commentary: useAi && !commentary.trim(),
      };

      if (extraType) {
        payload.extra_type = extraType;
        payload.extras = Number(extras);
      }
      if (pitchZone) {
        payload.pitch_zone = pitchZone;
      }
      if (shotZone) {
        payload.shot_zone = shotZone;
      }
      if (isWicket) {
        payload.wicket_type = wicketType;
        payload.dismissed_player_id = dismissedId;
        if (FIELDER_WICKETS.has(wicketType) && fielderId) {
          payload.fielder_id = fielderId;
        }
        if (!isLastWicket && newBatsmanId) {
          payload.new_batsman_id = newBatsmanId;
        }
      }
      if (commentary.trim()) {
        payload.commentary = commentary.trim();
      }

      const data = await apiFetch(`/api/admin/matches/${match.id}/deliveries`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      onToast(`Recorded #${data.delivery.seq}: ${data.snapshot.status_text}`, 'ok');
      setExtraType('');
      setExtras(1);
      setIsWicket(false);
      setFielderId('');
      setNewBatsmanId('');
      setPitchZone('');
      setShotZone('');
      setCommentary('');
      setRunsBat(0);
      setPendingConfirm(false);
    } catch (err) {
      setFormError(err.message);
      setPendingConfirm(false);
    } finally {
      setBusy(false);
    }
  }

  function handleRecordBall(e) {
    e.preventDefault();
    if (integrityIssues.length > 0 || deliveryErrors.length > 0) {
      setFormError(integrityIssues[0] || deliveryErrors[0]);
      return;
    }
    if (isWicket && !pendingConfirm) {
      setFormError('');
      setPendingConfirm(true);
      return;
    }
    submitDelivery();
  }

  async function handleOverSummary() {
    setBusy(true);
    setFormError('');
    try {
      const data = await apiFetch(`/api/matches/${match.id}/over-summary`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onToast(`AI summary broadcast for Over ${data.over_number}`, 'ok');
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleStartMatch(e) {
    e.preventDefault();
    if (startStriker && startNonStriker && startStriker === startNonStriker) {
      setFormError('Striker and Non-Striker must be two different players.');
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      await apiFetch(`/api/admin/matches/${match.id}/start`, {
        method: 'POST',
        body: JSON.stringify({
          toss_winner_id: tossWinnerId,
          toss_decision: tossDecision,
          striker_id: startStriker,
          non_striker_id: startNonStriker,
          current_bowler_id: startBowler,
        }),
      });
      onToast('Match is now LIVE!', 'ok');
      onRefreshMatch();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusUpdate(e) {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      await apiFetch(`/api/admin/matches/${match.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: statusVal, status_text: statusText }),
      });
      onToast('Match status updated', 'ok');
      onRefreshMatch();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleStartInnings2(e) {
    e.preventDefault();
    if (inn2Striker && inn2NonStriker && inn2Striker === inn2NonStriker) {
      setFormError('Striker and Non-Striker must be two different players.');
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      await apiFetch(`/api/admin/matches/${match.id}/innings`, {
        method: 'POST',
        body: JSON.stringify({
          striker_id: inn2Striker,
          non_striker_id: inn2NonStriker,
          current_bowler_id: inn2Bowler,
        }),
      });
      onToast('2nd innings started!', 'ok');
      onRefreshMatch();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleModerate(messageId, status) {
    try {
      await apiFetch(`/api/matches/${match.id}/chat/${messageId}`, {
        method: 'PATCH',
        body: JSON.stringify({ moderation_status: status }),
      });
      onToast(`Message ${status}`, 'ok');
      loadFlagged();
    } catch (err) {
      onToast(err.message, 'error');
    }
  }

  function moveLineup(idx, dir) {
    setDraftLineup((prev) => {
      const nextIdx = idx + dir;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
      return copy;
    });
  }

  function toggleCaptain(playerId) {
    setDraftLineup((prev) =>
      prev.map((item) => ({
        ...item,
        is_captain: item.player_id === playerId ? !item.is_captain : false,
      }))
    );
  }

  function toggleKeeper(playerId) {
    setDraftLineup((prev) =>
      prev.map((item) => ({
        ...item,
        is_wicket_keeper: item.player_id === playerId ? !item.is_wicket_keeper : false,
      }))
    );
  }

  function removeFromDraft(playerId) {
    setDraftLineup((prev) => prev.filter((item) => item.player_id !== playerId));
  }

  function addToDraft(playerId) {
    setDraftLineup((prev) => {
      if (prev.length >= 11 || prev.some((i) => i.player_id === String(playerId))) {
        return prev;
      }
      return [
        ...prev,
        { player_id: String(playerId), is_captain: false, is_wicket_keeper: false },
      ];
    });
  }

  async function handleSaveLineup() {
    if (draftLineup.length === 0) {
      setFormError('Select at least 1 player for the lineup.');
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      await apiFetch(`/api/admin/matches/${match.id}/lineups`, {
        method: 'PUT',
        body: JSON.stringify({
          team_id: editTeamId,
          players: draftLineup,
        }),
      });
      onToast(`${editTeamName} Playing XI saved`, 'ok');
      onRefreshMatch();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateMatch(e) {
    e.preventDefault();
    if (newTeamA === newTeamB) {
      setFormError('Team A and Team B must be different teams.');
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      const payload = {
        title: newTitle.trim(),
        format: newFormat,
        total_overs: Number(newOvers),
        venue: newVenue.trim(),
        team_a_id: newTeamA,
        team_b_id: newTeamB,
      };
      if (newScheduledAt) {
        payload.scheduled_at = new Date(newScheduledAt).toISOString();
      }
      const data = await apiFetch('/api/admin/matches', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setNewTitle('');
      setNewVenue('');
      setNewScheduledAt('');
      onToast(
        `Created "${data.match.title}" (${data.lineups.team_a_count} vs ${data.lineups.team_b_count} XI)`,
        'ok'
      );
      if (onMatchCreated) onMatchCreated(data.match);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const showStartMatch = match.status === 'upcoming' && innings.length === 0;
  const showStartInnings2 =
    innings.length === 1 && (match.status === 'break' || activeInnings?.is_completed);
  const nextBatTeamPlayers = innings[0] ? getTeamPool(innings[0].bowling_team_id) : [];
  const nextBowlTeamPlayers = innings[0] ? getTeamPool(innings[0].batting_team_id) : [];

  const startSameOpeners = startStriker && startNonStriker && startStriker === startNonStriker;
  const inn2SameOpeners = inn2Striker && inn2NonStriker && inn2Striker === inn2NonStriker;

  return (
    <div className="panel-stack">
      <div className="admin-subtabs">
        <button
          type="button"
          className={`btn-chip ${section === 'scorer' ? 'active' : ''}`}
          onClick={() => {
            setSection('scorer');
            setFormError('');
          }}
        >
          Scorer
        </button>
        <button
          type="button"
          className={`btn-chip ${section === 'field' ? 'active' : ''}`}
          onClick={() => {
            setSection('field');
            setFormError('');
          }}
        >
          Field
        </button>
        <button
          type="button"
          className={`btn-chip ${section === 'lineups' ? 'active' : ''}`}
          onClick={() => {
            setSection('lineups');
            setFormError('');
          }}
        >
          Lineups
        </button>
        <button
          type="button"
          className={`btn-chip ${section === 'create' ? 'active' : ''}`}
          onClick={() => {
            setSection('create');
            setFormError('');
          }}
        >
          + Match
        </button>
        <button
          type="button"
          className={`btn-chip ${section === 'mod' ? 'active' : ''}`}
          onClick={() => {
            setSection('mod');
            setFormError('');
          }}
        >
          Mod ({flagged.length})
        </button>
      </div>

      {section === 'scorer' && (
        <>
          {integrityIssues.length > 0 && (
            <div className="integrity-alert" role="alert">
              <strong>Scoring Blocked — Invalid Match State Detected</strong>
              <ul>
                {integrityIssues.map((msg, i) => (
                  <li key={i}>{msg}</li>
                ))}
              </ul>
              <p className="muted-sm">
                No new deliveries can be recorded until these records are repaired in the database.
              </p>
            </div>
          )}

          {showStartMatch && (
            <form onSubmit={handleStartMatch} className="sub-card stack-form">
              <h4>Start Match (Toss &amp; Openers)</h4>
              <div className="grid-2">
                <label className="field">
                  <span>Toss winner</span>
                  <select value={tossWinnerId} onChange={(e) => setTossWinnerId(e.target.value)}>
                    <option value={String(match.team_a_id)}>
                      {match.team_a_name} ({match.team_a_short})
                    </option>
                    <option value={String(match.team_b_id)}>
                      {match.team_b_name} ({match.team_b_short})
                    </option>
                  </select>
                </label>
                <label className="field">
                  <span>Elected to</span>
                  <select value={tossDecision} onChange={(e) => setTossDecision(e.target.value)}>
                    <option value="bat">Bat first</option>
                    <option value="bowl">Bowl first</option>
                  </select>
                </label>
              </div>
              <label className="field">
                <span>Striker</span>
                <select
                  value={startStriker}
                  onChange={(e) => setStartStriker(e.target.value)}
                  required
                >
                  {startTeams.batPool.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Non-Striker</span>
                <select
                  value={startNonStriker}
                  onChange={(e) => setStartNonStriker(e.target.value)}
                  required
                >
                  {startTeams.batPool.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {startSameOpeners && (
                <p className="inline-err">
                  Striker and Non-Striker must be two different players.
                </p>
              )}
              <label className="field">
                <span>Opening Bowler</span>
                <select
                  value={startBowler}
                  onChange={(e) => setStartBowler(e.target.value)}
                  required
                >
                  {startTeams.bowlPool.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {formError && <p className="inline-err">{formError}</p>}
              <button type="submit" className="btn-primary" disabled={busy || startSameOpeners}>
                {busy ? 'Starting...' : 'Go Live'}
              </button>
            </form>
          )}

          {activeInnings && !activeInnings.is_completed && match.status === 'live' ? (
            <form onSubmit={handleRecordBall} className="sub-card stack-form">
              <div className="sub-head">
                <h4>Record Delivery</h4>
                <button
                  type="button"
                  className="btn-chip"
                  onClick={handleOverSummary}
                  disabled={busy}
                >
                  AI Over Summary
                </button>
              </div>

              {newOverReady && (
                <p className="hint-warn">
                  Over complete—choose the bowler for the new over below before recording.
                </p>
              )}

              <div className="run-buttons">
                {[0, 1, 2, 3, 4, 6].map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`run-btn ${!lockBatRuns && runsBat === r ? 'active' : ''}`}
                    disabled={lockBatRuns}
                    onClick={() => setRunsBat(r)}
                  >
                    {r}
                  </button>
                ))}
              </div>

              <div className="grid-2">
                <label className="field">
                  <span>Extra</span>
                  <select
                    value={extraType}
                    onChange={(e) => {
                      const next = e.target.value;
                      setExtraType(next);
                      setExtras(next === 'penalty' ? 5 : 1);
                      if (
                        next === 'wide' ||
                        next === 'bye' ||
                        next === 'leg_bye' ||
                        next === 'penalty'
                      ) {
                        setRunsBat(0);
                      }
                    }}
                  >
                    <option value="">None</option>
                    <option value="wide">Wide</option>
                    <option value="no_ball">No Ball</option>
                    <option value="bye">Bye</option>
                    <option value="leg_bye">Leg Bye</option>
                    <option value="penalty">Penalty</option>
                  </select>
                </label>

                {extraType ? (
                  <label className="field">
                    <span>Extra runs</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={extras}
                      onChange={(e) => setExtras(e.target.value)}
                    />
                  </label>
                ) : (
                  <label className="field">
                    <span>Bowler (Playing XI)</span>
                    <select value={bowlerId} onChange={(e) => setBowlerId(e.target.value)}>
                      {bowlingLineupPlayers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              {extraType && (
                <label className="field">
                  <span>Bowler (Playing XI)</span>
                  <select value={bowlerId} onChange={(e) => setBowlerId(e.target.value)}>
                    {bowlingLineupPlayers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={isWicket}
                  onChange={(e) => {
                    setIsWicket(e.target.checked);
                    if (!e.target.checked) setFielderId('');
                  }}
                />
                <span>Wicket on this ball</span>
              </label>

              {isWicket && (
                <div className="grid-2">
                  <label className="field">
                    <span>Dismissal</span>
                    <select
                      value={wicketType}
                      onChange={(e) => {
                        setWicketType(e.target.value);
                        setFielderId('');
                      }}
                    >
                      {allowedWicketTypes.map((wt) => (
                        <option key={wt} value={wt}>
                          {formatWicketLabel(wt)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Out batter (crease only)</span>
                    <select
                      value={dismissedId}
                      disabled={wicketType !== 'run_out' || creaseBatters.length === 0}
                      onChange={(e) => setDismissedId(e.target.value)}
                    >
                      {creaseBatters.length === 0 ? (
                        <option value="">No valid batter on crease</option>
                      ) : (
                        creaseBatters.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} ({b.tag})
                          </option>
                        ))
                      )}
                    </select>
                  </label>

                  {FIELDER_WICKETS.has(wicketType) && (
                    <label className="field span-2">
                      <span>
                        {wicketType === 'caught'
                          ? 'Caught by (required — bowling XI)'
                          : wicketType === 'stumped'
                            ? 'Stumped by / Wicket-keeper (required)'
                            : 'Run out fielder (optional — bowling XI)'}
                      </span>
                      <select
                        value={fielderId}
                        onChange={(e) => setFielderId(e.target.value)}
                      >
                        <option value="">
                          {wicketType === 'run_out'
                            ? '— optional / unknown fielder —'
                            : wicketType === 'caught'
                              ? '— select catcher —'
                              : '— select wicket-keeper —'}
                        </option>
                        {bowlingLineupPlayers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                            {p.is_wicket_keeper ? ' (WK)' : ''}
                            {wicketType === 'caught' && p.id === bowlerId ? ' (c & b)' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {!isLastWicket ? (
                    <label className="field span-2">
                      <span>New batter (required — not batted yet)</span>
                      <select
                        value={newBatsmanId}
                        onChange={(e) => setNewBatsmanId(e.target.value)}
                      >
                        <option value="">— select next batter —</option>
                        {eligibleNewBatters.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.batting_order ? `${p.batting_order}. ` : ''}
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <p className="hint-warn span-2">
                      Wicket #{currentWickets + 1} — innings will end (all out). No new batter needed.
                    </p>
                  )}
                </div>
              )}

              {/* Optional Heat Map Zone Picker */}
              <div className="hm-picker">
                <div className="hm-picker-head">
                  <button
                    type="button"
                    className="hm-picker-toggle"
                    onClick={() => setShowZonePicker((v) => !v)}
                  >
                    {showZonePicker ? '▾' : '▸'} Pitch &amp; Shot Zone (optional)
                  </button>
                  {(pitchZone || shotZone) && (
                    <button
                      type="button"
                      className="btn-chip"
                      onClick={() => {
                        setPitchZone('');
                        setShotZone('');
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>

                {(pitchZone || shotZone) && !showZonePicker && (
                  <p className="muted-sm">
                    {pitchZone ? `Pitch: ${formatPitchZone(pitchZone)}` : ''}
                    {pitchZone && shotZone ? ' · ' : ''}
                    {shotZone ? `Shot: ${formatShotZone(shotZone)}` : ''}
                  </p>
                )}

                {showZonePicker && (
                  <div className="hm-picker-body">
                    <div className="hm-mini-pitch">
                      <div className="hm-mini-label">
                        Pitch zone (bowler → batter, RHB)
                        {pitchZone && <span className="hm-sel-tag">{formatPitchZone(pitchZone)}</span>}
                      </div>
                      <div className="hm-mini-cols">
                        <span />
                        {PITCH_LINES.map((l) => (
                          <span key={l.id}>{l.label}</span>
                        ))}
                      </div>
                      {PITCH_LENGTHS.map((len) => (
                        <div key={len.id} className="hm-mini-row">
                          <span className="hm-mini-row-lbl">{len.label}</span>
                          {PITCH_LINES.map((line) => {
                            const id = `${len.id}_${line.id}`;
                            return (
                              <button
                                key={id}
                                type="button"
                                className={`hm-mini-cell ${pitchZone === id ? 'active' : ''}`}
                                onClick={() => setPitchZone((prev) => (prev === id ? '' : id))}
                                title={`${len.label} ${line.label}`}
                              />
                            );
                          })}
                        </div>
                      ))}
                    </div>

                    <div>
                      <div className="hm-mini-label">
                        Shot direction (optional)
                        {shotZone && <span className="hm-sel-tag">{formatShotZone(shotZone)}</span>}
                      </div>
                      <div className="hm-shot-chips">
                        {SHOT_ZONES.map((z) => (
                          <button
                            key={z.id}
                            type="button"
                            className={`hm-shot-chip ${shotZone === z.id ? 'active' : ''}`}
                            onClick={() => setShotZone((prev) => (prev === z.id ? '' : z.id))}
                          >
                            {z.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <label className="field">
                <span>Custom commentary (optional)</span>
                <input
                  type="text"
                  value={commentary}
                  onChange={(e) => setCommentary(e.target.value)}
                  placeholder="Leave blank for auto / Gemini commentary"
                />
              </label>

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={useAi}
                  disabled={Boolean(commentary.trim())}
                  onChange={(e) => setUseAi(e.target.checked)}
                />
                <span>Generate commentary with Gemini AI</span>
              </label>

              {deliveryErrors.length > 0 && (
                <div className="integrity-alert" role="alert">
                  <strong>Cannot submit yet:</strong>
                  <ul>
                    {deliveryErrors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}

              {pendingConfirm && isWicket && !hasBlockingErrors && (
                <div className="confirm-wicket-box" role="alertdialog" aria-label="Confirm wicket">
                  <strong>Confirm Wicket — Nothing saved yet</strong>
                  <div className="confirm-grid">
                    <span>OUT:</span>
                    <strong>
                      {getPlayerName(dismissedId)} ({formatWicketLabel(wicketType)})
                    </strong>
                    <span>Bowler:</span>
                    <span>{getPlayerName(bowlerId)}</span>
                    {FIELDER_WICKETS.has(wicketType) && (
                      <>
                        <span>
                          {wicketType === 'caught'
                            ? 'Caught by:'
                            : wicketType === 'stumped'
                              ? 'Stumped by:'
                              : 'Fielder:'}
                        </span>
                        <strong>
                          {fielderId
                            ? fielderId === bowlerId && wicketType === 'caught'
                              ? `${getPlayerName(fielderId)} (c & b)`
                              : getPlayerName(fielderId)
                            : 'Not specified'}
                        </strong>
                      </>
                    )}
                    {(pitchZone || shotZone) && (
                      <>
                        <span>Zones:</span>
                        <span>
                          {pitchZone ? formatPitchZone(pitchZone) : '—'} /{' '}
                          {shotZone ? formatShotZone(shotZone) : '—'}
                        </span>
                      </>
                    )}
                    <span>IN:</span>
                    <strong>
                      {isLastWicket ? 'All out — innings ends' : getPlayerName(newBatsmanId)}
                    </strong>
                    <span>After ball:</span>
                    <span>
                      {currentWickets + 1} down ·{' '}
                      {isLastWicket ? 0 : Math.max(0, eligibleNewBatters.length - 1)} left to bat
                    </span>
                  </div>
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busy}
                      onClick={() => setPendingConfirm(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn-danger"
                      disabled={busy}
                      onClick={submitDelivery}
                    >
                      {busy ? 'Saving...' : 'Confirm & Save Wicket'}
                    </button>
                  </div>
                </div>
              )}

              {formError && <p className="inline-err">{formError}</p>}

              {!pendingConfirm && (
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={busy || hasBlockingErrors}
                >
                  {busy ? 'Recording...' : isWicket ? 'Review Wicket' : 'Record Ball'}
                </button>
              )}
            </form>
          ) : !showStartMatch ? (
            <div className="sub-card">
              <p className="muted-sm">
                Ball-by-ball scoring is available when the match is <strong>live</strong> with an
                active innings.
              </p>
            </div>
          ) : null}

          {showStartInnings2 && (
            <form onSubmit={handleStartInnings2} className="sub-card stack-form">
              <h4>Start 2nd Innings</h4>
              <label className="field">
                <span>Striker</span>
                <select
                  value={inn2Striker}
                  onChange={(e) => setInn2Striker(e.target.value)}
                  required
                >
                  <option value="">Select batter</option>
                  {nextBatTeamPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Non-Striker</span>
                <select
                  value={inn2NonStriker}
                  onChange={(e) => setInn2NonStriker(e.target.value)}
                  required
                >
                  <option value="">Select batter</option>
                  {nextBatTeamPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {inn2SameOpeners && (
                <p className="inline-err">
                  Striker and Non-Striker must be two different players.
                </p>
              )}
              <label className="field">
                <span>Opening Bowler</span>
                <select
                  value={inn2Bowler}
                  onChange={(e) => setInn2Bowler(e.target.value)}
                  required
                >
                  <option value="">Select bowler</option>
                  {nextBowlTeamPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {formError && <p className="inline-err">{formError}</p>}
              <button type="submit" className="btn-primary" disabled={busy || inn2SameOpeners}>
                Start Chase
              </button>
            </form>
          )}

          <form onSubmit={handleStatusUpdate} className="sub-card stack-form">
            <h4>Match Status</h4>
            <div className="grid-2">
              <label className="field">
                <span>Status</span>
                <select value={statusVal} onChange={(e) => setStatusVal(e.target.value)}>
                  <option value="upcoming">upcoming</option>
                  <option value="live">live</option>
                  <option value="break">break</option>
                  <option value="completed">completed</option>
                </select>
              </label>
              <label className="field">
                <span>Status text</span>
                <input
                  type="text"
                  value={statusText}
                  onChange={(e) => setStatusText(e.target.value)}
                  maxLength={255}
                />
              </label>
            </div>
            {formError && <p className="inline-err">{formError}</p>}
            <button type="submit" className="btn-secondary" disabled={busy}>
              Update Status
            </button>
          </form>
        </>
      )}

      {section === 'field' && (
        <FieldMapEditor
          match={match}
          activeInnings={activeInnings}
          bowlingPlayers={bowlingLineupPlayers}
          fieldMaps={fieldMaps}
          onSaved={onFieldMapSaved}
          onToast={onToast}
        />
      )}

      {section === 'lineups' && (
        <div className="sub-card stack-form">
          <div className="segment-row" style={{ marginBottom: 4 }}>
            <button
              type="button"
              className={`segment-btn ${editTeamSide === 'a' ? 'active' : ''}`}
              onClick={() => setEditTeamSide('a')}
            >
              {match.team_a_short} XI
            </button>
            <button
              type="button"
              className={`segment-btn ${editTeamSide === 'b' ? 'active' : ''}`}
              onClick={() => setEditTeamSide('b')}
            >
              {match.team_b_short} XI
            </button>
          </div>

          <p className="muted-sm">
            {draftLineup.length}/11 selected — order sets the batting list.
          </p>

          <div className="lineup-edit-list">
            {draftLineup.map((item, idx) => {
              const pl = playerById.get(item.player_id);
              return (
                <div key={item.player_id} className="lineup-edit-row">
                  <span className="le-num">{idx + 1}</span>
                  <span className="le-name">{pl?.name || `Player ${item.player_id}`}</span>
                  <div className="le-actions">
                    <button
                      type="button"
                      className={`le-pill ${item.is_captain ? 'on-c' : ''}`}
                      onClick={() => toggleCaptain(item.player_id)}
                      title="Captain"
                    >
                      C
                    </button>
                    <button
                      type="button"
                      className={`le-pill ${item.is_wicket_keeper ? 'on-wk' : ''}`}
                      onClick={() => toggleKeeper(item.player_id)}
                      title="Wicket-Keeper"
                    >
                      WK
                    </button>
                    <button
                      type="button"
                      className="le-pill"
                      onClick={() => moveLineup(idx, -1)}
                      disabled={idx === 0}
                      title="Move up"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="le-pill"
                      onClick={() => moveLineup(idx, 1)}
                      disabled={idx === draftLineup.length - 1}
                      title="Move down"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="le-pill del"
                      onClick={() => removeFromDraft(item.player_id)}
                      title="Remove"
                    >
                      ×
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {benchPlayers.length > 0 && (
            <div className="bench-box">
              <span className="muted-sm">Bench ({benchPlayers.length}):</span>
              <div className="dnb-chips" style={{ marginTop: 6 }}>
                {benchPlayers.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    className="dnb-chip"
                    disabled={draftLineup.length >= 11}
                    onClick={() => addToDraft(pl.id)}
                  >
                    + {pl.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {formError && <p className="inline-err">{formError}</p>}

          <button
            type="button"
            className="btn-primary"
            disabled={busy || draftLineup.length === 0}
            onClick={handleSaveLineup}
          >
            {busy ? 'Saving...' : `Save ${editTeamName} Playing XI`}
          </button>
        </div>
      )}

      {section === 'create' && (
        <form onSubmit={handleCreateMatch} className="sub-card stack-form">
          <h4>Create New Match</h4>
          <p className="muted-sm">
            Auto-populates both Playing XIs (up to 11 players each) and opens the match.
          </p>

          <label className="field">
            <span>Title</span>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g., India vs Australia - 3rd T20I"
              maxLength={160}
              required
            />
          </label>

          <div className="grid-2">
            <label className="field">
              <span>Format</span>
              <select
                value={newFormat}
                onChange={(e) => {
                  const f = e.target.value;
                  setNewFormat(f);
                  if (f === 'ODI') setNewOvers('50');
                  else if (f === 'T10') setNewOvers('10');
                  else setNewOvers('20');
                }}
              >
                <option value="T20">T20</option>
                <option value="ODI">ODI</option>
                <option value="T10">T10</option>
              </select>
            </label>
            <label className="field">
              <span>Overs per innings</span>
              <input
                type="number"
                min={1}
                max={50}
                value={newOvers}
                onChange={(e) => setNewOvers(e.target.value)}
                required
              />
            </label>
          </div>

          <label className="field">
            <span>Venue</span>
            <input
              type="text"
              value={newVenue}
              onChange={(e) => setNewVenue(e.target.value)}
              placeholder="e.g., M. Chinnaswamy Stadium, Bengaluru"
              maxLength={160}
              required
            />
          </label>

          <div className="grid-2">
            <label className="field">
              <span>Team A</span>
              <select value={newTeamA} onChange={(e) => setNewTeamA(e.target.value)} required>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.short_name})
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Team B</span>
              <select value={newTeamB} onChange={(e) => setNewTeamB(e.target.value)} required>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.short_name})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="field">
            <span>Scheduled time (optional)</span>
            <input
              type="datetime-local"
              value={newScheduledAt}
              onChange={(e) => setNewScheduledAt(e.target.value)}
            />
          </label>

          {formError && <p className="inline-err">{formError}</p>}

          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? 'Creating...' : 'Create Match & Launch'}
          </button>
        </form>
      )}

      {section === 'mod' && (
        <div className="sub-card">
          <div className="sub-head">
            <h4>Moderation Queue ({flagged.length})</h4>
            <button
              type="button"
              className="btn-chip"
              onClick={loadFlagged}
              disabled={loadingFlagged}
            >
              {loadingFlagged ? '...' : 'Refresh'}
            </button>
          </div>
          {flagged.length === 0 ? (
            <p className="muted-sm">No flagged or removed chat messages.</p>
          ) : (
            <div className="mod-list">
              {flagged.map((m) => (
                <div key={m.id} className="mod-item">
                  <div className="mod-meta">
                    <strong>{m.user_name}</strong>
                    <span className="badge">{m.moderation_status}</span>
                  </div>
                  <p className="mod-body">{m.body}</p>
                  {m.moderation_reason && <p className="muted-sm">{m.moderation_reason}</p>}
                  <div className="btn-row">
                    {m.moderation_status !== 'approved' && (
                      <button
                        type="button"
                        className="btn-chip ok"
                        onClick={() => handleModerate(m.id, 'approved')}
                      >
                        Approve
                      </button>
                    )}
                    {m.moderation_status !== 'removed' && (
                      <button
                        type="button"
                        className="btn-chip err"
                        onClick={() => handleModerate(m.id, 'removed')}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}