import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { apiFetch, getToken, setToken } from './api.js';
import AuthModal from './components/AuthModal.jsx';
import AdminPanel from './components/AdminPanel.jsx';
import PlayingXIIntro from './components/PlayingXIIntro.jsx';
import MatchCanvasFlash from './components/MatchCanvasFlash.jsx';
import ScorecardPanel from './components/ScorecardPanel.jsx';
import PlayerDrawer from './components/PlayerDrawer.jsx';
import NotificationBell, {
  loadNotifPrefs,
  saveNotifPrefs,
  sendMatchNotification,
} from './components/NotificationBell.jsx';
import HeatMapPanel from './components/HeatMapPanel.jsx';

function mergeDeliveries(existing, incoming) {
  const map = new Map();
  for (const d of existing) map.set(String(d.seq), d);
  for (const d of incoming) map.set(String(d.seq), d);
  return [...map.values()].sort((a, b) => Number(b.seq) - Number(a.seq));
}

function formatBallBadge(d) {
  if (d.is_wicket) return { label: 'W', cls: 'ball-w' };
  if (d.extra_type === 'wide') return { label: d.extras > 1 ? `${d.extras}Wd` : 'Wd', cls: 'ball-ex' };
  if (d.extra_type === 'no_ball') return { label: 'Nb', cls: 'ball-ex' };
  if (d.extra_type === 'bye') return { label: `${d.extras}B`, cls: 'ball-ex' };
  if (d.extra_type === 'leg_bye') return { label: `${d.extras}Lb`, cls: 'ball-ex' };
  if (d.extra_type === 'penalty') return { label: `${d.extras}P`, cls: 'ball-ex' };
  if (d.runs_bat === 6) return { label: '6', cls: 'ball-6' };
  if (d.runs_bat === 4) return { label: '4', cls: 'ball-4' };
  return { label: String(d.runs_bat), cls: d.runs_bat === 0 ? 'ball-0' : 'ball-run' };
}

function FlipDigits({ value }) {
  const str = String(value ?? 0);
  const len = str.length;
  return (
    <span className="flip-group">
      {str.split('').map((ch, idx) => {
        const place = len - 1 - idx;
        return (
          <span key={`${place}-${ch}`} className="flip-plate flip-animate" aria-hidden="true">
            {ch}
          </span>
        );
      })}
    </span>
  );
}

