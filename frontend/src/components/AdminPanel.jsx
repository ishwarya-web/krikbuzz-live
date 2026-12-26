import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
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

const WICKET_LABELS = {
  caught: 'Caught',
  bowled: 'Bowled',
  lbw: 'LBW',
  run_out: 'Run Out',
  stumped: 'Stumped',
  hit_wicket: 'Hit Wicket',
};

function getPitchLengthLabel(t, len) {
  return t(`admin.pitchLength.${len.id}`, len.label);
}

function getPitchLineLabel(t, line) {
  return t(`admin.pitchLine.${line.id}`, line.label);
}

function formatPitchZone(zoneId, t) {
  if (!zoneId) return '';
  for (const len of PITCH_LENGTHS) {
    if (zoneId.startsWith(`${len.id}_`)) {
      const lineId = zoneId.slice(len.id.length + 1);
      const line = PITCH_LINES.find((l) => l.id === lineId);
      const lenLbl = getPitchLengthLabel(t, len);
      const lineLbl = line ? getPitchLineLabel(t, line) : lineId;
      return `${lenLbl} ${lineLbl}`;
    }
  }
  return zoneId;
}

function formatShotZone(zoneId, t) {
  if (!zoneId) return '';
  const zone = SHOT_ZONES.find((z) => z.id === zoneId);
  return zone ? t(`admin.shotZone.${zone.id}`, zone.label) : zoneId;
}

function formatWicketLabel(type, t) {
  const fallback = WICKET_LABELS[type] || type;
  return t(`admin.wicketType.${type}`, fallback);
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
  const { t } = useTranslation();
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
  const [formErrors, setFormErrors] = useState({});

  const setFieldError = useCallback((scope, message) => {
    setFormErrors((prev) => ({ ...prev, [scope]: message }));
  }, []);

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
        tag:
          id === strikerId
            ? t('admin.role.striker', 'Striker')
            : t('admin.role.nonStriker', 'Non-striker'),
      });
    }
    return list;
  }, [wicketType, strikerId, nonStrikerId, dismissedIdSet, getPlayerName, t]);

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
        t('admin.integrity.duplicateDismissal', {
          name: dup.name,
          count: dup.events.length,
          events: dup.events.join(', '),
          defaultValue:
            '{{name}} is recorded as out {{count}} times ({{events}}). A batter cannot be dismissed twice.',
        })
      );
    }

    if (!isAllOutAlready) {
      if (!strikerId) {
        issues.push(
          t(
            'admin.integrity.missingStriker',
            'Striker is missing on the crease — cannot record a delivery.'
          )
        );
      }
      if (!nonStrikerId) {
        issues.push(
          t('admin.integrity.missingNonStriker', {
            wickets: currentWickets,
            defaultValue:
              'Non-striker is missing on the crease while only {{wickets}} wicket(s) have fallen.',
          })
        );
      }
      if (strikerId && nonStrikerId && strikerId === nonStrikerId) {
        issues.push(
          t(
            'admin.integrity.sameBatters',
            'Striker and non-striker are set to the same player.'
          )
        );
      }
      if (strikerId && dismissedIdSet.has(strikerId)) {
        issues.push(
          t('admin.integrity.strikerOut', {
            name: getPlayerName(strikerId),
            defaultValue: 'Striker ({{name}}) is already out and cannot bat again.',
          })
        );
      }
      if (nonStrikerId && dismissedIdSet.has(nonStrikerId)) {
        issues.push(
          t('admin.integrity.nonStrikerOut', {
            name: getPlayerName(nonStrikerId),
            defaultValue:
              'Non-striker ({{name}}) is already out and cannot remain on the crease.',
          })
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
          t('admin.integrity.lineupMismatch', {
            wickets: currentWickets,
            crease: activeIds.size,
            dnb: dnbCount,
            accounted,
            expected: xiSize,
            defaultValue:
              'Lineup count mismatch: {{wickets}} wicket(s) + {{crease}} at crease + {{dnb}} did not bat = {{accounted}} (expected {{expected}}).',
          })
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
    t,
  ]);

  // Pre-submit checks for the current form input
  const deliveryErrors = useMemo(() => {
    if (!activeInnings || activeInnings.is_completed) return [];
    const errs = [];

    if (!bowlerId || !bowlingLineupPlayers.some((p) => p.id === bowlerId)) {
      errs.push(
        t('admin.validation.bowler', 'Select a bowler from the bowling team Playing XI.')
      );
    }

    if (isWicket) {
      if (!allowedWicketTypes.includes(wicketType)) {
        errs.push(
          t('admin.validation.invalidDismissalForExtra', {
            wicket: formatWicketLabel(wicketType, t),
            extra: extraType.replace('_', ' '),
            defaultValue: '"{{wicket}}" is not valid on a {{extra}}.',
          })
        );
      }

      if (!dismissedId) {
        errs.push(
          t('admin.validation.noOutBatter', 'No valid active batter available to dismiss.')
        );
      } else {
        if (dismissedIdSet.has(dismissedId)) {
          errs.push(
            t('admin.validation.alreadyOut', {
              name: getPlayerName(dismissedId),
              defaultValue: '{{name}} is already out and cannot be dismissed again.',
            })
          );
        }
        if (dismissedId !== strikerId && dismissedId !== nonStrikerId) {
          errs.push(
            t(
              'admin.validation.batterNotOnCrease',
              'Out batter must be currently at the crease.'
            )
          );
        }
        if (wicketType !== 'run_out' && dismissedId !== strikerId) {
          errs.push(
            t('admin.validation.strikerOnlyDismissal', {
              wicket: formatWicketLabel(wicketType, t),
              defaultValue:
                'Only the striker can be dismissed by "{{wicket}}". Choose Run Out if the non-striker is out.',
            })
          );
        }
      }

      if (wicketType === 'caught' || wicketType === 'stumped') {
        if (!fielderId) {
          errs.push(
            wicketType === 'caught'
              ? t(
                  'admin.validation.catcherRequired',
                  'Select the bowling-team fielder who took the catch.'
                )
              : t(
                  'admin.validation.stumperRequired',
                  'Select the bowling-team fielder who took the stumping.'
                )
          );
        } else if (!bowlingLineupPlayers.some((p) => p.id === fielderId)) {
          errs.push(
            t(
              'admin.validation.fielderTeam',
              'Selected fielder must belong to the bowling team Playing XI.'
            )
          );
        }
      } else if (
        wicketType === 'run_out' &&
        fielderId &&
        !bowlingLineupPlayers.some((p) => p.id === fielderId)
      ) {
        errs.push(
          t(
            'admin.validation.runOutFielderTeam',
            'Run-out fielder must belong to the bowling team Playing XI.'
          )
        );
      }

      if (!isLastWicket) {
        if (!newBatsmanId) {
          errs.push(
            t(
              'admin.validation.newBatterRequired',
              'Select a New batter before submitting this wicket.'
            )
          );
        } else {
          if (dismissedIdSet.has(newBatsmanId)) {
            errs.push(
              t('admin.validation.newBatterOut', {
                name: getPlayerName(newBatsmanId),
                defaultValue: '{{name}} is already out and cannot come in again.',
              })
            );
          }
          if (newBatsmanId === strikerId || newBatsmanId === nonStrikerId) {
            errs.push(
              t('admin.validation.newBatterOnCrease', {
                name: getPlayerName(newBatsmanId),
                defaultValue: '{{name}} is already on the crease.',
              })
            );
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
    t,
  ]);

  const hasBlockingErrors = integrityIssues.length > 0 || deliveryErrors.length > 0;

  // Keep status controls synced without resetting active scorer inputs
  useEffect(() => {
    setStatusVal(match.status);
    setStatusText(match.status_text || '');
  }, [match.id, match.status, match.status_text]);

  // Reset match-scoped inputs when switching matches
  useEffect(() => {
    setTossWinnerId(String(match.team_a_id || ''));
    setTossDecision('bat');
    setInn2Striker('');
    setInn2NonStriker('');
    setInn2Bowler('');
    setFielderId('');
    setPitchZone('');
    setShotZone('');
    setPendingConfirm(false);
    setFormErrors({});
  }, [match.id, match.team_a_id]);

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

  // Derive & auto-populate Playing XI pools for 2nd Innings
  const firstInningsId = innings[0]?.id ?? null;
  const firstInningsBattingTeamId = innings[0]?.batting_team_id ?? null;
  const firstInningsBowlingTeamId = innings[0]?.bowling_team_id ?? null;

  const nextBatTeamPlayers = useMemo(
    () => (firstInningsBowlingTeamId ? getTeamPool(firstInningsBowlingTeamId) : []),
    [firstInningsBowlingTeamId, getTeamPool]
  );

  const nextBowlTeamPlayers = useMemo(
    () => (firstInningsBattingTeamId ? getTeamPool(firstInningsBattingTeamId) : []),
    [firstInningsBattingTeamId, getTeamPool]
  );

  useEffect(() => {
    if (!firstInningsId) {
      setInn2Striker('');
      setInn2NonStriker('');
      setInn2Bowler('');
      return;
    }
    const batIds = new Set(nextBatTeamPlayers.map((p) => p.id));
    const bowlIds = new Set(nextBowlTeamPlayers.map((p) => p.id));
    setInn2Striker((prev) => (batIds.has(prev) ? prev : nextBatTeamPlayers[0]?.id || ''));
    setInn2NonStriker((prev) => (batIds.has(prev) ? prev : nextBatTeamPlayers[1]?.id || ''));
    setInn2Bowler((prev) => {
      if (bowlIds.has(prev)) return prev;
      const prefBowler =
        nextBowlTeamPlayers.find((p) => p.role === 'bowler') || nextBowlTeamPlayers[0];
      return prefBowler?.id || '';
    });
  }, [match.id, firstInningsId, nextBatTeamPlayers, nextBowlTeamPlayers]);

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
      setFieldError('delivery', integrityIssues[0] || deliveryErrors[0]);
      setPendingConfirm(false);
      return;
    }

    setFieldError('delivery', '');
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

      onToast(
        t('admin.toast.recorded', {
          seq: data.delivery.seq,
          statusText: data.snapshot.status_text,
          defaultValue: 'Recorded #{{seq}}: {{statusText}}',
        }),
        'ok'
      );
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
      setFieldError('delivery', err.message);
      setPendingConfirm(false);
    } finally {
      setBusy(false);
    }
  }

  function handleRecordBall(e) {
    e.preventDefault();
    if (integrityIssues.length > 0 || deliveryErrors.length > 0) {
      setFieldError('delivery', integrityIssues[0] || deliveryErrors[0]);
      return;
    }
    if (isWicket && !pendingConfirm) {
      setFieldError('delivery', '');
      setPendingConfirm(true);
      return;
    }
    submitDelivery();
  }

  async function handleOverSummary() {
    setBusy(true);
    setFieldError('delivery', '');
    try {
      const data = await apiFetch(`/api/matches/${match.id}/over-summary`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onToast(
        t('admin.toast.overSummary', {
          over: data.over_number,
          defaultValue: 'AI summary broadcast for Over {{over}}',
        }),
        'ok'
      );
    } catch (err) {
      setFieldError('delivery', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleStartMatch(e) {
    e.preventDefault();
    if (startStriker && startNonStriker && startStriker === startNonStriker) {
      setFieldError(
        'start',
        t(
          'admin.validation.differentOpeners',
          'Striker and Non-Striker must be two different players.'
        )
      );
      return;
    }
    setBusy(true);
    setFieldError('start', '');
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
      onToast(t('admin.toast.matchLive', 'Match is now LIVE!'), 'ok');
      onRefreshMatch();
    } catch (err) {
      setFieldError('start', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusUpdate(e) {
    e.preventDefault();
    setBusy(true);
    setFieldError('status', '');
    try {
      await apiFetch(`/api/admin/matches/${match.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: statusVal, status_text: statusText }),
      });
      onToast(t('admin.toast.statusUpdated', 'Match status updated'), 'ok');
      onRefreshMatch();
    } catch (err) {
      setFieldError('status', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleStartInnings2(e) {
    e.preventDefault();
    if (inn2Striker && inn2NonStriker && inn2Striker === inn2NonStriker) {
      setFieldError(
        'innings2',
        t(
          'admin.validation.differentOpeners',
          'Striker and Non-Striker must be two different players.'
        )
      );
      return;
    }
    setBusy(true);
    setFieldError('innings2', '');
    try {
      await apiFetch(`/api/admin/matches/${match.id}/innings`, {
        method: 'POST',
        body: JSON.stringify({
          striker_id: inn2Striker,
          non_striker_id: inn2NonStriker,
          current_bowler_id: inn2Bowler,
        }),
      });
      onToast(t('admin.toast.innings2Started', '2nd innings started!'), 'ok');
      onRefreshMatch();
    } catch (err) {
      setFieldError('innings2', err.message);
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
      onToast(
        t('admin.toast.moderated', {
          status,
          defaultValue: 'Message {{status}}',
        }),
        'ok'
      );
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
      setFieldError(
        'lineup',
        t('admin.validation.lineupMin', 'Select at least 1 player for the lineup.')
      );
      return;
    }
    setBusy(true);
    setFieldError('lineup', '');
    try {
      await apiFetch(`/api/admin/matches/${match.id}/lineups`, {
        method: 'PUT',
        body: JSON.stringify({
          team_id: editTeamId,
          players: draftLineup,
        }),
      });
      onToast(
        t('admin.toast.lineupSaved', {
          team: editTeamName,
          defaultValue: '{{team}} Playing XI saved',
        }),
        'ok'
      );
      onRefreshMatch();
    } catch (err) {
      setFieldError('lineup', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateMatch(e) {
    e.preventDefault();
    if (newTeamA === newTeamB) {
      setFieldError(
        'create',
        t('admin.validation.differentTeams', 'Team A and Team B must be different teams.')
      );
      return;
    }
    setBusy(true);
    setFieldError('create', '');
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
        t('admin.toast.matchCreated', {
          title: data.match.title,
          teamACount: data.lineups.team_a_count,
          teamBCount: data.lineups.team_b_count,
          defaultValue: 'Created "{{title}}" ({{teamACount}} vs {{teamBCount}} XI)',
        }),
        'ok'
      );
      if (onMatchCreated) onMatchCreated(data.match);
    } catch (err) {
      setFieldError('create', err.message);
    } finally {
      setBusy(false);
    }
  }

  function handleSectionChange(nextSection) {
    setSection(nextSection);
    setFormErrors({});
  }

  const showStartMatch = match.status === 'upcoming' && innings.length === 0;
  const showStartInnings2 =
    innings.length === 1 && (match.status === 'break' || activeInnings?.is_completed);

  const startSameOpeners = startStriker && startNonStriker && startStriker === startNonStriker;
  const inn2SameOpeners = inn2Striker && inn2NonStriker && inn2Striker === inn2NonStriker;

  return (
    <div className="panel-stack">
      <div className="admin-subtabs">
        <button
          type="button"
          className={`btn-chip ${section === 'scorer' ? 'active' : ''}`}
          onClick={() => handleSectionChange('scorer')}
        >
          {t('admin.tabs.scorer', 'Scorer')}
        </button>
        <button
          type="button"
          className={`btn-chip ${section === 'field' ? 'active' : ''}`}
          onClick={() => handleSectionChange('field')}
        >
          {t('admin.tabs.field', 'Field')}
        </button>
        <button
          type="button"
          className={`btn-chip ${section === 'lineups' ? 'active' : ''}`}
          onClick={() => handleSectionChange('lineups')}
        >
          {t('admin.tabs.lineups', 'Lineups')}
        </button>
        <button
          type="button"
          className={`btn-chip ${section === 'create' ? 'active' : ''}`}
          onClick={() => handleSectionChange('create')}
        >
          {t('admin.tabs.create', '+ Match')}
        </button>
        <button
          type="button"
          className={`btn-chip ${section === 'mod' ? 'active' : ''}`}
          onClick={() => handleSectionChange('mod')}
        >
          {t('admin.tabs.mod', {
            count: flagged.length,
            defaultValue: 'Mod ({{count}})',
          })}
        </button>
      </div>

      {section === 'scorer' && (
        <>
          {integrityIssues.length > 0 && (
            <div className="integrity-alert" role="alert">
              <strong>
                {t(
                  'admin.integrity.blockedTitle',
                  'Scoring Blocked — Invalid Match State Detected'
                )}
              </strong>
              <ul>
                {integrityIssues.map((msg, i) => (
                  <li key={i}>{msg}</li>
                ))}
              </ul>
              <p className="muted-sm">
                {t(
                  'admin.integrity.blockedHint',
                  'No new deliveries can be recorded until these records are repaired in the database.'
                )}
              </p>
            </div>
          )}

          {showStartMatch && (
            <form onSubmit={handleStartMatch} className="sub-card stack-form">
              <h4>{t('admin.start.title', 'Start Match (Toss & Openers)')}</h4>
              <div className="grid-2">
                <label className="field">
                  <span>{t('admin.start.tossWinner', 'Toss winner')}</span>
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
                  <span>{t('admin.start.electedTo', 'Elected to')}</span>
                  <select value={tossDecision} onChange={(e) => setTossDecision(e.target.value)}>
                    <option value="bat">{t('admin.start.batFirst', 'Bat first')}</option>
                    <option value="bowl">{t('admin.start.bowlFirst', 'Bowl first')}</option>
                  </select>
                </label>
              </div>
              <label className="field">
                <span>{t('admin.role.striker', 'Striker')}</span>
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
                <span>{t('admin.role.nonStriker', 'Non-Striker')}</span>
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
                  {t(
                    'admin.validation.differentOpeners',
                    'Striker and Non-Striker must be two different players.'
                  )}
                </p>
              )}
              <label className="field">
                <span>{t('admin.start.openingBowler', 'Opening Bowler')}</span>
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
              {formErrors.start && <p className="inline-err">{formErrors.start}</p>}
              <button type="submit" className="btn-primary" disabled={busy || startSameOpeners}>
                {busy
                  ? t('admin.start.starting', 'Starting...')
                  : t('admin.start.goLive', 'Go Live')}
              </button>
            </form>
          )}

          {activeInnings && !activeInnings.is_completed && match.status === 'live' ? (
            <form onSubmit={handleRecordBall} className="sub-card stack-form">
              <div className="sub-head">
                <h4>{t('admin.scoring.title', 'Record Delivery')}</h4>
                <button
                  type="button"
                  className="btn-chip"
                  onClick={handleOverSummary}
                  disabled={busy}
                >
                  {t('admin.scoring.aiOverSummary', 'AI Over Summary')}
                </button>
              </div>

              {newOverReady && (
                <p className="hint-warn">
                  {t(
                    'admin.scoring.newOverReady',
                    'Over complete—choose the bowler for the new over below before recording.'
                  )}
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
                  <span>{t('admin.scoring.extra', 'Extra')}</span>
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
                    <option value="">{t('admin.extra.none', 'None')}</option>
                    <option value="wide">{t('admin.extra.wide', 'Wide')}</option>
                    <option value="no_ball">{t('admin.extra.noBall', 'No Ball')}</option>
                    <option value="bye">{t('admin.extra.bye', 'Bye')}</option>
                    <option value="leg_bye">{t('admin.extra.legBye', 'Leg Bye')}</option>
                    <option value="penalty">{t('admin.extra.penalty', 'Penalty')}</option>
                  </select>
                </label>

                {extraType ? (
                  <label className="field">
                    <span>{t('admin.scoring.extraRuns', 'Extra runs')}</span>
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
                    <span>{t('admin.scoring.bowler', 'Bowler (Playing XI)')}</span>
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
                  <span>{t('admin.scoring.bowler', 'Bowler (Playing XI)')}</span>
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
                <span>{t('admin.scoring.wicketOnBall', 'Wicket on this ball')}</span>
              </label>

              {isWicket && (
                <div className="grid-2">
                  <label className="field">
                    <span>{t('admin.scoring.dismissal', 'Dismissal')}</span>
                    <select
                      value={wicketType}
                      onChange={(e) => {
                        setWicketType(e.target.value);
                        setFielderId('');
                      }}
                    >
                      {allowedWicketTypes.map((wt) => (
                        <option key={wt} value={wt}>
                          {formatWicketLabel(wt, t)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>{t('admin.scoring.outBatter', 'Out batter (crease only)')}</span>
                    <select
                      value={dismissedId}
                      disabled={wicketType !== 'run_out' || creaseBatters.length === 0}
                      onChange={(e) => setDismissedId(e.target.value)}
                    >
                      {creaseBatters.length === 0 ? (
                        <option value="">
                          {t('admin.scoring.noValidBatter', 'No valid batter on crease')}
                        </option>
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
                          ? t('admin.scoring.caughtBy', 'Caught by (required — bowling XI)')
                          : wicketType === 'stumped'
                            ? t(
                                'admin.scoring.stumpedBy',
                                'Stumped by / Wicket-keeper (required)'
                              )
                            : t(
                                'admin.scoring.runOutFielder',
                                'Run out fielder (optional — bowling XI)'
                              )}
                      </span>
                      <select
                        value={fielderId}
                        onChange={(e) => setFielderId(e.target.value)}
                      >
                        <option value="">
                          {wicketType === 'run_out'
                            ? t('admin.scoring.optionalFielder', '— optional / unknown fielder —')
                            : wicketType === 'caught'
                              ? t('admin.scoring.selectCatcher', '— select catcher —')
                              : t('admin.scoring.selectKeeper', '— select wicket-keeper —')}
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
                      <span>
                        {t('admin.scoring.newBatter', 'New batter (required — not batted yet)')}
                      </span>
                      <select
                        value={newBatsmanId}
                        onChange={(e) => setNewBatsmanId(e.target.value)}
                      >
                        <option value="">
                          {t('admin.scoring.selectNextBatter', '— select next batter —')}
                        </option>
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
                      {t('admin.scoring.allOutNotice', {
                        wicket: currentWickets + 1,
                        defaultValue:
                          'Wicket #{{wicket}} — innings will end (all out). No new batter needed.',
                      })}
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
                    {showZonePicker ? '▾' : '▸'}{' '}
                    {t('admin.zones.toggle', 'Pitch & Shot Zone (optional)')}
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
                      {t('admin.zones.clear', 'Clear')}
                    </button>
                  )}
                </div>

                {(pitchZone || shotZone) && !showZonePicker && (
                  <p className="muted-sm">
                    {pitchZone
                      ? `${t('admin.zones.pitchLabel', 'Pitch')}: ${formatPitchZone(pitchZone, t)}`
                      : ''}
                    {pitchZone && shotZone ? ' · ' : ''}
                    {shotZone
                      ? `${t('admin.zones.shotLabel', 'Shot')}: ${formatShotZone(shotZone, t)}`
                      : ''}
                  </p>
                )}

                {showZonePicker && (
                  <div className="hm-picker-body">
                    <div className="hm-mini-pitch">
                      <div className="hm-mini-label">
                        {t('admin.zones.pitchHeading', 'Pitch zone (bowler → batter, RHB)')}
                        {pitchZone && (
                          <span className="hm-sel-tag">{formatPitchZone(pitchZone, t)}</span>
                        )}
                      </div>
                      <div className="hm-mini-cols">
                        <span />
                        {PITCH_LINES.map((l) => (
                          <span key={l.id}>{getPitchLineLabel(t, l)}</span>
                        ))}
                      </div>
                      {PITCH_LENGTHS.map((len) => (
                        <div key={len.id} className="hm-mini-row">
                          <span className="hm-mini-row-lbl">{getPitchLengthLabel(t, len)}</span>
                          {PITCH_LINES.map((line) => {
                            const id = `${len.id}_${line.id}`;
                            return (
                              <button
                                key={id}
                                type="button"
                                className={`hm-mini-cell ${pitchZone === id ? 'active' : ''}`}
                                onClick={() => setPitchZone((prev) => (prev === id ? '' : id))}
                                title={`${getPitchLengthLabel(t, len)} ${getPitchLineLabel(t, line)}`}
                              />
                            );
                          })}
                        </div>
                      ))}
                    </div>

                    <div>
                      <div className="hm-mini-label">
                        {t('admin.zones.shotHeading', 'Shot direction (optional)')}
                        {shotZone && (
                          <span className="hm-sel-tag">{formatShotZone(shotZone, t)}</span>
                        )}
                      </div>
                      <div className="hm-shot-chips">
                        {SHOT_ZONES.map((z) => (
                          <button
                            key={z.id}
                            type="button"
                            className={`hm-shot-chip ${shotZone === z.id ? 'active' : ''}`}
                            onClick={() => setShotZone((prev) => (prev === z.id ? '' : z.id))}
                          >
                            {t(`admin.shotZone.${z.id}`, z.label)}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <label className="field">
                <span>{t('admin.scoring.customCommentary', 'Custom commentary (optional)')}</span>
                <input
                  type="text"
                  value={commentary}
                  onChange={(e) => setCommentary(e.target.value)}
                  placeholder={t(
                    'admin.scoring.commentaryPlaceholder',
                    'Leave blank for auto / Gemini commentary'
                  )}
                />
              </label>

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={useAi}
                  disabled={Boolean(commentary.trim())}
                  onChange={(e) => setUseAi(e.target.checked)}
                />
                <span>{t('admin.scoring.useAi', 'Generate commentary with Gemini AI')}</span>
              </label>

              {deliveryErrors.length > 0 && (
                <div className="integrity-alert" role="alert">
                  <strong>{t('admin.validation.cannotSubmit', 'Cannot submit yet:')}</strong>
                  <ul>
                    {deliveryErrors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}

              {pendingConfirm && isWicket && !hasBlockingErrors && (
                <div
                  className="confirm-wicket-box"
                  role="alertdialog"
                  aria-label={t('admin.confirm.aria', 'Confirm wicket')}
                >
                  <strong>
                    {t('admin.confirm.title', 'Confirm Wicket — Nothing saved yet')}
                  </strong>
                  <div className="confirm-grid">
                    <span>{t('admin.confirm.out', 'OUT:')}</span>
                    <strong>
                      {getPlayerName(dismissedId)} ({formatWicketLabel(wicketType, t)})
                    </strong>
                    <span>{t('admin.confirm.bowler', 'Bowler:')}</span>
                    <span>{getPlayerName(bowlerId)}</span>
                    {FIELDER_WICKETS.has(wicketType) && (
                      <>
                        <span>
                          {wicketType === 'caught'
                            ? t('admin.confirm.caughtBy', 'Caught by:')
                            : wicketType === 'stumped'
                              ? t('admin.confirm.stumpedBy', 'Stumped by:')
                              : t('admin.confirm.fielder', 'Fielder:')}
                        </span>
                        <strong>
                          {fielderId
                            ? fielderId === bowlerId && wicketType === 'caught'
                              ? `${getPlayerName(fielderId)} (c & b)`
                              : getPlayerName(fielderId)
                            : t('admin.confirm.notSpecified', 'Not specified')}
                        </strong>
                      </>
                    )}
                    {(pitchZone || shotZone) && (
                      <>
                        <span>{t('admin.confirm.zones', 'Zones:')}</span>
                        <span>
                          {pitchZone ? formatPitchZone(pitchZone, t) : '—'} /{' '}
                          {shotZone ? formatShotZone(shotZone, t) : '—'}
                        </span>
                      </>
                    )}
                    <span>{t('admin.confirm.in', 'IN:')}</span>
                    <strong>
                      {isLastWicket
                        ? t('admin.confirm.allOut', 'All out — innings ends')
                        : getPlayerName(newBatsmanId)}
                    </strong>
                    <span>{t('admin.confirm.afterBall', 'After ball:')}</span>
                    <span>
                      {t('admin.confirm.afterBallValue', {
                        wickets: currentWickets + 1,
                        remaining: isLastWicket ? 0 : Math.max(0, eligibleNewBatters.length - 1),
                        defaultValue: '{{wickets}} down · {{remaining}} left to bat',
                      })}
                    </span>
                  </div>
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busy}
                      onClick={() => setPendingConfirm(false)}
                    >
                      {t('admin.common.cancel', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      className="btn-danger"
                      disabled={busy}
                      onClick={submitDelivery}
                    >
                      {busy
                        ? t('admin.common.saving', 'Saving...')
                        : t('admin.confirm.saveWicket', 'Confirm & Save Wicket')}
                    </button>
                  </div>
                </div>
              )}

              {formErrors.delivery && <p className="inline-err">{formErrors.delivery}</p>}

              {!pendingConfirm && (
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={busy || hasBlockingErrors}
                >
                  {busy
                    ? t('admin.scoring.recording', 'Recording...')
                    : isWicket
                      ? t('admin.scoring.reviewWicket', 'Review Wicket')
                      : t('admin.scoring.recordBall', 'Record Ball')}
                </button>
              )}
            </form>
          ) : !showStartMatch ? (
            <div className="sub-card">
              <p className="muted-sm">
                {t('admin.scoring.liveOnlyPrefix', 'Ball-by-ball scoring is available when the match is')}{' '}
                <strong>{t('admin.status.live', 'live')}</strong>{' '}
                {t('admin.scoring.liveOnlySuffix', 'with an active innings.')}
              </p>
            </div>
          ) : null}

          {showStartInnings2 && (
            <form onSubmit={handleStartInnings2} className="sub-card stack-form">
              <h4>{t('admin.innings2.title', 'Start 2nd Innings')}</h4>
              <label className="field">
                <span>{t('admin.role.striker', 'Striker')}</span>
                <select
                  value={inn2Striker}
                  onChange={(e) => setInn2Striker(e.target.value)}
                  required
                >
                  <option value="">{t('admin.innings2.selectBatter', 'Select batter')}</option>
                  {nextBatTeamPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t('admin.role.nonStriker', 'Non-Striker')}</span>
                <select
                  value={inn2NonStriker}
                  onChange={(e) => setInn2NonStriker(e.target.value)}
                  required
                >
                  <option value="">{t('admin.innings2.selectBatter', 'Select batter')}</option>
                  {nextBatTeamPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {inn2SameOpeners && (
                <p className="inline-err">
                  {t(
                    'admin.validation.differentOpeners',
                    'Striker and Non-Striker must be two different players.'
                  )}
                </p>
              )}
              <label className="field">
                <span>{t('admin.start.openingBowler', 'Opening Bowler')}</span>
                <select
                  value={inn2Bowler}
                  onChange={(e) => setInn2Bowler(e.target.value)}
                  required
                >
                  <option value="">{t('admin.innings2.selectBowler', 'Select bowler')}</option>
                  {nextBowlTeamPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {formErrors.innings2 && <p className="inline-err">{formErrors.innings2}</p>}
              <button type="submit" className="btn-primary" disabled={busy || inn2SameOpeners}>
                {t('admin.innings2.startChase', 'Start Chase')}
              </button>
            </form>
          )}

          <form onSubmit={handleStatusUpdate} className="sub-card stack-form">
            <h4>{t('admin.statusForm.title', 'Match Status')}</h4>
            <div className="grid-2">
              <label className="field">
                <span>{t('admin.statusForm.status', 'Status')}</span>
                <select value={statusVal} onChange={(e) => setStatusVal(e.target.value)}>
                  <option value="upcoming">{t('admin.status.upcoming', 'upcoming')}</option>
                  <option value="live">{t('admin.status.live', 'live')}</option>
                  <option value="break">{t('admin.status.break', 'break')}</option>
                  <option value="completed">{t('admin.status.completed', 'completed')}</option>
                </select>
              </label>
              <label className="field">
                <span>{t('admin.statusForm.statusText', 'Status text')}</span>
                <input
                  type="text"
                  value={statusText}
                  onChange={(e) => setStatusText(e.target.value)}
                  maxLength={255}
                />
              </label>
            </div>
            {formErrors.status && <p className="inline-err">{formErrors.status}</p>}
            <button type="submit" className="btn-secondary" disabled={busy}>
              {t('admin.statusForm.update', 'Update Status')}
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
            {t('admin.lineups.countHint', {
              count: draftLineup.length,
              defaultValue: '{{count}}/11 selected — order sets the batting list.',
            })}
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
                      title={t('admin.lineups.captain', 'Captain')}
                    >
                      C
                    </button>
                    <button
                      type="button"
                      className={`le-pill ${item.is_wicket_keeper ? 'on-wk' : ''}`}
                      onClick={() => toggleKeeper(item.player_id)}
                      title={t('admin.lineups.keeper', 'Wicket-Keeper')}
                    >
                      WK
                    </button>
                    <button
                      type="button"
                      className="le-pill"
                      onClick={() => moveLineup(idx, -1)}
                      disabled={idx === 0}
                      title={t('admin.lineups.moveUp', 'Move up')}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="le-pill"
                      onClick={() => moveLineup(idx, 1)}
                      disabled={idx === draftLineup.length - 1}
                      title={t('admin.lineups.moveDown', 'Move down')}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="le-pill del"
                      onClick={() => removeFromDraft(item.player_id)}
                      title={t('admin.lineups.remove', 'Remove')}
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
              <span className="muted-sm">
                {t('admin.lineups.bench', {
                  count: benchPlayers.length,
                  defaultValue: 'Bench ({{count}}):',
                })}
              </span>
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

          {formErrors.lineup && <p className="inline-err">{formErrors.lineup}</p>}

          <button
            type="button"
            className="btn-primary"
            disabled={busy || draftLineup.length === 0}
            onClick={handleSaveLineup}
          >
            {busy
              ? t('admin.common.saving', 'Saving...')
              : t('admin.lineups.save', {
                  team: editTeamName,
                  defaultValue: 'Save {{team}} Playing XI',
                })}
          </button>
        </div>
      )}

      {section === 'create' && (
        <form onSubmit={handleCreateMatch} className="sub-card stack-form">
          <h4>{t('admin.create.title', 'Create New Match')}</h4>
          <p className="muted-sm">
            {t(
              'admin.create.hint',
              'Auto-populates both Playing XIs (up to 11 players each) and opens the match.'
            )}
          </p>

          <label className="field">
            <span>{t('admin.create.matchTitle', 'Title')}</span>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={t(
                'admin.create.titlePlaceholder',
                'e.g., India vs Australia - 3rd T20I'
              )}
              maxLength={160}
              required
            />
          </label>

          <div className="grid-2">
            <label className="field">
              <span>{t('admin.create.format', 'Format')}</span>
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
              <span>{t('admin.create.overs', 'Overs per innings')}</span>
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
            <span>{t('admin.create.venue', 'Venue')}</span>
            <input
              type="text"
              value={newVenue}
              onChange={(e) => setNewVenue(e.target.value)}
              placeholder={t(
                'admin.create.venuePlaceholder',
                'e.g., M. Chinnaswamy Stadium, Bengaluru'
              )}
              maxLength={160}
              required
            />
          </label>

          <div className="grid-2">
            <label className="field">
              <span>{t('admin.create.teamA', 'Team A')}</span>
              <select value={newTeamA} onChange={(e) => setNewTeamA(e.target.value)} required>
                {teams.map((tItem) => (
                  <option key={tItem.id} value={tItem.id}>
                    {tItem.name} ({tItem.short_name})
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t('admin.create.teamB', 'Team B')}</span>
              <select value={newTeamB} onChange={(e) => setNewTeamB(e.target.value)} required>
                {teams.map((tItem) => (
                  <option key={tItem.id} value={tItem.id}>
                    {tItem.name} ({tItem.short_name})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="field">
            <span>{t('admin.create.scheduledAt', 'Scheduled time (optional)')}</span>
            <input
              type="datetime-local"
              value={newScheduledAt}
              onChange={(e) => setNewScheduledAt(e.target.value)}
            />
          </label>

          {formErrors.create && <p className="inline-err">{formErrors.create}</p>}

          <button type="submit" className="btn-primary" disabled={busy}>
            {busy
              ? t('admin.create.creating', 'Creating...')
              : t('admin.create.submit', 'Create Match & Launch')}
          </button>
        </form>
      )}

      {section === 'mod' && (
        <div className="sub-card">
          <div className="sub-head">
            <h4>
              {t('admin.mod.title', {
                count: flagged.length,
                defaultValue: 'Moderation Queue ({{count}})',
              })}
            </h4>
            <button
              type="button"
              className="btn-chip"
              onClick={loadFlagged}
              disabled={loadingFlagged}
            >
              {loadingFlagged ? '...' : t('admin.common.refresh', 'Refresh')}
            </button>
          </div>
          {flagged.length === 0 ? (
            <p className="muted-sm">
              {t('admin.mod.empty', 'No flagged or removed chat messages.')}
            </p>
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
                        {t('admin.mod.approve', 'Approve')}
                      </button>
                    )}
                    {m.moderation_status !== 'removed' && (
                      <button
                        type="button"
                        className="btn-chip err"
                        onClick={() => handleModerate(m.id, 'removed')}
                      >
                        {t('admin.mod.remove', 'Remove')}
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