function ThemeIcon({ theme }) {
  if (theme === 'dark') {
    return (
      <svg
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
      </svg>
    );
  }
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

export default function App() {
  const { t, i18n } = useTranslation();

  const [theme, setTheme] = useState(() => {
    try {
      const attr = document.documentElement.getAttribute('data-theme');
      if (attr === 'dark' || attr === 'light') return attr;
      const saved = localStorage.getItem('krikbuzz_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // Ignore storage errors
    }
    return 'light';
  });

  const [health, setHealth] = useState(null);
  const [wsStatus, setWsStatus] = useState('connecting');
  const [user, setUser] = useState(null);
  const [showAuth, setShowAuth] = useState(false);

  const [matches, setMatches] = useState([]);
  const [teams, setTeams] = useState([]);
  const [players, setPlayers] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [matchDetail, setMatchDetail] = useState(null);
  const [lineups, setLineups] = useState(null);
  const [scorecard, setScorecard] = useState(null);
  const [showIntro, setShowIntro] = useState(false);
  const [flash, setFlash] = useState(null);
  const [drawer, setDrawer] = useState(null);
  const [deliveries, setDeliveries] = useState([]);
  const [overSummary, setOverSummary] = useState(null);

  const [mainTab, setMainTab] = useState('feed');
  const [activeTab, setActiveTab] = useState('predictions');
  const [toast, setToast] = useState(null);

  // Notifications
  const [notifPrefs, setNotifPrefs] = useState(loadNotifPrefs);
  const [notifHistory, setNotifHistory] = useState([]);
  const [unreadAlerts, setUnreadAlerts] = useState(0);

  // Predictions
  const [predSummary, setPredSummary] = useState(null);
  const [myPreds, setMyPreds] = useState({ total_points: 0, predictions: [] });
  const [leaderboard, setLeaderboard] = useState([]);
  const [predOver, setPredOver] = useState('');
  const [predRuns, setPredRuns] = useState('8');
  const [predWicket, setPredWicket] = useState(false);
  const [predBusy, setPredBusy] = useState(false);

  // Chat
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);

  // Gemini Q&A
  const [qaList, setQaList] = useState([]);
  const [qaQuestion, setQaQuestion] = useState('');
  const [qaType, setQaType] = useState('ask_match');
  const [qaBusy, setQaBusy] = useState(false);

  const lastSeqRef = useRef('0');
  const toastTimerRef = useRef(null);
  const flashTimerRef = useRef(null);
  const notifPrefsRef = useRef(notifPrefs);

  const currentLang = (i18n.resolvedLanguage || 'en').split('-')[0];

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('krikbuzz_theme', theme);
    } catch {
      // Ignore storage errors
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#f0a814' : '#ffb61e');
    }
  }, [theme]);

  const showToast = useCallback((message, kind = 'ok') => {
    setToast({ message, kind });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 4000);
  }, []);

  useEffect(() => {
    notifPrefsRef.current = notifPrefs;
    saveNotifPrefs(notifPrefs);
  }, [notifPrefs]);

  const pushAlert = useCallback(
    (category, { title, body, tag, kind = 'info' }, force = false) => {
      const prefs = notifPrefsRef.current;
      if (!force && !prefs[category]) return;

      const entry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title,
        body,
        kind,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setNotifHistory((prev) => [entry, ...prev].slice(0, 15));
      setUnreadAlerts((c) => c + 1);
      sendMatchNotification({ title, body, tag, kind, prefs });
      if (force) showToast(`${title} — ${body}`, 'ok');
    },
    [showToast]
  );

  const pushAlertRef = useRef(pushAlert);
  useEffect(() => {
    pushAlertRef.current = pushAlert;
  }, [pushAlert]);

  const triggerFlash = useCallback((payload) => {
    setFlash(payload);
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setFlash(null), 2200);
  }, []);

  const openPlayerDrawer = useCallback((playerId) => {
    if (!playerId) return;
    setDrawer({ mode: 'player', playerId: String(playerId), teamId: null });
  }, []);

  const openTeamDrawer = useCallback((teamId) => {
    if (!teamId) return;
    setDrawer({ mode: 'team', playerId: null, teamId: String(teamId) });
  }, []);

  const handleIntroComplete = useCallback(() => {
    if (selectedId) {
      sessionStorage.setItem(`krikbuzz_intro_seen_${selectedId}`, '1');
    }
    setShowIntro(false);
  }, [selectedId]);

  const handleReplayIntro = useCallback(async () => {
    if (!selectedId) return;
    let current = lineups;
    if (!current || String(current.match?.id) !== String(selectedId)) {
      try {
        current = await apiFetch(`/api/matches/${selectedId}/lineups`);
        setLineups(current);
      } catch (err) {
        showToast(err.message, 'error');
        return;
      }
    }
    const hasPlayers =
      (current?.team_a?.players?.length || 0) > 0 ||
      (current?.team_b?.players?.length || 0) > 0;
    if (!hasPlayers) {
      showToast(i18n.t('toasts.noLineups'), 'error');
      return;
    }
    setShowIntro(true);
  }, [selectedId, lineups, showToast, i18n]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  const playerNameById = useMemo(() => {
    const map = new Map();
    for (const p of players) map.set(String(p.id), p.name);
    return map;
  }, [players]);

  // Boot: health, matches, teams, players, existing session
  useEffect(() => {
    let cancelled = false;

    async function boot() {
      try {
        const [h, m, teamRes, p] = await Promise.all([
          apiFetch('/api/health'),
          apiFetch('/api/matches'),
          apiFetch('/api/teams'),
          apiFetch('/api/players'),
        ]);
        if (cancelled) return;
        setHealth(h);
        setTeams(teamRes.teams || []);
        setPlayers(p.players || []);
        const list = m.matches || [];
        setMatches(list);
        if (list.length > 0) {
          setSelectedId(String(list[0].id));
        }
      } catch (err) {
        if (!cancelled) showToast(i18n.t('toasts.startupFailed', { msg: err.message }), 'error');
      }

      if (getToken()) {
        try {
          const me = await apiFetch('/api/auth/me');
          if (!cancelled) setUser(me.user);
        } catch {
          setToken('');
          if (!cancelled) setUser(null);
        }
      }
    }

    boot();
    return () => {
      cancelled = true;
    };
  }, [showToast, i18n]);

  const refreshScorecard = useCallback(async (matchId) => {
    if (!matchId) return;
    try {
      const sc = await apiFetch(`/api/matches/${matchId}/scorecard`);
      setScorecard(sc);
    } catch {
      // Silent refresh
    }
  }, []);

  const loadMatchBundle = useCallback(
    async (matchId) => {
      if (!matchId) return null;
      try {
        const [detail, delRes, chatRes, qaRes, sumRes, lbRes, lineupRes, scRes] =
          await Promise.all([
            apiFetch(`/api/matches/${matchId}`),
            apiFetch(`/api/matches/${matchId}/deliveries?sinceSeq=0&limit=200`),
            apiFetch(`/api/matches/${matchId}/chat?limit=50`),
            apiFetch(`/api/matches/${matchId}/qa?limit=20`),
            apiFetch(`/api/matches/${matchId}/predictions/summary`),
            apiFetch(`/api/matches/${matchId}/leaderboard`),
            apiFetch(`/api/matches/${matchId}/lineups`),
            apiFetch(`/api/matches/${matchId}/scorecard`),
          ]);

        setMatchDetail(detail);
        setLineups(lineupRes);
        setScorecard(scRes);
        const sorted = mergeDeliveries([], delRes.deliveries || []);
        setDeliveries(sorted);
        lastSeqRef.current = String(detail.match?.last_seq || (sorted[0]?.seq ?? '0'));
        setChatMessages(chatRes.messages || []);
        setQaList(qaRes.interactions || []);
        setPredSummary(sumRes);
        setPredOver(String(sumRes.over_number || ''));
        setLeaderboard(lbRes.leaderboard || []);
        return lineupRes;
      } catch (err) {
        showToast(err.message, 'error');
        return null;
      }
    },
    [showToast]
  );

  const loadPredictionPanels = useCallback(async (matchId) => {
    if (!matchId) return;
    try {
      const [sumRes, lbRes] = await Promise.all([
        apiFetch(`/api/matches/${matchId}/predictions/summary`),
        apiFetch(`/api/matches/${matchId}/leaderboard`),
      ]);
      setPredSummary(sumRes);
      setPredOver(String(sumRes.over_number || ''));
      setLeaderboard(lbRes.leaderboard || []);
      if (getToken()) {
        const mine = await apiFetch(`/api/matches/${matchId}/predictions/me`);
        setMyPreds(mine);
      }
    } catch {
      // Silent refresh
    }
  }, []);

  const handleMatchCreated = useCallback(async (newMatch) => {
    try {
      const m = await apiFetch('/api/matches');
      setMatches(m.matches || []);
    } catch {
      // Refresh fallback handled on next load
    }
    setSelectedId(String(newMatch.id));
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    setOverSummary(null);
    setFlash(null);
    setShowIntro(false);
    if (activeTab === 'admin' && user?.role !== 'admin') {
      setActiveTab('predictions');
    }
    loadMatchBundle(selectedId).then((lu) => {
      if (cancelled || !lu) return;
      const hasPlayers =
        (lu.team_a?.players?.length || 0) > 0 ||
        (lu.team_b?.players?.length || 0) > 0;
      if (hasPlayers && !sessionStorage.getItem(`krikbuzz_intro_seen_${selectedId}`)) {
        setShowIntro(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedId, loadMatchBundle]);

  useEffect(() => {
    if (!selectedId || !user) {
      setMyPreds({ total_points: 0, predictions: [] });
      return;
    }
    apiFetch(`/api/matches/${selectedId}/predictions/me`)
      .then(setMyPreds)
      .catch(() => {});
  }, [selectedId, user]);

  // Real-time WebSocket subscription for the selected match (with reconnect + catchup)
  useEffect(() => {
    if (!selectedId) return;
    let closed = false;
    let ws = null;
    let retryTimer = null;

    function connect() {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

      ws.onopen = () => {
        if (closed) return;
        setWsStatus('connected');
        ws.send(
          JSON.stringify({
            type: 'subscribe',
            matchId: selectedId,
            sinceSeq: lastSeqRef.current,
          })
        );
      };

      ws.onmessage = (event) => {
        if (closed) return;
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === 'catchup' && Array.isArray(msg.deliveries)) {
          setDeliveries((prev) => mergeDeliveries(prev, msg.deliveries));
          const maxSeq = msg.deliveries.reduce(
            (acc, d) => (Number(d.seq) > Number(acc) ? String(d.seq) : acc),
            lastSeqRef.current
          );
          lastSeqRef.current = maxSeq;
          refreshScorecard(selectedId);
        }

        if (msg.type === 'delivery' && msg.delivery && msg.snapshot) {
          const s = msg.snapshot;
          const d = msg.delivery;
          lastSeqRef.current = String(d.seq);

          setDeliveries((prev) => mergeDeliveries(prev, [d]));
          refreshScorecard(selectedId);

          if (d.is_wicket) {
            triggerFlash({
              id: `${d.seq}-${Date.now()}`,
              kind: 'wicket',
              badge: i18n.t('flash.outBadge'),
              title: i18n.t('flash.wicketTitle'),
              subtitle: `${d.dismissed_player_name || d.batsman_name} (${String(d.wicket_type || 'out').replace(/_/g, ' ')})`,
              meta: `${d.bowler_name} • ${i18n.t('overWord')} ${d.over_number}.${d.ball_in_over}`,
            });
            pushAlertRef.current?.('wickets', {
              title: `WICKET! ${d.dismissed_player_name || d.batsman_name}`,
              body: `${d.bowler_name} • ${String(d.wicket_type || 'out').replace(/_/g, ' ')} • ${s.batting_team_short} ${s.runs}/${s.wickets} (${s.overs})`,
              tag: `ball-${s.match_id}-${d.seq}`,
              kind: 'wicket',
            });
          } else if (Number(d.runs_bat) === 6) {
            triggerFlash({
              id: `${d.seq}-${Date.now()}`,
              kind: 'six',
              badge: '6',
              title: i18n.t('flash.sixTitle'),
              subtitle: i18n.t('flash.sixSub', {
                batter: d.batsman_name,
                bowler: d.bowler_name,
              }),
              meta: `${i18n.t('overWord')} ${d.over_number}.${d.ball_in_over} • ${s.batting_team_short} ${s.runs}/${s.wickets}`,
            });
            pushAlertRef.current?.('boundaries', {
              title: `SIX! ${d.batsman_name}`,
              body: `Off ${d.bowler_name} • ${s.batting_team_short} ${s.runs}/${s.wickets} (${s.overs})`,
              tag: `ball-${s.match_id}-${d.seq}`,
              kind: 'six',
            });
          } else if (Number(d.runs_bat) === 4) {
            triggerFlash({
              id: `${d.seq}-${Date.now()}`,
              kind: 'four',
              badge: '4',
              title: i18n.t('flash.fourTitle'),
              subtitle: i18n.t('flash.fourSub', {
                batter: d.batsman_name,
                bowler: d.bowler_name,
              }),
              meta: `${i18n.t('overWord')} ${d.over_number}.${d.ball_in_over} • ${s.batting_team_short} ${s.runs}/${s.wickets}`,
            });
            pushAlertRef.current?.('boundaries', {
              title: `FOUR! ${d.batsman_name}`,
              body: `Off ${d.bowler_name} • ${s.batting_team_short} ${s.runs}/${s.wickets} (${s.overs})`,
              tag: `ball-${s.match_id}-${d.seq}`,
              kind: 'four',
            });
          }

          setMatches((prev) =>
            prev.map((m) =>
              String(m.id) === String(s.match_id)
                ? {
                    ...m,
                    current_runs: s.runs,
                    current_wickets: s.wickets,
                    current_overs: s.overs,
                    current_run_rate: s.run_rate,
                    status: s.status,
                    status_text: s.status_text,
                    last_seq: s.last_seq,
                  }
                : m
            )
          );

          setMatchDetail((prev) => {
            if (!prev || String(prev.match?.id) !== String(s.match_id)) return prev;
            const nextInnings = prev.innings.map((inn) =>
              Number(inn.innings_number) === Number(s.innings_number)
                ? {
                    ...inn,
                    runs: s.runs,
                    wickets: s.wickets,
                    legal_balls: s.legal_balls,
                    extras: s.extras,
                    overs: s.overs,
                    run_rate: s.run_rate,
                    striker_id: s.striker_id,
                    non_striker_id: s.non_striker_id,
                    current_bowler_id: s.current_bowler_id,
                    striker_name:
                      playerNameById.get(String(s.striker_id)) || inn.striker_name,
                    non_striker_name:
                      playerNameById.get(String(s.non_striker_id)) || inn.non_striker_name,
                    current_bowler_name:
                      playerNameById.get(String(s.current_bowler_id)) || inn.current_bowler_name,
                  }
                : inn
            );
            return {
              ...prev,
              match: {
                ...prev.match,
                status: s.status,
                status_text: s.status_text,
                last_seq: s.last_seq,
                winner_team_id: s.winner_team_id,
              },
              innings: nextInnings,
            };
          });
        }

        if (msg.type === 'lineup_updated') {
          apiFetch(`/api/matches/${selectedId}/lineups`)
            .then(setLineups)
            .catch(() => {});
          refreshScorecard(selectedId);
        }

        if (msg.type === 'over_complete') {
          loadPredictionPanels(selectedId);
          pushAlertRef.current?.('overSummary', {
            title: `Over ${msg.over_number} complete`,
            body: msg.snapshot
              ? `${msg.snapshot.batting_team_short} ${msg.snapshot.runs}/${msg.snapshot.wickets} (${msg.snapshot.overs})`
              : 'Over finished',
            tag: `over-${selectedId}-${msg.over_number}`,
            kind: 'info',
          });
        }

        if (msg.type === 'predictions_settled') {
          showToast(
            i18n.t(
              msg.actual_wicket ? 'toasts.overSettledWicket' : 'toasts.overSettled',
              { over: msg.over_number, runs: msg.actual_runs }
            ),
            'ok'
          );
          loadPredictionPanels(selectedId);
          pushAlertRef.current?.('predictions', {
            title: `Over ${msg.over_number} predictions settled`,
            body: `Actual: ${msg.actual_runs} runs${msg.actual_wicket ? ' + Wicket' : ''}`,
            tag: `pred-${selectedId}-${msg.over_number}`,
            kind: 'info',
          });
        }

        if (msg.type === 'match_status') {
          pushAlertRef.current?.('matchStatus', {
            title: `Match ${String(msg.status || 'update').toUpperCase()}`,
            body: msg.status_text || 'Match status updated',
            tag: `status-${selectedId}-${msg.status || 'update'}`,
            kind: 'info',
          });
          apiFetch(`/api/matches/${selectedId}`)
            .then((detail) => setMatchDetail(detail))
            .catch(() => {});
          apiFetch('/api/matches')
            .then((m) => setMatches(m.matches || []))
            .catch(() => {});
          refreshScorecard(selectedId);
        }

        if (msg.type === 'chat_message' && msg.message) {
          setChatMessages((prev) => {
            if (prev.some((m) => String(m.id) === String(msg.message.id))) return prev;
            return [...prev, msg.message];
          });
        }

        if (msg.type === 'chat_removed' && msg.message_id) {
          setChatMessages((prev) =>
            prev.filter((m) => String(m.id) !== String(msg.message_id))
          );
        }

        if (msg.type === 'qa_answered' && msg.interaction) {
          setQaList((prev) => {
            if (prev.some((q) => String(q.id) === String(msg.interaction.id))) return prev;
            return [msg.interaction, ...prev];
          });
        }

        if (msg.type === 'over_summary') {
          setOverSummary(msg);
          pushAlertRef.current?.('overSummary', {
            title: `Over ${msg.over_number} summary (${msg.runs}r, ${msg.wickets}w)`,
            body: msg.summary || 'AI over summary ready',
            tag: `over-${selectedId}-${msg.over_number}`,
            kind: 'info',
          });
        }
      };

      ws.onclose = () => {
        if (closed) return;
        setWsStatus('disconnected');
        retryTimer = setTimeout(connect, 2500);
      };

      ws.onerror = () => {
        if (!closed) setWsStatus('error');
      };
    }

    connect();
    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (ws) ws.close();
    };
  }, [selectedId, playerNameById, loadPredictionPanels, refreshScorecard, showToast, triggerFlash, i18n]);

  function handleLogout() {
    setToken('');
    setUser(null);
    if (activeTab === 'admin') setActiveTab('predictions');
    showToast(t('toasts.signedOut'), 'ok');
  }

  async function handlePredictionSubmit(e) {
    e.preventDefault();
    if (!user) {
      setShowAuth(true);
      return;
    }
    setPredBusy(true);
    try {
      const body = {
        predicted_runs: Number(predRuns),
        predicted_wicket: predWicket,
      };
      if (predOver) body.over_number = Number(predOver);

      const data = await apiFetch(`/api/matches/${selectedId}/predictions`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      showToast(
        t('toasts.predSaved', {
          over: data.prediction.over_number,
          runs: data.prediction.predicted_runs,
        }),
        'ok'
      );
      loadPredictionPanels(selectedId);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setPredBusy(false);
    }
  }

  async function handleChatSubmit(e) {
    e.preventDefault();
    if (!user) {
      setShowAuth(true);
      return;
    }
    const body = chatInput.trim();
    if (!body) return;
    setChatBusy(true);
    try {
      const data = await apiFetch(`/api/matches/${selectedId}/chat`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      });
      setChatInput('');
      if (data.held_for_review) {
        showToast(
          t('toasts.heldModeration', {
            reason: data.message?.moderation_reason || t('toasts.flagged'),
          }),
          'error'
        );
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setChatBusy(false);
    }
  }

  async function handleQaSubmit(e) {
    e.preventDefault();
    if (!user) {
      setShowAuth(true);
      return;
    }
    const question = qaQuestion.trim();
    if (!question) return;
    setQaBusy(true);
    try {
      const data = await apiFetch(`/api/matches/${selectedId}/ask`, {
        method: 'POST',
        body: JSON.stringify({ question, qa_type: qaType }),
      });
      setQaQuestion('');
      setQaList((prev) => {
        if (prev.some((q) => String(q.id) === String(data.interaction.id))) return prev;
        return [data.interaction, ...prev];
      });
      showToast(t('toasts.answeredUsing', { model: data.model }), 'ok');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setQaBusy(false);
    }
  }

  const getBattingShort = (m) => {
    if (String(m.batting_team_id) === String(m.team_a_id)) return m.team_a_short;
    if (String(m.batting_team_id) === String(m.team_b_id)) return m.team_b_short;
    return '';
  };

  const activeMatch = matchDetail?.match || null;
  const innings = matchDetail?.innings || [];
  const activeInnings =
    innings.find((i) => Number(i.innings_number) === Number(activeMatch?.current_innings)) ||
    innings[innings.length - 1] ||
    null;
  const recentStrip = deliveries.slice(0, 12).reverse();

  // Pull live crease figures directly from scorecard when available (guards against stale match switch)
  const activeScorecardInn = useMemo(() => {
    if (!activeInnings || !activeMatch) return null;
    if (scorecard?.match?.id && String(scorecard.match.id) !== String(activeMatch.id)) {
      return null;
    }
    const scInns = scorecard?.innings || [];
    return (
      scInns.find((i) => Number(i.innings_number) === Number(activeInnings.innings_number)) || null
    );
  }, [scorecard, activeInnings, activeMatch]);

  const strikerStats = useMemo(() => {
    if (!activeScorecardInn || !activeInnings?.striker_id) return null;
    return (
      activeScorecardInn.batting?.find(
        (b) => String(b.player_id) === String(activeInnings.striker_id)
      ) || null
    );
  }, [activeScorecardInn, activeInnings?.striker_id]);

  const nonStrikerStats = useMemo(() => {
    if (!activeScorecardInn || !activeInnings?.non_striker_id) return null;
    return (
      activeScorecardInn.batting?.find(
        (b) => String(b.player_id) === String(activeInnings.non_striker_id)
      ) || null
    );
  }, [activeScorecardInn, activeInnings?.non_striker_id]);

  const bowlerStats = useMemo(() => {
    if (!activeScorecardInn || !activeInnings?.current_bowler_id) return null;
    return (
      activeScorecardInn.bowling?.find(
        (bw) => String(bw.player_id) === String(activeInnings.current_bowler_id)
      ) || null
    );
  }, [activeScorecardInn, activeInnings?.current_bowler_id]);

  const wsLabel =
    wsStatus === 'connected'
      ? 'Live Feed'
      : wsStatus === 'connecting'
        ? 'Connecting'
        : 'Reconnecting';

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            KB
            <span className="brand-dot" />
          </span>
          <h1>Krikbuzz Live</h1>
        </div>

        <div className="top-right">
          <select
            className="lang-select"
            aria-label="Language"
            value={currentLang}
            onChange={(e) => i18n.changeLanguage(e.target.value)}
          >
            <option value="en">English</option>
            <option value="hi">हिंदी</option>
            <option value="te">తెలుగు</option>
          </select>

          <button
            type="button"
            className="theme-toggle-btn"
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            <ThemeIcon theme={theme} />
          </button>

          <NotificationBell
            prefs={notifPrefs}
            onChange={setNotifPrefs}
            history={notifHistory}
            unread={unreadAlerts}
            onOpen={() => setUnreadAlerts(0)}
            onClearHistory={() => setNotifHistory([])}
            onTest={() =>
              pushAlert(
                'wickets',
                {
                  title: 'Test alert: Krikbuzz Live',
                  body: 'Notifications and sound chime are wired up.',
                  tag: 'krikbuzz-test',
                  kind: 'six',
                },
                true
              )
            }
          />

          <div className="user-bar">
            {user ? (
              <>
                <span className="user-name">{user.name}</span>
                <span className="role-tag">
                  {t(`roles.${user.role}`, { defaultValue: user.role })}
                </span>
                <button type="button" className="btn-ghost" onClick={handleLogout}>
                  {t('signOut')}
                </button>
              </>
            ) : (
              <button type="button" className="btn-primary" onClick={() => setShowAuth(true)}>
                {t('signIn')}
              </button>
            )}
          </div>
        </div>
      </header>

      {toast && <div className={`toast ${toast.kind}`}>{toast.message}</div>}

      <section className="matches-strip">
        {matches.map((m) => {
          const hasScore = m.current_runs !== null && m.current_runs !== undefined;
          const isSelected = String(m.id) === String(selectedId);
          return (
            <button
              key={m.id}
              type="button"
              className={`match-card ${isSelected ? 'selected' : ''}`}
              onClick={() => setSelectedId(String(m.id))}
            >
              <div className="card-head">
                <span className="format-tag">
                  {m.format} • {m.total_overs} {t('ovShort')}
                </span>
                <span className={`badge ${m.status}`}>
                  {t(`status.${m.status}`, { defaultValue: m.status })}
                </span>
              </div>
              <h3>{m.title}</h3>
              <p className="venue-sm">{m.venue}</p>
              {hasScore && (
                <div className="mini-score">
                  {getBattingShort(m)} {m.current_runs}/{m.current_wickets}{' '}
                  <span>
                    ({m.current_overs} {t('ovShort')} • {t('rr')} {m.current_run_rate})
                  </span>
                </div>
              )}
              <p className="status-line-sm">{m.status_text}</p>
            </button>
          );
        })}
      </section>

      {activeMatch && (
        <>
          <section className="hero-board">
            <div className="hero-top">
              <div>
                <div className="hero-badge-row">
                  <span className={`badge ${activeMatch.status}`}>
                    {t(`status.${activeMatch.status}`, { defaultValue: activeMatch.status })}
                  </span>
                  <span
                    className={`ws-pill ws-${wsStatus}`}
                    title={health ? `API OK` : `Connection: ${wsStatus}`}
                  >
                    <span className="ws-dot" />
                    {wsLabel}
                  </span>
                  <button type="button" className="btn-replay" onClick={handleReplayIntro}>
                    {t('replayLineup')}
                  </button>
                </div>
                <h2 className="hero-title">{activeMatch.title}</h2>
                <p className="hero-sub">
                  {activeMatch.venue}
                  {activeMatch.toss_winner_short
                    ? ` • ${t('tossLine', {
                        team: activeMatch.toss_winner_short,
                        decision: t(`tossDecision.${activeMatch.toss_decision}`, {
                          defaultValue: activeMatch.toss_decision,
                        }),
                      })}`
                    : ''}
                </p>
              </div>

              {activeInnings ? (
                <div className="hero-score-box">
                  <div
                    className="hero-score"
                    aria-label={`${activeInnings.batting_team_short} ${activeInnings.runs} for ${activeInnings.wickets}`}
                  >
                    <span className="board-team-code" aria-hidden="true">
                      {activeInnings.batting_team_short}
                    </span>
                    <span className="flip-score" aria-hidden="true">
                      <FlipDigits value={activeInnings.runs} />
                      <span className="flip-slash">/</span>
                      <FlipDigits value={activeInnings.wickets} />
                    </span>
                  </div>
                  <div className="board-meta-chips">
                    <span className="meta-chip">
                      <strong>{activeInnings.overs}</strong> {t('ovShort')}
                    </span>
                    <span className="meta-chip">
                      {t('rr')} <strong>{activeInnings.run_rate}</strong>
                    </span>
                    <span className="meta-chip">
                      {t('extras')} <strong>{activeInnings.extras}</strong>
                    </span>
                    {activeInnings.target_runs ? (
                      <span className="meta-chip">
                        {t('target')} <strong>{activeInnings.target_runs}</strong>
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div className="hero-meta">{t('matchNotStarted')}</div>
              )}
            </div>

            <p className="hero-status">{activeMatch.status_text}</p>

            {activeInnings && (
              <div className="crease-grid">
                <div className="crease-cell is-striker">
                  <span className="crease-label">{t('striker')} *</span>
                  <div className="crease-val-row">
                    {activeInnings.striker_id ? (
                      <button
                        type="button"
                        className="player-link"
                        onClick={() => openPlayerDrawer(activeInnings.striker_id)}
                      >
                        {activeInnings.striker_name || '—'}
                      </button>
                    ) : (
                      <strong>—</strong>
                    )}
                    {strikerStats && (
                      <span className="crease-stat">
                        {strikerStats.runs} ({strikerStats.balls})
                      </span>
                    )}
                  </div>
                </div>

                <div className="crease-cell">
                  <span className="crease-label">{t('nonStriker')}</span>
                  <div className="crease-val-row">
                    {activeInnings.non_striker_id ? (
                      <button
                        type="button"
                        className="player-link"
                        onClick={() => openPlayerDrawer(activeInnings.non_striker_id)}
                      >
                        {activeInnings.non_striker_name || '—'}
                      </button>
                    ) : (
                      <strong>—</strong>
                    )}
                    {nonStrikerStats && (
                      <span className="crease-stat">
                        {nonStrikerStats.runs} ({nonStrikerStats.balls})
                      </span>
                    )}
                  </div>
                </div>

                <div className="crease-cell">
                  <span className="crease-label">{t('bowler')}</span>
                  <div className="crease-val-row">
                    {activeInnings.current_bowler_id ? (
                      <button
                        type="button"
                        className="player-link"
                        onClick={() => openPlayerDrawer(activeInnings.current_bowler_id)}
                      >
                        {activeInnings.current_bowler_name || '—'}
                      </button>
                    ) : (
                      <strong>—</strong>
                    )}
                    {bowlerStats && (
                      <span className="crease-stat">
                        {bowlerStats.wickets}-{bowlerStats.runs_conceded} ({bowlerStats.overs})
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {innings.length > 1 && (
              <div className="innings-strip">
                {innings.map((inn) => (
                  <span key={inn.id} className="inn-pill">
                    {t('innShort', { num: inn.innings_number })}: {inn.batting_team_short}{' '}
                    {inn.runs}/{inn.wickets} ({inn.overs} {t('ovShort')})
                  </span>
                ))}
              </div>
            )}

            {overSummary && (
              <div className="summary-banner">
                <strong>{t('aiOverSummary', { over: overSummary.over_number })}</strong> (
                {t('runsWkts', { runs: overSummary.runs, wickets: overSummary.wickets })}):{' '}
                {overSummary.summary}
              </div>
            )}
          </section>

          <div className="center-grid">
            <section className="panel">
              <div className="panel-head">
                <div className="main-tabs">
                  <button
                    type="button"
                    className={`tab-btn ${mainTab === 'feed' ? 'active' : ''}`}
                    onClick={() => setMainTab('feed')}
                  >
                    {t('liveFeed')}
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${mainTab === 'scorecard' ? 'active' : ''}`}
                    onClick={() => setMainTab('scorecard')}
                  >
                    {t('scorecard')}
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${mainTab === 'heatmap' ? 'active' : ''}`}
                    onClick={() => setMainTab('heatmap')}
                  >
                    {t('heatMap', { defaultValue: 'Heat Map' })}
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${mainTab === 'lineup' ? 'active' : ''}`}
                    onClick={() => setMainTab('lineup')}
                  >
                    {t('playingXI')}
                  </button>
                </div>
                {mainTab === 'feed' && (
                  <span className="format-tag">
                    {t('eventsCount', { count: deliveries.length })}
                  </span>
                )}
              </div>

              {mainTab === 'feed' && (
                <>
                  {recentStrip.length > 0 && (
                    <div className="recent-balls-bar">
                      <span className="recent-label">Recent</span>
                      <div className="recent-balls">
                        {recentStrip.map((d) => {
                          const b = formatBallBadge(d);
                          return (
                            <span
                              key={d.seq}
                              className={`ball-chip ${b.cls}`}
                              title={`${t('overWord')} ${d.over_number}.${d.ball_in_over}: ${d.commentary}`}
                            >
                              {b.label}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {deliveries.length === 0 ? (
                    <p className="muted-sm">{t('noDeliveries')}</p>
                  ) : (
                    <div className="feed-list">
                      {deliveries.map((d) => {
                        const b = formatBallBadge(d);
                        return (
                          <article key={d.seq} className="feed-item">
                            <div className="feed-ov">
                              {d.over_number}.{d.ball_in_over}
                            </div>
                            <span className={`ball-chip ${b.cls}`}>{b.label}</span>
                            <div className="feed-body">
                              <p className="feed-text">{d.commentary}</p>
                              <div className="feed-meta">
                                <button
                                  type="button"
                                  className="player-link"
                                  onClick={() => openPlayerDrawer(d.bowler_id)}
                                >
                                  {d.bowler_name}
                                </button>{' '}
                                {t('to')}{' '}
                                <button
                                  type="button"
                                  className="player-link"
                                  onClick={() => openPlayerDrawer(d.batsman_id)}
                                >
                                  {d.batsman_name}
                                </button>{' '}
                                • seq #{d.seq}
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {mainTab === 'scorecard' && (
                <ScorecardPanel
                  scorecard={scorecard}
                  onSelectPlayer={openPlayerDrawer}
                  onSelectTeam={openTeamDrawer}
                />
              )}

              {mainTab === 'heatmap' && (
                <HeatMapPanel deliveries={deliveries} innings={innings} />
              )}

              {mainTab === 'lineup' && (
                <div className="panel-stack">
                  <div className="xi-tab-grid">
                    {[lineups?.team_a, lineups?.team_b].filter(Boolean).map((team) => (
                      <div key={team.id} className="sub-card">
                        <div className="sub-head">
                          <h4>
                            <button
                              type="button"
                              className="team-link"
                              onClick={() => openTeamDrawer(team.id)}
                            >
                              {team.name} ({team.short_name})
                            </button>
                          </h4>
                          <span className="format-tag">
                            {t('playersCount', { count: team.players?.length || 0 })}
                          </span>
                        </div>

                        {!team.players || team.players.length === 0 ? (
                          <p className="muted-sm">{t('noLineup')}</p>
                        ) : (
                          <div className="xi-list">
                            {team.players.map((p) => (
                              <button
                                key={p.player_id}
                                type="button"
                                className="xi-row"
                                onClick={() => openPlayerDrawer(p.player_id)}
                              >
                                <span className="xi-order">{p.batting_order}</span>
                                <span className="xi-main">
                                  <span className="xi-name-line">
                                    {p.name}
                                    {p.is_captain && <span className="mini-tag c">C</span>}
                                    {p.is_wicket_keeper && <span className="mini-tag wk">WK</span>}
                                  </span>
                                  <span className="xi-role">
                                    {String(p.role || '').replace(/_/g, ' ')}
                                  </span>
                                </span>
                                <span className="xi-jersey">
                                  {p.jersey_number ? `#${p.jersey_number}` : ''}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <aside className="panel">
              <div className="tabs">
                <button
                  type="button"
                  className={`tab-btn ${activeTab === 'predictions' ? 'active' : ''}`}
                  onClick={() => setActiveTab('predictions')}
                >
                  {t('predictions.tab')}
                </button>
                <button
                  type="button"
                  className={`tab-btn ${activeTab === 'chat' ? 'active' : ''}`}
                  onClick={() => setActiveTab('chat')}
                >
                  {t('chat.tab', { count: chatMessages.length })}
                </button>
                <button
                  type="button"
                  className={`tab-btn ${activeTab === 'qa' ? 'active' : ''}`}
                  onClick={() => setActiveTab('qa')}
                >
                  {t('qa.tab')}
                </button>
                {user?.role === 'admin' && (
                  <button
                    type="button"
                    className={`tab-btn ${activeTab === 'admin' ? 'active' : ''}`}
                    onClick={() => setActiveTab('admin')}
                  >
                    {t('adminTab')}
                  </button>
                )}
              </div>

              {activeTab === 'predictions' && (
                <div className="panel-stack">
                  <div className="sub-card">
                    <h4>
                      {t('predictions.crowdPulse', { over: predSummary?.over_number || '—' })}
                    </h4>
                    <div className="stat-grid">
                      <div className="stat-box">
                        <div className="stat-val">{predSummary?.total_predictions ?? 0}</div>
                        <div className="stat-lbl">{t('predictions.votes')}</div>
                      </div>
                      <div className="stat-box">
                        <div className="stat-val">{predSummary?.avg_predicted_runs ?? '—'}</div>
                        <div className="stat-lbl">{t('predictions.avgRuns')}</div>
                      </div>
                      <div className="stat-box">
                        <div className="stat-val">{predSummary?.wicket_pct ?? 0}%</div>
                        <div className="stat-lbl">{t('predictions.wicketCall')}</div>
                      </div>
                    </div>
                  </div>

                  <form onSubmit={handlePredictionSubmit} className="sub-card stack-form">
                    <h4>{t('predictions.lockCall')}</h4>
                    <div className="grid-2">
                      <label className="field">
                        <span>{t('predictions.overNum')}</span>
                        <input
                          type="number"
                          min={1}
                          max={activeMatch.total_overs}
                          value={predOver}
                          onChange={(e) => setPredOver(e.target.value)}
                          required
                        />
                      </label>
                      <label className="field">
                        <span>{t('predictions.predictedRuns')}</span>
                        <input
                          type="number"
                          min={0}
                          max={60}
                          value={predRuns}
                          onChange={(e) => setPredRuns(e.target.value)}
                          required
                        />
                      </label>
                    </div>
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={predWicket}
                        onChange={(e) => setPredWicket(e.target.checked)}
                      />
                      <span>{t('predictions.wicketWillFall')}</span>
                    </label>
                    <button type="submit" className="btn-primary" disabled={predBusy}>
                      {user
                        ? predBusy
                          ? t('predictions.saving')
                          : t('predictions.submit')
                        : t('predictions.signInToPredict')}
                    </button>
                  </form>

                  {user && myPreds.predictions?.length > 0 && (
                    <div className="sub-card">
                      <div className="sub-head">
                        <h4>{t('predictions.myPredictions')}</h4>
                        <span className="pill ok">
                          {t('predictions.ptsCount', { count: myPreds.total_points })}
                        </span>
                      </div>
                      <table className="mini-table">
                        <thead>
                          <tr>
                            <th>{t('predictions.colOver')}</th>
                            <th>{t('predictions.colPick')}</th>
                            <th>{t('predictions.colActual')}</th>
                            <th>{t('predictions.colPts')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {myPreds.predictions.map((p) => (
                            <tr key={p.id}>
                              <td>
                                I{p.innings_number}.{p.over_number}
                              </td>
                              <td>
                                {p.predicted_runs}r {p.predicted_wicket ? '+W' : ''}
                              </td>
                              <td>
                                {p.is_settled
                                  ? `${p.actual_runs}r ${p.actual_wicket ? '+W' : ''}`
                                  : t('predictions.pending')}
                              </td>
                              <td>{p.is_settled ? p.points_awarded : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="sub-card">
                    <h4>{t('predictions.leaderboard')}</h4>
                    {leaderboard.length === 0 ? (
                      <p className="muted-sm">{t('predictions.leaderboardEmpty')}</p>
                    ) : (
                      <table className="mini-table">
                        <thead>
                          <tr>
                            <th>{t('predictions.colFan')}</th>
                            <th>{t('predictions.colOvers')}</th>
                            <th>{t('predictions.colExact')}</th>
                            <th>{t('predictions.colPts')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {leaderboard.map((row) => (
                            <tr key={row.user_id}>
                              <td>{row.name}</td>
                              <td>{row.overs_settled}</td>
                              <td>{row.exact_runs_hits}</td>
                              <td>
                                <strong>{row.total_points}</strong>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'chat' && (
                <div className="panel-stack">
                  <div className="chat-list">
                    {chatMessages.length === 0 ? (
                      <p className="muted-sm">{t('chat.empty')}</p>
                    ) : (
                      chatMessages.map((m) => (
                        <div key={m.id} className="chat-item">
                          <div className="chat-head">
                            <strong>{m.user_name}</strong>
                            {m.user_role === 'admin' && (
                              <span className="role-tag">{t('roles.admin')}</span>
                            )}
                          </div>
                          <p className="chat-body">{m.body}</p>
                        </div>
                      ))
                    )}
                  </div>

                  <form onSubmit={handleChatSubmit} className="stack-form">
                    <label className="field">
                      <span>{t('chat.label', { count: chatInput.length })}</span>
                      <textarea
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        maxLength={300}
                        placeholder={user ? t('chat.placeholder') : t('chat.signInPlaceholder')}
                      />
                    </label>
                    <button type="submit" className="btn-primary" disabled={chatBusy}>
                      {user
                        ? chatBusy
                          ? t('chat.sending')
                          : t('chat.send')
                        : t('chat.signInToChat')}
                    </button>
                  </form>
                </div>
              )}

              {activeTab === 'qa' && (
                <div className="panel-stack">
                  <form onSubmit={handleQaSubmit} className="sub-card stack-form">
                    <div className="segment-row">
                      <button
                        type="button"
                        className={`segment-btn ${qaType === 'ask_match' ? 'active' : ''}`}
                        onClick={() => setQaType('ask_match')}
                      >
                        {t('qa.askMatch')}
                      </button>
                      <button
                        type="button"
                        className={`segment-btn ${qaType === 'over_break' ? 'active' : ''}`}
                        onClick={() => setQaType('over_break')}
                      >
                        {t('qa.overBreak')}
                      </button>
                    </div>

                    <label className="field">
                      <span>{t('qa.label')}</span>
                      <textarea
                        value={qaQuestion}
                        onChange={(e) => setQaQuestion(e.target.value)}
                        maxLength={300}
                        placeholder={t('qa.placeholder')}
                      />
                    </label>
                    <button type="submit" className="btn-primary" disabled={qaBusy}>
                      {user
                        ? qaBusy
                          ? t('qa.asking')
                          : t('qa.submit')
                        : t('qa.signInToAsk')}
                    </button>
                  </form>

                  <div className="qa-list">
                    {qaList.length === 0 ? (
                      <p className="muted-sm">{t('qa.empty')}</p>
                    ) : (
                      qaList.map((q) => (
                        <div key={q.id} className="qa-item">
                          <p className="qa-q">{q.question}</p>
                          <p className="qa-a">{q.answer}</p>
                          <div className="qa-meta">
                            <span>
                              {q.qa_type === 'over_break'
                                ? t('qa.tagOverBreak')
                                : t('qa.tagAskMatch')}
                            </span>
                            <span>seq #{q.grounded_seq}</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'admin' && user?.role === 'admin' && (
                <AdminPanel
                  match={activeMatch}
                  innings={innings}
                  players={players}
                  teams={teams}
                  lineups={lineups}
                  scorecard={scorecard}
                  deliveries={deliveries}
                  onRefreshMatch={() => loadMatchBundle(selectedId)}
                  onMatchCreated={handleMatchCreated}
                  onToast={showToast}
                />
              )}
            </aside>
          </div>
        </>
      )}

      <AnimatePresence>
        {showIntro && lineups && (
          <PlayingXIIntro
            key={lineups.match?.id || selectedId}
            lineups={lineups}
            onComplete={handleIntroComplete}
          />
        )}
      </AnimatePresence>

      <MatchCanvasFlash flash={flash} onDismiss={() => setFlash(null)} />

      <PlayerDrawer
        drawer={drawer}
        onClose={() => setDrawer(null)}
        onSelectPlayer={openPlayerDrawer}
        onSelectTeam={openTeamDrawer}
      />

      {showAuth && (
        <AuthModal
          onClose={() => setShowAuth(false)}
          onAuthenticated={(u) => {
            setUser(u);
            showToast(t('toasts.welcome', { name: u.name }), 'ok');
          }}
        />
      )}
    </div>
  );
}