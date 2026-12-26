import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, getToken, setToken } from './api.js';
import AuthModal from './components/AuthModal.jsx';
import AdminPanel from './components/AdminPanel.jsx';
import ScorecardPanel from './components/ScorecardPanel.jsx';
import PlayerDrawer from './components/PlayerDrawer.jsx';
import HeatMapPanel from './components/HeatMapPanel.jsx';
import MatchCanvasFlash from './components/MatchCanvasFlash.jsx';
import NotificationBell, {
  loadNotifPrefs,
  saveNotifPrefs,
  sendMatchNotification,
} from './components/NotificationBell.jsx';

const THEME_KEY = 'krikbuzz_theme';

function readStoredTheme() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'dark';
  } catch {
    return 'dark';
  }
}

function mergeDeliveries(existing, incoming) {
  const map = new Map();
  for (const d of existing) {
    if (d && d.seq != null) map.set(String(d.seq), d);
  }
  for (const d of incoming) {
    if (d && d.seq != null) map.set(String(d.seq), d);
  }
  return [...map.values()].sort((a, b) => Number(b.seq) - Number(a.seq));
}

function formatBallBadge(d) {
  if (!d) return { label: '·', cls: 'is-dot' };
  if (d.is_wicket) return { label: 'W', cls: 'is-wicket' };
  if (d.extra_type === 'wide') {
    const ex = Number(d.extras) || 1;
    return { label: ex > 1 ? `${ex}Wd` : 'Wd', cls: 'is-extra' };
  }
  if (d.extra_type === 'no_ball') {
    const total = (Number(d.runs_bat) || 0) + (Number(d.extras) || 1);
    return { label: total > 1 ? `${total}Nb` : 'Nb', cls: 'is-extra' };
  }
  if (d.extra_type === 'bye') return { label: `${d.extras || 1}B`, cls: 'is-extra' };
  if (d.extra_type === 'leg_bye') return { label: `${d.extras || 1}Lb`, cls: 'is-extra' };
  if (d.extra_type === 'penalty') return { label: `${d.extras || 5}P`, cls: 'is-extra' };
  const runs = Number(d.runs_bat) || 0;
  if (runs === 6) return { label: '6', cls: 'is-six' };
  if (runs === 4) return { label: '4', cls: 'is-four' };
  if (runs === 0) return { label: '0', cls: 'is-dot' };
  return { label: String(runs), cls: '' };
}

function teamColor(shortName = '') {
  const palette = ['#008c99', '#1e5aa8', '#c0392b', '#0f766e', '#6d28d9', '#b45309'];
  let hash = 0;
  for (let i = 0; i < shortName.length; i += 1) {
    hash = (hash * 31 + shortName.charCodeAt(i)) % palette.length;
  }
  return palette[Math.abs(hash) % palette.length];
}

function computePartnership(deliveriesDesc, activeInningsNumber) {
  let runs = 0;
  let balls = 0;
  let found = false;
  for (const d of deliveriesDesc) {
    if (
      activeInningsNumber != null &&
      d.innings_number != null &&
      Number(d.innings_number) !== Number(activeInningsNumber)
    ) {
      continue;
    }
    if (d.is_wicket) break;
    found = true;
    runs += (Number(d.runs_bat) || 0) + (Number(d.extras) || 0);
    if (d.extra_type !== 'wide') balls += 1;
  }
  return found ? `${runs} (${balls})` : '0 (0)';
}

function computeRequiredRate(activeInn, totalOvers) {
  if (!activeInn?.target_runs) return '—';
  const needed = Math.max(0, Number(activeInn.target_runs) - Number(activeInn.runs || 0));
  const maxBalls = (Number(totalOvers) || 20) * 6;
  const remaining = Math.max(0, maxBalls - Number(activeInn.legal_balls || 0));
  if (needed === 0) return '—';
  if (remaining === 0) return '∞';
  return (needed / (remaining / 6)).toFixed(2);
}

function formatClockTime(date = new Date()) {
  try {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function buildDeliveryMeta(d) {
  const parts = [];
  if (d?.over_number != null && d?.ball_in_over != null) {
    parts.push(`Over ${d.over_number}.${d.ball_in_over}`);
  }
  if (d?.bowler_name && d?.batsman_name) {
    parts.push(`${d.bowler_name} → ${d.batsman_name}`);
  }
  return parts.join(' · ');
}

function FlipPlate({ value, plateKey }) {
  return (
    <span key={plateKey} className="kb-flip-plate">
      <span className="kb-rivet left" aria-hidden="true" />
      <span className="kb-rivet right" aria-hidden="true" />
      {value}
    </span>
  );
}

function IconMatch() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="9" y1="4" x2="9" y2="20" />
      <line x1="15" y1="4" x2="15" y2="20" />
    </svg>
  );
}

function IconPredict() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
    </svg>
  );
}

function IconChat() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </svg>
  );
}

function IconAsk() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.2a2.5 2.5 0 1 1 3.8 2.1c-.9.5-1.3 1-1.3 2" />
      <circle cx="12" cy="17" r="0.8" fill="currentColor" />
    </svg>
  );
}

function IconTeams() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.4 7.5 16 4l-2 2h-4L8 4 3.6 7.5l2 3.5 2.4-1v10h8V10l2.4 1 2-3.5z" />
    </svg>
  );
}

function IconSliders() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <line x1="4" y1="7" x2="20" y2="7" />
      <circle cx="9" cy="7" r="2" fill="currentColor" />
      <line x1="4" y1="17" x2="20" y2="17" />
      <circle cx="15" cy="17" r="2" fill="currentColor" />
    </svg>
  );
}

const SHEET_ALERT_TOGGLES = [
  { key: 'flashPopups', label: 'Screen pop-ups (4s, 6s & W)' },
  { key: 'wickets', label: 'Wicket alerts' },
  { key: 'boundaries', label: '4s & 6s alerts' },
  { key: 'overSummary', label: 'Over & summary alerts' },
  { key: 'predictions', label: 'Predictions settled' },
  { key: 'matchStatus', label: 'Match status alerts' },
  { key: 'sound', label: 'Sound chime' },
];

export default function App() {
  const { i18n } = useTranslation();

  // Theme & UI Navigation
  const [theme, setTheme] = useState(readStoredTheme);
  const [screen, setScreen] = useState('match'); // 'match' | 'matches'
  const [bottomTab, setBottomTab] = useState('match'); // 'match' | 'predict' | 'chat' | 'ask' | 'teams' | 'admin'
  const [matchSubTab, setMatchSubTab] = useState('feed'); // 'feed' | 'scorecard' | 'heatmap'
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Core Data
  const [matches, setMatches] = useState([]);
  const [teams, setTeams] = useState([]);
  const [players, setPlayers] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [matchDetail, setMatchDetail] = useState(null);
  const [deliveries, setDeliveries] = useState([]);
  const [lineups, setLineups] = useState(null);
  const [scorecard, setScorecard] = useState(null);
  const [fieldMaps, setFieldMaps] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [qaList, setQaList] = useState([]);
  const [predSummary, setPredSummary] = useState(null);
  const [myPreds, setMyPreds] = useState({ total_points: 0, predictions: [] });
  const [leaderboard, setLeaderboard] = useState([]);

  // Auth, Realtime & Alerts
  const [user, setUser] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [drawer, setDrawer] = useState(null); // { mode: 'player', playerId } | { mode: 'team', teamId }
  const [wsStatus, setWsStatus] = useState('connecting');
  const [reconnectTick, setReconnectTick] = useState(0);
  const [notifPrefs, setNotifPrefs] = useState(() => {
    const stored = loadNotifPrefs();
    return { ...stored, flashPopups: Boolean(stored?.flashPopups) };
  });
  const [notifHistory, setNotifHistory] = useState([]);
  const [notifUnread, setNotifUnread] = useState(0);
  const [overSummary, setOverSummary] = useState(null);
  const [flash, setFlash] = useState(null);
  const [toast, setToast] = useState(null);
  const [loadingMatches, setLoadingMatches] = useState(true);
  const [bootError, setBootError] = useState('');
  const [loadingMatch, setLoadingMatch] = useState(false);

  // Forms
  const [predOver, setPredOver] = useState(1);
  const [predRuns, setPredRuns] = useState(8);
  const [predWicket, setPredWicket] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [qaMode, setQaMode] = useState('ask_match');
  const [qaInput, setQaInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Refs for socket stability, race guards, and timer cleanup
  const lastSeqRef = useRef('0');
  const selectedIdRef = useRef(selectedId);
  const knownInningsRef = useRef(new Set());
  const notifPrefsRef = useRef(notifPrefs);
  const playerNameByIdRef = useRef(new Map());
  const toastTimerRef = useRef(null);
  const flashTimerRef = useRef(null);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    const set = new Set();
    for (const inn of matchDetail?.innings || []) {
      if (inn?.innings_number != null) set.add(Number(inn.innings_number));
    }
    knownInningsRef.current = set;
  }, [matchDetail?.innings]);

  useEffect(() => {
    notifPrefsRef.current = notifPrefs;
    saveNotifPrefs(notifPrefs);
  }, [notifPrefs]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    if (!settingsOpen) return;
    function onKeyDown(e) {
      if (e.key === 'Escape') setSettingsOpen(false);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  const playerNameById = useMemo(() => {
    const map = new Map();
    for (const p of players) {
      map.set(String(p.id), p.name);
    }
    return map;
  }, [players]);

  useEffect(() => {
    playerNameByIdRef.current = playerNameById;
  }, [playerNameById]);

  const openPlayer = useCallback((id) => {
    if (!id) return;
    setDrawer({ mode: 'player', playerId: String(id) });
  }, []);

  const openTeam = useCallback((id) => {
    if (!id) return;
    setDrawer({ mode: 'team', teamId: String(id) });
  }, []);

  const showToast = useCallback((text, kind = 'info') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ text, kind });
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  const clearFlash = useCallback(() => {
    if (flashTimerRef.current) {
      clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
    setFlash(null);
  }, []);

  useEffect(() => {
    if (!notifPrefs.flashPopups) clearFlash();
  }, [notifPrefs.flashPopups, clearFlash]);

  const showFlash = useCallback((payload) => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    setFlash(payload);
    flashTimerRef.current = setTimeout(() => {
      setFlash(null);
      flashTimerRef.current = null;
    }, 3200);
  }, []);
  const showFlashRef = useRef(showFlash);
  useEffect(() => {
    showFlashRef.current = showFlash;
  }, [showFlash]);

  const pushAlert = useCallback((title, body, category, kind = 'info', tag) => {
    const prefs = notifPrefsRef.current;
    if (category && prefs?.[category] === false) return;

    const item = {
      id: `${Date.now()}-${Math.random()}`,
      title,
      body,
      kind,
      time: formatClockTime(),
    };
    setNotifHistory((prev) => [item, ...prev.slice(0, 19)]);
    setNotifUnread((n) => n + 1);
    sendMatchNotification({ title, body, tag, kind, prefs });
  }, []);
  const pushAlertRef = useRef(pushAlert);
  useEffect(() => {
    pushAlertRef.current = pushAlert;
  }, [pushAlert]);

  const isDemo = String(selectedId) === 'demo';

  // 1. Boot load
  useEffect(() => {
    let cancelled = false;
    setLoadingMatches(true);
    setBootError('');

    async function boot() {
      const matchesReq = apiFetch('/api/matches')
        .then((data) => {
          if (cancelled) return;
          const list = data?.matches || [];
          setMatches(list);
          if (list.length > 0 && !selectedIdRef.current) {
            setLoadingMatch(true);
            setSelectedId(String(list[0].id));
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setBootError(err.message || 'Could not load matches.');
          }
        })
        .finally(() => {
          if (!cancelled) setLoadingMatches(false);
        });

      const otherReq = Promise.allSettled([
        apiFetch('/api/health'),
        apiFetch('/api/teams'),
        apiFetch('/api/players'),
      ]).then((results) => {
        if (cancelled) return;
        if (results[1].status === 'fulfilled') {
          setTeams(results[1].value?.teams || []);
        }
        if (results[2].status === 'fulfilled') {
          setPlayers(results[2].value?.players || []);
        }
      });

      await Promise.allSettled([matchesReq, otherReq]);
      if (cancelled) return;

      if (getToken()) {
        try {
          const me = await apiFetch('/api/auth/me');
          if (!cancelled) setUser(me.user || me);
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
  }, []);

  const fetchMatchDetail = useCallback(async (matchId) => {
    if (!matchId) return;
    try {
      const data = await apiFetch(`/api/matches/${matchId}`);
      if (String(matchId) === String(selectedIdRef.current)) {
        setMatchDetail(data);
      }
    } catch {
      // silent refresh error
    }
  }, []);

  const refreshScorecard = useCallback(async (matchId) => {
    if (!matchId) return;
    try {
      const data = await apiFetch(`/api/matches/${matchId}/scorecard`);
      if (String(matchId) === String(selectedIdRef.current)) {
        setScorecard(data);
      }
    } catch {
      // silent refresh error
    }
  }, []);

  const refreshMatches = useCallback(async () => {
    try {
      const data = await apiFetch('/api/matches');
      setMatches(data?.matches || []);
    } catch {
      // silent
    }
  }, []);

  const refreshMatchState = useCallback(async () => {
    const id = selectedId;
    if (!id) return;
    const res = await Promise.allSettled([
      apiFetch(`/api/matches/${id}`),
      apiFetch(`/api/matches/${id}/lineups`),
      apiFetch(`/api/matches/${id}/scorecard`),
      apiFetch('/api/matches'),
    ]);
    if (String(id) !== String(selectedIdRef.current)) return;
    if (res[0].status === 'fulfilled') setMatchDetail(res[0].value);
    if (res[1].status === 'fulfilled') setLineups(res[1].value);
    if (res[2].status === 'fulfilled') setScorecard(res[2].value);
    if (res[3].status === 'fulfilled') setMatches(res[3].value?.matches || []);
  }, [selectedId]);

  const refreshPredictions = useCallback(
    async (matchId) => {
      if (!matchId) return;
      const calls = [
        apiFetch(`/api/matches/${matchId}/predictions/summary`),
        apiFetch(`/api/matches/${matchId}/leaderboard`),
      ];
      if (user && String(matchId) !== 'demo') {
        calls.push(apiFetch(`/api/matches/${matchId}/predictions/me`));
      }
      const res = await Promise.allSettled(calls);
      if (String(matchId) !== String(selectedIdRef.current)) return;
      if (res[0].status === 'fulfilled') setPredSummary(res[0].value);
      if (res[1].status === 'fulfilled') setLeaderboard(res[1].value?.leaderboard || []);
      if (res[2]?.status === 'fulfilled') {
        setMyPreds(res[2].value || { total_points: 0, predictions: [] });
      }
    },
    [user]
  );
  const refreshPredictionsRef = useRef(refreshPredictions);
  useEffect(() => {
    refreshPredictionsRef.current = refreshPredictions;
  }, [refreshPredictions]);

  // 2. Load selected match bundle
  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    setLoadingMatch(true);
    setMatchDetail(null);
    setDeliveries([]);
    setLineups(null);
    setScorecard(null);
    setFieldMaps([]);
    setChatMessages([]);
    setQaList([]);
    setOverSummary(null);
    clearFlash();
    knownInningsRef.current = new Set();
    lastSeqRef.current = '0';

    async function loadBundle() {
      const results = await Promise.allSettled([
        apiFetch(`/api/matches/${selectedId}`),
        apiFetch(`/api/matches/${selectedId}/deliveries?sinceSeq=0&limit=200`),
        apiFetch(`/api/matches/${selectedId}/chat?limit=50`),
        apiFetch(`/api/matches/${selectedId}/qa?limit=20`),
        apiFetch(`/api/matches/${selectedId}/predictions/summary`),
        apiFetch(`/api/matches/${selectedId}/leaderboard`),
        apiFetch(`/api/matches/${selectedId}/lineups`),
        apiFetch(`/api/matches/${selectedId}/scorecard`),
      ]);
      if (cancelled) return;

      if (results[0].status === 'fulfilled') setMatchDetail(results[0].value);
      if (results[1].status === 'fulfilled') {
        const list = results[1].value?.deliveries || [];
        // Merge with any deliveries that already arrived over WS during loadBundle
        setDeliveries((prev) => {
          const merged = mergeDeliveries(prev, list);
          if (merged.length > 0 && Number(merged[0].seq) > Number(lastSeqRef.current || 0)) {
            lastSeqRef.current = String(merged[0].seq);
          }
          return merged;
        });
        if (
          results[1].value?.last_seq != null &&
          Number(results[1].value.last_seq) > Number(lastSeqRef.current || 0)
        ) {
          lastSeqRef.current = String(results[1].value.last_seq);
        }
      }
      if (results[2].status === 'fulfilled') setChatMessages(results[2].value?.messages || []);
      if (results[3].status === 'fulfilled') setQaList(results[3].value?.interactions || []);
      if (results[4].status === 'fulfilled') {
        setPredSummary(results[4].value);
        if (results[4].value?.over_number) setPredOver(results[4].value.over_number);
      }
      if (results[5].status === 'fulfilled') setLeaderboard(results[5].value?.leaderboard || []);
      if (results[6].status === 'fulfilled') setLineups(results[6].value);
      if (results[7].status === 'fulfilled') setScorecard(results[7].value);

      if (results[0].status === 'rejected') {
        showToast('Could not load match details.', 'error');
      }
      setLoadingMatch(false);
    }

    loadBundle();
    return () => {
      cancelled = true;
    };
  }, [selectedId, showToast, clearFlash]);

  // 3. Load signed-in user predictions for selected DB-backed match
  useEffect(() => {
    if (!selectedId || !user || String(selectedId) === 'demo') {
      setMyPreds({ total_points: 0, predictions: [] });
      return;
    }
    let cancelled = false;
    apiFetch(`/api/matches/${selectedId}/predictions/me`)
      .then((data) => {
        if (!cancelled) setMyPreds(data || { total_points: 0, predictions: [] });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedId, user]);

  // 4. WebSocket connection with exponential backoff + jitter
  useEffect(() => {
    if (!selectedId) return;
    let closed = false;
    let retryTimer = null;
    let ws = null;
    let attempt = 0;

    function connect() {
      if (closed) return;
      setWsStatus('connecting');
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);

      ws.onopen = () => {
        attempt = 0;
        setWsStatus('connected');
        ws.send(
          JSON.stringify({
            type: 'subscribe',
            matchId: selectedId,
            sinceSeq: lastSeqRef.current || '0',
          })
        );
      };

      ws.onmessage = (evt) => {
        let msg;
        try {
          msg = JSON.parse(evt.data);
        } catch {
          return;
        }

        if (msg.type === 'match_reset') {
          // NOTE: Safe when ballSimulator.js clears its buffered deliveries on reset.
          // If it retains previous-loop balls with monotonic seq, remove the reset to '0'.
          lastSeqRef.current = '0';
          knownInningsRef.current = new Set();
          setDeliveries([]);
          setOverSummary(null);
          clearFlash();
          fetchMatchDetail(selectedId);
          refreshScorecard(selectedId);
          return;
        }

        if (msg.type === 'catchup') {
          const batch = msg.deliveries || [];
          if (batch.length > 0) {
            setDeliveries((prev) => {
              const merged = mergeDeliveries(prev, batch);
              if (merged.length > 0 && Number(merged[0].seq) > Number(lastSeqRef.current || 0)) {
                lastSeqRef.current = String(merged[0].seq);
              }
              return merged;
            });
            refreshScorecard(selectedId);
          }
          return;
        }

        if (msg.type === 'delivery') {
          const d = msg.delivery;
          const snap = msg.snapshot;
          const seqNum = d?.seq != null ? Number(d.seq) : null;
          const isNewDelivery = seqNum == null || seqNum > Number(lastSeqRef.current || 0);
          if (isNewDelivery && seqNum != null) {
            lastSeqRef.current = String(d.seq);
          }

          if (d) {
            setDeliveries((prev) => mergeDeliveries(prev, [d]));
            if (isNewDelivery) {
              const meta = buildDeliveryMeta(d);
              const flashId = `${d.id ?? d.seq ?? 'ball'}-${Date.now()}`;
              const showPopups = Boolean(notifPrefsRef.current?.flashPopups);
              if (d.is_wicket) {
                if (showPopups) {
                  showFlashRef.current({
                    id: flashId,
                    kind: 'wicket',
                    badge: 'W',
                    title: 'WICKET!',
                    subtitle: d.commentary || 'Wicket falls!',
                    meta,
                  });
                }
                pushAlertRef.current('WICKET!', d.commentary || 'Wicket falls!', 'wickets', 'wicket', `w-${d.seq}`);
              } else if (Number(d.runs_bat) === 6) {
                if (showPopups) {
                  showFlashRef.current({
                    id: flashId,
                    kind: 'six',
                    badge: '6',
                    title: 'SIX!',
                    subtitle: d.commentary || 'Over the boundary!',
                    meta,
                  });
                }
                pushAlertRef.current('SIX!', d.commentary || 'Over the boundary!', 'boundaries', 'six', `6-${d.seq}`);
              } else if (Number(d.runs_bat) === 4) {
                if (showPopups) {
                  showFlashRef.current({
                    id: flashId,
                    kind: 'four',
                    badge: '4',
                    title: 'FOUR!',
                    subtitle: d.commentary || 'Boundary!',
                    meta,
                  });
                }
                pushAlertRef.current('FOUR!', d.commentary || 'Boundary!', 'boundaries', 'four', `4-${d.seq}`);
              }
            }
          }

          if (snap) {
            // Pick up a newly started innings (e.g., 2nd innings) right away
            if (
              snap.innings_number != null &&
              knownInningsRef.current.size > 0 &&
              !knownInningsRef.current.has(Number(snap.innings_number))
            ) {
              knownInningsRef.current.add(Number(snap.innings_number));
              fetchMatchDetail(selectedId);
            }

            setMatches((prev) =>
              prev.map((m) =>
                String(m.id) === String(selectedId)
                  ? {
                      ...m,
                      current_runs: snap.runs,
                      current_wickets: snap.wickets,
                      current_overs: snap.overs,
                      current_run_rate: snap.run_rate,
                      status: snap.status ?? m.status,
                      status_text: snap.status_text ?? m.status_text,
                    }
                  : m
              )
            );
            setMatchDetail((prev) => {
              if (!prev) return prev;
              const nameLookup = playerNameByIdRef.current;
              const updatedInnings = (prev.innings || []).map((inn) =>
                Number(inn.innings_number) === Number(snap.innings_number)
                  ? {
                      ...inn,
                      runs: snap.runs,
                      wickets: snap.wickets,
                      legal_balls: snap.legal_balls,
                      extras: snap.extras,
                      overs: snap.overs,
                      run_rate: snap.run_rate,
                      striker_id: snap.striker_id ?? inn.striker_id,
                      striker_name:
                        (snap.striker_id && nameLookup.get(String(snap.striker_id))) ||
                        inn.striker_name,
                      non_striker_id: snap.non_striker_id ?? inn.non_striker_id,
                      non_striker_name:
                        (snap.non_striker_id && nameLookup.get(String(snap.non_striker_id))) ||
                        inn.non_striker_name,
                      current_bowler_id: snap.current_bowler_id ?? inn.current_bowler_id,
                      current_bowler_name:
                        (snap.current_bowler_id && nameLookup.get(String(snap.current_bowler_id))) ||
                        inn.current_bowler_name,
                    }
                  : inn
              );
              return {
                ...prev,
                match: {
                  ...prev.match,
                  status: snap.status ?? prev.match.status,
                  status_text: snap.status_text ?? prev.match.status_text,
                  last_seq: snap.last_seq ?? prev.match.last_seq,
                },
                innings: updatedInnings,
              };
            });
          }

          refreshScorecard(selectedId);
          return;
        }

        if (msg.type === 'lineup_updated') {
          apiFetch(`/api/matches/${selectedId}/lineups`)
            .then((data) => {
              if (String(selectedId) === String(selectedIdRef.current)) {
                setLineups(data);
              }
            })
            .catch(() => {});
          refreshScorecard(selectedId);
          return;
        }

        if (msg.type === 'over_complete') {
          refreshPredictionsRef.current(selectedId);
          pushAlertRef.current(
            `Over ${msg.over_number || ''} complete`,
            msg.snapshot?.status_text || 'New over starting.',
            'overSummary',
            'info',
            `ov-${msg.over_number || ''}`
          );
          return;
        }

        if (msg.type === 'predictions_settled') {
          showToast(
            `Over settled: ${msg.actual_runs} runs${msg.actual_wicket ? ' · Wicket!' : ''}`
          );
          refreshPredictionsRef.current(selectedId);
          pushAlertRef.current(
            'Predictions settled',
            `Actual: ${msg.actual_runs} runs${msg.actual_wicket ? ' & wicket' : ''}`,
            'predictions',
            'info'
          );
          return;
        }

        if (msg.type === 'match_status') {
          pushAlertRef.current(
            'Match update',
            msg.status_text || msg.status || 'Status changed',
            'matchStatus',
            'info'
          );
          fetchMatchDetail(selectedId);
          refreshMatches();
          refreshScorecard(selectedId);
          return;
        }

        if (msg.type === 'chat_message' && msg.message) {
          setChatMessages((prev) =>
            prev.some((m) => String(m.id) === String(msg.message.id))
              ? prev
              : [...prev, msg.message]
          );
          return;
        }

        if (msg.type === 'chat_removed') {
          setChatMessages((prev) =>
            prev.filter((m) => String(m.id) !== String(msg.message_id))
          );
          return;
        }

        if (msg.type === 'qa_answered' && msg.interaction) {
          setQaList((prev) =>
            prev.some((q) => String(q.id) === String(msg.interaction.id))
              ? prev
              : [msg.interaction, ...prev]
          );
          return;
        }

        if (msg.type === 'over_summary') {
          const raw = msg.summary ?? msg;
          const normalized =
            typeof raw === 'string'
              ? { over_number: msg.over_number, summary: raw }
              : { ...raw, over_number: raw?.over_number ?? msg.over_number };
          setOverSummary(normalized);
          pushAlertRef.current(
            'Over Summary',
            normalized.headline || normalized.summary || 'AI recap ready',
            'overSummary',
            'info'
          );
        }
      };

      ws.onclose = () => {
        if (closed) return;
        setWsStatus('disconnected');
        const delay = Math.min(15000, 1500 * Math.pow(1.6, attempt));
        const jitter = delay * (0.8 + Math.random() * 0.4);
        attempt += 1;
        retryTimer = setTimeout(connect, jitter);
      };

      ws.onerror = () => {
        ws?.close();
      };
    }

    connect();
    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      ws?.close();
    };
  }, [
    selectedId,
    reconnectTick,
    fetchMatchDetail,
    refreshScorecard,
    refreshMatches,
    showToast,
    clearFlash,
  ]);

  // Derived active match/innings data
  const activeMatch =
    matchDetail?.match || matches.find((m) => String(m.id) === String(selectedId)) || null;
  const inningsList = matchDetail?.innings || [];
  const activeInn = inningsList.length > 0 ? inningsList[inningsList.length - 1] : null;
  const scorecardInn = useMemo(() => {
    const list = scorecard?.innings || [];
    if (list.length === 0) return null;
    if (activeInn) {
      return (
        list.find((i) => Number(i.innings_number) === Number(activeInn.innings_number)) ||
        list[list.length - 1]
      );
    }
    return list[list.length - 1];
  }, [scorecard, activeInn]);

  const runsStr = String(activeInn?.runs ?? activeMatch?.current_runs ?? 0);
  const wktsStr = String(activeInn?.wickets ?? activeMatch?.current_wickets ?? 0);
  const oversStr = activeInn?.overs ?? activeMatch?.current_overs ?? '0.0';
  const runRateStr = activeInn?.run_rate ?? activeMatch?.current_run_rate ?? '0.00';
  const reqRateStr = computeRequiredRate(activeInn, activeMatch?.total_overs);
  const partnershipStr = useMemo(
    () => computePartnership(deliveries, activeInn?.innings_number),
    [deliveries, activeInn]
  );

  const battingShort = activeInn?.batting_team_short || activeMatch?.team_a_short || 'TBD';
  const battingName =
    activeInn?.batting_team_name || activeMatch?.team_a_name || activeMatch?.title || 'Match';
  const bowlingName = activeInn?.bowling_team_name || activeMatch?.team_b_name || '';
  const heroSubtitle = activeInn?.target_runs
    ? `chasing ${activeInn.target_runs}${bowlingName ? ` against ${bowlingName}` : ''}`
    : bowlingName
      ? `vs ${bowlingName} · ${activeMatch?.venue || ''}`
      : activeMatch?.venue || '';

  const statusLabel =
    activeMatch?.status === 'completed'
      ? 'Result'
      : activeMatch?.status === 'live'
        ? isDemo
          ? 'Demo · Live'
          : 'Live'
        : activeMatch?.status || 'Upcoming';

  // Current / latest over strip scoped to active innings
  const latestBall = useMemo(() => {
    if (activeInn?.innings_number == null) return deliveries[0] || null;
    return (
      deliveries.find(
        (d) =>
          d.innings_number == null ||
          Number(d.innings_number) === Number(activeInn.innings_number)
      ) || null
    );
  }, [deliveries, activeInn?.innings_number]);

  const currentOverBalls = useMemo(() => {
    if (!latestBall) return [];
    const targetInn = latestBall.innings_number;
    const targetOver = latestBall.over_number;
    return deliveries
      .filter(
        (d) =>
          Number(d.innings_number) === Number(targetInn) &&
          Number(d.over_number) === Number(targetOver)
      )
      .sort((a, b) => Number(a.seq) - Number(b.seq));
  }, [deliveries, latestBall]);

  const currentOverRuns = useMemo(
    () =>
      currentOverBalls.reduce(
        (sum, d) => sum + (Number(d.runs_bat) || 0) + (Number(d.extras) || 0),
        0
      ),
    [currentOverBalls]
  );

  const displayOverHeading = useMemo(() => {
    const lb = Number(activeInn?.legal_balls || 0);
    if (lb === 0 && !latestBall) return 'Waiting for first ball';
    if (lb > 0 && lb % 6 === 0) return `Over ${lb / 6} finished`;
    return `Over ${Math.floor(lb / 6) + 1}`;
  }, [activeInn, latestBall]);

  const creaseBatters = useMemo(() => {
    const list = scorecardInn?.batting || [];
    const atCrease = list.filter((b) => b.is_at_crease);
    return atCrease.length > 0 ? atCrease : list.slice(-2);
  }, [scorecardInn]);

  const activeBowlerRow = useMemo(() => {
    const list = scorecardInn?.bowling || [];
    if (!activeInn?.current_bowler_id) return list[list.length - 1] || null;
    return (
      list.find((bw) => String(bw.player_id) === String(activeInn.current_bowler_id)) ||
      list[list.length - 1] ||
      null
    );
  }, [scorecardInn, activeInn]);

  // Actions
  const selectMatch = useCallback((id) => {
    setSelectedId(String(id));
    setScreen('match');
    setBottomTab('match');
  }, []);

  const handleMatchCreated = useCallback(
    (createdMatch) => {
      refreshMatches();
      if (createdMatch?.id != null) {
        selectMatch(createdMatch.id);
      }
    },
    [refreshMatches, selectMatch]
  );

  const handleFieldMapSaved = useCallback((saved) => {
    if (!saved) return;
    if (Array.isArray(saved)) {
      setFieldMaps(saved);
      return;
    }
    setFieldMaps((prev) => {
      const key = (fm) =>
        fm.id != null
          ? `id-${fm.id}`
          : `${fm.innings_number ?? ''}-${fm.over_number ?? ''}`;
      const nextKey = key(saved);
      const exists = prev.some((fm) => key(fm) === nextKey);
      return exists
        ? prev.map((fm) => (key(fm) === nextKey ? saved : fm))
        : [...prev, saved];
    });
  }, []);

  const handleTestAlert = useCallback(() => {
    pushAlert(
      'Test alert',
      'Krikbuzz Live alerts and chimes are working.',
      null,
      'four',
      'krikbuzz-test'
    );
    showToast('Test alert sent.', 'ok');
  }, [pushAlert, showToast]);

  function handleLogout() {
    setToken('');
    setUser(null);
    if (bottomTab === 'admin') setBottomTab('match');
    setSettingsOpen(false);
    showToast('Signed out.');
  }

  async function handlePredictSubmit(e) {
    e.preventDefault();
    if (!user) return setAuthOpen(true);
    if (isDemo) return showToast('Predictions are disabled on the looping demo match.', 'error');
    setSubmitting(true);
    try {
      await apiFetch(`/api/matches/${selectedId}/predictions`, {
        method: 'POST',
        body: JSON.stringify({
          over_number: Number(predOver),
          predicted_runs: Number(predRuns),
          predicted_wicket: Boolean(predWicket),
        }),
      });
      showToast('Prediction saved!', 'ok');
      refreshPredictions(selectedId);
    } catch (err) {
      showToast(err.message || 'Could not save prediction.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleChatSubmit(e) {
    e.preventDefault();
    if (!user) return setAuthOpen(true);
    if (isDemo) return showToast('Chat is disabled on the looping demo match.', 'error');
    const body = chatInput.trim();
    if (!body) return;
    setSubmitting(true);
    try {
      const data = await apiFetch(`/api/matches/${selectedId}/chat`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      });
      setChatInput('');
      if (data?.held_for_review) {
        showToast(`Held for review: ${data.moderation_reason || 'flagged content'}`, 'error');
      } else if (data?.message) {
        setChatMessages((prev) =>
          prev.some((m) => String(m.id) === String(data.message.id))
            ? prev
            : [...prev, data.message]
        );
      }
    } catch (err) {
      showToast(err.message || 'Could not send message.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAskSubmit(e) {
    e.preventDefault();
    if (!user) return setAuthOpen(true);
    if (isDemo) return showToast('AI Q&A is disabled on the looping demo match.', 'error');
    const question = qaInput.trim();
    if (!question) return;
    setSubmitting(true);
    try {
      const data = await apiFetch(`/api/matches/${selectedId}/ask`, {
        method: 'POST',
        body: JSON.stringify({ question, qa_type: qaMode }),
      });
      setQaInput('');
      if (data?.interaction) {
        setQaList((prev) =>
          prev.some((q) => String(q.id) === String(data.interaction.id))
            ? prev
            : [data.interaction, ...prev]
        );
      }
      if (data?.model) showToast(`Answered by ${data.model}`, 'ok');
    } catch (err) {
      showToast(err.message || 'Could not answer question.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  const syncLinkLabel =
    wsStatus === 'connected'
      ? `Synced · #${lastSeqRef.current}`
      : wsStatus === 'connecting'
        ? 'Connecting…'
        : 'Reconnect stream';

  return (
    <div className="kb-stage">
      <div className="kb-phone">
        <div className="kb-scroll-area">
          {/* ========= YELLOW SCOREBOARD HEADER ========= */}
          <header className={`kb-hero ${screen === 'matches' ? 'kb-hero-compact' : ''}`}>
            <div className="kb-hero-top">
              <button
                type="button"
                className="kb-brand"
                onClick={() => {
                  setScreen('match');
                  setBottomTab('match');
                }}
              >
                <span
                  className={`kb-live-dot ${
                    wsStatus === 'connected'
                      ? ''
                      : wsStatus === 'connecting'
                        ? 'is-connecting'
                        : 'is-disconnected'
                  }`}
                  title={`Live feed: ${wsStatus}`}
                />
                <span>Krikbuzz Live</span>
              </button>

              <div className="kb-hero-actions">
                {user?.role === 'admin' && (
                  <button
                    type="button"
                    className="kb-admin-pill"
                    onClick={() => {
                      setScreen('match');
                      setBottomTab('admin');
                    }}
                  >
                    Admin
                  </button>
                )}
                <button
                  type="button"
                  className="kb-underlined-btn"
                  onClick={() => setScreen((s) => (s === 'matches' ? 'match' : 'matches'))}
                >
                  {screen === 'matches' ? 'Back to match' : 'All matches'}
                </button>
                <button
                  type="button"
                  className="kb-icon-btn"
                  aria-label="Settings and account"
                  onClick={() => setSettingsOpen(true)}
                >
                  <IconSliders />
                </button>
              </div>
            </div>

            {screen === 'match' && activeMatch && (
              <>
                <div className="kb-team-row">
                  <div className="kb-team-left">
                    <div
                      className="kb-team-crest"
                      style={{ background: teamColor(battingShort) }}
                    >
                      {battingShort.slice(0, 3)}
                    </div>
                    <div className="kb-team-info">
                      <div className="kb-team-name">{battingName}</div>
                      <div className="kb-team-sub">{heroSubtitle}</div>
                    </div>
                  </div>
                  <div className="kb-hero-badge">{statusLabel}</div>
                </div>

                {/* Flip-plate digits */}
                <div
                  className="kb-flip-row"
                  aria-label={`Score ${runsStr} for ${wktsStr} in ${oversStr} overs`}
                >
                  <div className="kb-flip-group">
                    {runsStr.split('').map((ch, i) => (
                      <FlipPlate key={`r-${i}`} plateKey={`r-${i}-${ch}`} value={ch} />
                    ))}
                  </div>
                  <span className="kb-flip-slash">/</span>
                  <div className="kb-flip-group">
                    {wktsStr.split('').map((ch, i) => (
                      <FlipPlate key={`w-${i}`} plateKey={`w-${i}-${ch}`} value={ch} />
                    ))}
                  </div>
                  <div className="kb-overs-stack">
                    <span className="kb-overs-val">{oversStr}</span>
                    <span className="kb-overs-lbl">overs</span>
                  </div>
                </div>

                <div className="kb-hero-status">
                  {activeMatch.status_text || activeMatch.title}
                </div>

                <div className="kb-hero-meta">
                  <div className="kb-meta-stats">
                    <div className="kb-meta-item">
                      <span className="kb-meta-lbl">Run rate</span>
                      <span className="kb-meta-val">{runRateStr}</span>
                    </div>
                    <div className="kb-meta-item">
                      <span className="kb-meta-lbl">Required</span>
                      <span className="kb-meta-val">{reqRateStr}</span>
                    </div>
                    <div className="kb-meta-item">
                      <span className="kb-meta-lbl">Partnership</span>
                      <span className="kb-meta-val">{partnershipStr}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="kb-underlined-btn"
                    onClick={() => {
                      setReconnectTick((n) => n + 1);
                      showToast('Syncing live stream…');
                    }}
                  >
                    {syncLinkLabel}
                  </button>
                </div>

                {inningsList.length > 1 && (
                  <div className="kb-inn-pills">
                    {inningsList.map((inn) => (
                      <span key={inn.id || inn.innings_number} className="kb-inn-pill">
                        {inn.batting_team_short} {inn.runs}/{inn.wickets} ({inn.overs})
                      </span>
                    ))}
                  </div>
                )}

                {overSummary && (
                  <div className="kb-over-summary-bar">
                    <strong>
                      {overSummary.over_number != null
                        ? `Over ${overSummary.over_number} recap:`
                        : 'Over recap:'}
                    </strong>{' '}
                    {overSummary.summary || overSummary.headline || JSON.stringify(overSummary)}
                  </div>
                )}
              </>
            )}
          </header>

          {/* ========= BODY CONTENT ========= */}
          <main className="kb-body">
            {screen === 'matches' ? (
              <div className="kb-pane">
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>All Matches</h3>
                {loadingMatches ? (
                  <p className="kb-muted">Loading matches…</p>
                ) : bootError && matches.length === 0 ? (
                  <div className="kb-card">
                    <p className="inline-err">{bootError}</p>
                    <button
                      type="button"
                      className="kb-btn-primary"
                      onClick={() => window.location.reload()}
                    >
                      Retry
                    </button>
                  </div>
                ) : matches.length === 0 ? (
                  <p className="kb-muted">No matches available yet.</p>
                ) : (
                  matches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`kb-match-card ${String(m.id) === String(selectedId) ? 'selected' : ''}`}
                      onClick={() => selectMatch(m.id)}
                    >
                      <div className="kb-match-top">
                        <span>
                          {m.format} · {m.total_overs} overs
                        </span>
                        <span
                          className={`kb-status-pill ${
                            String(m.id) === 'demo' ? 'demo' : m.status
                          }`}
                        >
                          {String(m.id) === 'demo' ? 'Demo Live' : m.status}
                        </span>
                      </div>
                      <div className="kb-match-title">{m.title}</div>
                      {m.current_runs != null && (
                        <div className="kb-match-score">
                          {m.current_runs}/{m.current_wickets ?? 0} ({m.current_overs ?? '0.0'} ov)
                        </div>
                      )}
                      <div className="kb-match-sub">{m.status_text || m.venue}</div>
                    </button>
                  ))
                )}
              </div>
            ) : (loadingMatches || loadingMatch) && !activeMatch ? (
              <div className="kb-pane">
                <p className="kb-muted">Loading match…</p>
              </div>
            ) : bootError && !activeMatch ? (
              <div className="kb-pane">
                <div className="kb-card">
                  <p className="inline-err">{bootError}</p>
                  <button
                    type="button"
                    className="kb-btn-primary"
                    onClick={() => window.location.reload()}
                  >
                    Retry
                  </button>
                </div>
              </div>
            ) : !activeMatch ? (
              <div className="kb-pane">
                <p className="kb-muted">No match selected yet. Open All matches to pick one.</p>
              </div>
            ) : bottomTab === 'match' ? (
              <>
                {/* Sub-tabs right below yellow hero */}
                <div className="kb-subtabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={matchSubTab === 'feed'}
                    className={`kb-subtab ${matchSubTab === 'feed' ? 'active' : ''}`}
                    onClick={() => setMatchSubTab('feed')}
                  >
                    Ball by ball
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={matchSubTab === 'scorecard'}
                    className={`kb-subtab ${matchSubTab === 'scorecard' ? 'active' : ''}`}
                    onClick={() => setMatchSubTab('scorecard')}
                  >
                    Scorecard
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={matchSubTab === 'heatmap'}
                    className={`kb-subtab ${matchSubTab === 'heatmap' ? 'active' : ''}`}
                    onClick={() => setMatchSubTab('heatmap')}
                  >
                    Heat map
                  </button>
                </div>

                {matchSubTab === 'feed' && (
                  <div className="kb-pane">
                    <div className="kb-over-head">
                      <span className="kb-over-title">{displayOverHeading}</span>
                      <span className="kb-over-runs">{currentOverRuns} runs</span>
                    </div>

                    {currentOverBalls.length > 0 && (
                      <div className="kb-ball-row" aria-label="Current over deliveries">
                        {currentOverBalls.map((d) => {
                          const badge = formatBallBadge(d);
                          return (
                            <span
                              key={d.id || d.seq}
                              className={`kb-ball-chip ${badge.cls}`}
                              title={d.commentary}
                            >
                              {badge.label}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {latestBall ? (
                      <p className="kb-latest-comm">{latestBall.commentary}</p>
                    ) : (
                      <p className="kb-muted">Waiting for the next delivery…</p>
                    )}

                    {/* Compact Crease Table */}
                    {(creaseBatters.length > 0 || activeBowlerRow) && (
                      <>
                        <div className="kb-divider" />
                        {creaseBatters.length > 0 && (
                          <table className="kb-mini-table">
                            <thead>
                              <tr>
                                <th>Batting</th>
                                <th>R</th>
                                <th>B</th>
                                <th>4s</th>
                                <th>6s</th>
                                <th>SR</th>
                              </tr>
                            </thead>
                            <tbody>
                              {creaseBatters.map((b) => (
                                <tr key={b.player_id}>
                                  <td>
                                    <button
                                      type="button"
                                      className="kb-player-link"
                                      onClick={() => openPlayer(b.player_id)}
                                    >
                                      {b.name}
                                      {b.is_on_strike ? ' *' : ''}
                                    </button>
                                  </td>
                                  <td>{b.runs}</td>
                                  <td>{b.balls}</td>
                                  <td>{b.fours}</td>
                                  <td>{b.sixes}</td>
                                  <td>{Math.round(Number(b.strike_rate) || 0)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                        {activeBowlerRow && (
                          <table className="kb-mini-table">
                            <thead>
                              <tr>
                                <th>Bowling</th>
                                <th>O</th>
                                <th>M</th>
                                <th>R</th>
                                <th>W</th>
                                <th>ECO</th>
                              </tr>
                            </thead>
                            <tbody>
                              <tr>
                                <td>
                                  <button
                                    type="button"
                                    className="kb-player-link"
                                    onClick={() => openPlayer(activeBowlerRow.player_id)}
                                  >
                                    {activeBowlerRow.name}
                                  </button>
                                </td>
                                <td>{activeBowlerRow.overs}</td>
                                <td>{activeBowlerRow.maidens}</td>
                                <td>{activeBowlerRow.runs_conceded}</td>
                                <td>{activeBowlerRow.wickets}</td>
                                <td>{activeBowlerRow.economy}</td>
                              </tr>
                            </tbody>
                          </table>
                        )}
                      </>
                    )}

                    <div className="kb-divider" />
                    <div className="kb-feed-header">
                      <span>Commentary feed</span>
                      <span>{deliveries.length} balls</span>
                    </div>

                    <div className="kb-feed-list">
                      {deliveries.map((d) => {
                        const badge = formatBallBadge(d);
                        return (
                          <div key={d.id || d.seq} className="kb-feed-row">
                            <span className="kb-feed-ov">
                              {d.over_number}.{d.ball_in_over}
                            </span>
                            <span className={`kb-ball-chip sm ${badge.cls}`}>{badge.label}</span>
                            <div className="kb-feed-body">
                              <p className="kb-feed-comm">{d.commentary}</p>
                              <div className="kb-feed-meta">
                                {d.bowler_name && (
                                  <button
                                    type="button"
                                    className="kb-player-link"
                                    style={{ fontSize: 11.5 }}
                                    onClick={() => openPlayer(d.bowler_id)}
                                  >
                                    {d.bowler_name}
                                  </button>
                                )}
                                <span>→</span>
                                {d.batsman_name && (
                                  <button
                                    type="button"
                                    className="kb-player-link"
                                    style={{ fontSize: 11.5 }}
                                    onClick={() => openPlayer(d.batsman_id)}
                                  >
                                    {d.batsman_name}
                                  </button>
                                )}
                                <span>· #{d.seq}</span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {matchSubTab === 'scorecard' && (
                  <div className="kb-pane scorecard-wrap">
                    <ScorecardPanel
                      scorecard={scorecard}
                      onSelectPlayer={openPlayer}
                      onSelectTeam={openTeam}
                    />
                  </div>
                )}

                {matchSubTab === 'heatmap' && (
                  <div className="kb-pane">
                    <HeatMapPanel deliveries={deliveries} innings={inningsList} />
                  </div>
                )}
              </>
            ) : bottomTab === 'predict' ? (
              <div className="kb-pane">
                <div className="kb-card">
                  <h4 className="kb-card-title">
                    <span>Crowd Pulse · Over {predSummary?.over_number ?? predOver}</span>
                  </h4>
                  <div className="kb-stat-row">
                    <div className="kb-stat-box">
                      <div className="kb-stat-val">{predSummary?.total_predictions ?? 0}</div>
                      <div className="kb-stat-lbl">Votes</div>
                    </div>
                    <div className="kb-stat-box">
                      <div className="kb-stat-val">
                        {predSummary?.avg_predicted_runs ?? '—'}
                      </div>
                      <div className="kb-stat-lbl">Avg runs</div>
                    </div>
                    <div className="kb-stat-box">
                      <div className="kb-stat-val">{predSummary?.wicket_pct ?? 0}%</div>
                      <div className="kb-stat-lbl">Wicket</div>
                    </div>
                  </div>
                </div>

                <div className="kb-card">
                  <h4 className="kb-card-title">Lock Your Prediction</h4>
                  {isDemo ? (
                    <div className="kb-notice">
                      Predictions run on database-backed matches. Switch matches via{' '}
                      <strong>All matches</strong> to play.
                    </div>
                  ) : (
                    <form className="kb-form" onSubmit={handlePredictSubmit}>
                      <div className="kb-form-grid">
                        <label className="kb-field">
                          Over #
                          <input
                            className="kb-input"
                            type="number"
                            min={1}
                            max={50}
                            value={predOver}
                            onChange={(e) => setPredOver(e.target.value)}
                          />
                        </label>
                        <label className="kb-field">
                          Runs (0–60)
                          <input
                            className="kb-input"
                            type="number"
                            min={0}
                            max={60}
                            value={predRuns}
                            onChange={(e) => setPredRuns(e.target.value)}
                          />
                        </label>
                      </div>
                      <label className="kb-checkbox-row">
                        <input
                          type="checkbox"
                          checked={predWicket}
                          onChange={(e) => setPredWicket(e.target.checked)}
                        />
                        Wicket falls in this over
                      </label>
                      <button type="submit" className="kb-btn-primary" disabled={submitting}>
                        {user ? 'Save prediction' : 'Sign in to predict'}
                      </button>
                    </form>
                  )}
                </div>

                {user && !isDemo && (
                  <div className="kb-card">
                    <h4 className="kb-card-title">
                      <span>Your Picks</span>
                      <span style={{ color: 'var(--kb-accent)' }}>
                        {myPreds.total_points ?? 0} pts
                      </span>
                    </h4>
                    {(myPreds.predictions || []).length === 0 ? (
                      <p className="kb-muted">No predictions submitted yet.</p>
                    ) : (
                      myPreds.predictions.map((p) => (
                        <div
                          key={p.id || `${p.innings_number}-${p.over_number}`}
                          className="kb-list-row"
                        >
                          <span>
                            Over {p.over_number}: {p.predicted_runs}r
                            {p.predicted_wicket ? ' · W' : ''}
                          </span>
                          <span className="kb-muted">
                            {p.is_settled ? `${p.points_awarded} pts` : 'Pending'}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}

                <div className="kb-card">
                  <h4 className="kb-card-title">Leaderboard</h4>
                  {leaderboard.length === 0 ? (
                    <p className="kb-muted">No settled predictions yet.</p>
                  ) : (
                    leaderboard.map((row, idx) => (
                      <div key={row.user_id || idx} className="kb-list-row">
                        <span>
                          <strong>#{idx + 1}</strong> {row.name}
                        </span>
                        <span style={{ fontWeight: 800 }}>{row.total_points} pts</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : bottomTab === 'chat' ? (
              <div className="kb-pane">
                <div className="kb-card">
                  <h4 className="kb-card-title">Fan Chat</h4>
                  {isDemo ? (
                    <div className="kb-notice">
                      Chat is disabled on the looping demo match. Open a DB-backed match to chat.
                    </div>
                  ) : (
                    <>
                      <div className="kb-chat-list">
                        {chatMessages.length === 0 ? (
                          <p className="kb-muted">Be the first to say something!</p>
                        ) : (
                          chatMessages.map((msg) => (
                            <div key={msg.id} className="kb-chat-msg">
                              <div className="kb-chat-head">
                                <span>{msg.user_name || msg.name || 'Fan'}</span>
                                {msg.user_role === 'admin' && (
                                  <span className="kb-role-badge">Admin</span>
                                )}
                              </div>
                              <div>{msg.body}</div>
                            </div>
                          ))
                        )}
                      </div>
                      <form className="kb-form" onSubmit={handleChatSubmit}>
                        <input
                          className="kb-input"
                          maxLength={300}
                          placeholder={user ? 'Write a message…' : 'Sign in to join chat'}
                          value={chatInput}
                          onChange={(e) => setChatInput(e.target.value)}
                        />
                        <button type="submit" className="kb-btn-primary" disabled={submitting}>
                          {user ? 'Send' : 'Sign in to chat'}
                        </button>
                      </form>
                    </>
                  )}
                </div>
              </div>
            ) : bottomTab === 'ask' ? (
              <div className="kb-pane">
                <div className="kb-card">
                  <h4 className="kb-card-title">Ask the Match (AI)</h4>
                  {isDemo ? (
                    <div className="kb-notice">
                      Grounded Gemini Q&amp;A is disabled on the looping demo match. Switch to a
                      database-backed match to ask questions.
                    </div>
                  ) : (
                    <form className="kb-form" onSubmit={handleAskSubmit}>
                      <div className="kb-seg">
                        <button
                          type="button"
                          className={qaMode === 'ask_match' ? 'active' : ''}
                          onClick={() => setQaMode('ask_match')}
                        >
                          Ask Match
                        </button>
                        <button
                          type="button"
                          className={qaMode === 'over_break' ? 'active' : ''}
                          onClick={() => setQaMode('over_break')}
                        >
                          Over Break
                        </button>
                      </div>
                      <textarea
                        className="kb-textarea"
                        rows={2}
                        maxLength={300}
                        placeholder="Who has the best strike rate so far?"
                        value={qaInput}
                        onChange={(e) => setQaInput(e.target.value)}
                      />
                      <button type="submit" className="kb-btn-primary" disabled={submitting}>
                        {user ? 'Ask Gemini' : 'Sign in to ask'}
                      </button>
                    </form>
                  )}
                </div>

                {qaList.length > 0 && (
                  <div className="kb-card">
                    <h4 className="kb-card-title">Recent Answers</h4>
                    {qaList.map((item) => (
                      <div key={item.id} className="kb-qa-item">
                        <div className="kb-qa-q">{item.question}</div>
                        <div className="kb-qa-a">{item.answer}</div>
                        <div className="kb-qa-meta">
                          <span>{item.qa_type}</span>
                          {item.grounded_seq != null && (
                            <span>Grounded seq #{item.grounded_seq}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : bottomTab === 'teams' ? (
              <div className="kb-pane">
                {[lineups?.team_a, lineups?.team_b].filter(Boolean).map((team) => (
                  <div key={team.id} className="kb-card">
                    <h4 className="kb-card-title">
                      <button
                        type="button"
                        className="kb-player-link"
                        style={{ fontSize: 15 }}
                        onClick={() => openTeam(team.id)}
                      >
                        {team.name}
                      </button>
                      <span className="kb-muted">{team.short_name}</span>
                    </h4>
                    {(team.players || []).length === 0 ? (
                      <p className="kb-muted">Lineup not published yet.</p>
                    ) : (
                      team.players.map((p) => (
                        <button
                          key={p.player_id}
                          type="button"
                          className="kb-team-xi-row"
                          onClick={() => openPlayer(p.player_id)}
                        >
                          <div className="kb-xi-left">
                            <span className="kb-xi-ord">{p.batting_order}</span>
                            <div>
                              <strong>{p.name}</strong>
                              {p.is_captain && <span className="kb-xi-tag">C</span>}
                              {p.is_wicket_keeper && <span className="kb-xi-tag">WK</span>}
                              <div className="kb-muted" style={{ textTransform: 'capitalize' }}>
                                {String(p.role || '').replace(/_/g, ' ')}
                              </div>
                            </div>
                          </div>
                          {p.jersey_number != null && (
                            <span className="kb-muted">#{p.jersey_number}</span>
                          )}
                        </button>
                      ))
                    )}
                  </div>
                ))}

                {teams.length > 0 && (
                  <div className="kb-card">
                    <h4 className="kb-card-title">All Teams</h4>
                    {teams.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className="kb-team-xi-row"
                        onClick={() => openTeam(t.id)}
                      >
                        <strong>{t.name}</strong>
                        <span className="kb-muted">{t.short_name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : bottomTab === 'admin' && user?.role === 'admin' ? (
              <div className="kb-pane">
                <button
                  type="button"
                  className="kb-btn-secondary"
                  onClick={() => setBottomTab('match')}
                >
                  ← Back to Match
                </button>
                {isDemo ? (
                  <div className="kb-notice">
                    Admin Match Control works on database-backed matches. Switch matches via{' '}
                    <strong>All matches</strong> to score or edit lineups.
                  </div>
                ) : !activeMatch ? (
                  <p className="kb-muted">Loading match control…</p>
                ) : (
                  <AdminPanel
                    match={activeMatch}
                    innings={inningsList}
                    players={players}
                    teams={teams}
                    lineups={lineups}
                    scorecard={scorecard}
                    deliveries={deliveries}
                    fieldMaps={fieldMaps}
                    onFieldMapSaved={handleFieldMapSaved}
                    onRefreshMatch={refreshMatchState}
                    onMatchCreated={handleMatchCreated}
                    onToast={showToast}
                  />
                )}
              </div>
            ) : null}
          </main>
        </div>

        {/* ========= STICKY 5-TAB BOTTOM BAR ========= */}
        <nav className="kb-bottom-nav" aria-label="Main navigation">
          <button
            type="button"
            className={`kb-nav-btn ${screen === 'match' && bottomTab === 'match' ? 'active' : ''}`}
            onClick={() => {
              setScreen('match');
              setBottomTab('match');
            }}
          >
            <IconMatch />
            <span>Match</span>
          </button>
          <button
            type="button"
            className={`kb-nav-btn ${screen === 'match' && bottomTab === 'predict' ? 'active' : ''}`}
            onClick={() => {
              setScreen('match');
              setBottomTab('predict');
            }}
          >
            <IconPredict />
            <span>Predict</span>
          </button>
          <button
            type="button"
            className={`kb-nav-btn ${screen === 'match' && bottomTab === 'chat' ? 'active' : ''}`}
            onClick={() => {
              setScreen('match');
              setBottomTab('chat');
            }}
          >
            <IconChat />
            <span>Chat</span>
          </button>
          <button
            type="button"
            className={`kb-nav-btn ${screen === 'match' && bottomTab === 'ask' ? 'active' : ''}`}
            onClick={() => {
              setScreen('match');
              setBottomTab('ask');
            }}
          >
            <IconAsk />
            <span>Ask</span>
          </button>
          <button
            type="button"
            className={`kb-nav-btn ${screen === 'match' && bottomTab === 'teams' ? 'active' : ''}`}
            onClick={() => {
              setScreen('match');
              setBottomTab('teams');
            }}
          >
            <IconTeams />
            <span>Teams</span>
          </button>
        </nav>

        {/* ========= SETTINGS BOTTOM SHEET ========= */}
        {settingsOpen && (
          <div className="kb-sheet-backdrop" onClick={() => setSettingsOpen(false)}>
            <div className="kb-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="kb-sheet-handle" />
              <div className="kb-sheet-head">
                <h3>Settings &amp; Account</h3>
                <button
                  type="button"
                  className="kb-btn-secondary"
                  style={{ padding: '5px 10px' }}
                  onClick={() => setSettingsOpen(false)}
                >
                  Done
                </button>
              </div>

              <div>
                <div className="kb-field" style={{ marginBottom: 6 }}>
                  Theme
                </div>
                <div className="kb-seg">
                  <button
                    type="button"
                    className={theme === 'dark' ? 'active' : ''}
                    onClick={() => setTheme('dark')}
                  >
                    Dark
                  </button>
                  <button
                    type="button"
                    className={theme === 'light' ? 'active' : ''}
                    onClick={() => setTheme('light')}
                  >
                    Light
                  </button>
                </div>
              </div>

              <div>
                <div className="kb-field" style={{ marginBottom: 6 }}>
                  Language
                </div>
                <div className="kb-lang-row">
                  {[
                    { code: 'en', label: 'English' },
                    { code: 'hi', label: 'हिन्दी' },
                    { code: 'te', label: 'తెలుగు' },
                  ].map((lang) => (
                    <button
                      key={lang.code}
                      type="button"
                      className={i18n.language === lang.code ? 'active' : ''}
                      onClick={() => i18n.changeLanguage(lang.code)}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="kb-card">
                <div className="kb-card-title">
                  <span>Alerts</span>
                  <NotificationBell
                    prefs={notifPrefs}
                    onChange={setNotifPrefs}
                    history={notifHistory}
                    unread={notifUnread}
                    onOpen={() => setNotifUnread(0)}
                    onClearHistory={() => {
                      setNotifHistory([]);
                      setNotifUnread(0);
                    }}
                    onTest={handleTestAlert}
                  />
                </div>
                {SHEET_ALERT_TOGGLES.map((item) => (
                  <label key={item.key} className="kb-checkbox-row">
                    <input
                      type="checkbox"
                      checked={Boolean(notifPrefs[item.key])}
                      onChange={(e) =>
                        setNotifPrefs((p) => ({ ...p, [item.key]: e.target.checked }))
                      }
                    />
                    {item.label}
                  </label>
                ))}
              </div>

              <div className="kb-card">
                <div className="kb-card-title">
                  <span>Account</span>
                  {user && <span className="kb-role-badge">{user.role}</span>}
                </div>
                {user ? (
                  <>
                    <p className="kb-muted">
                      Signed in as <strong>{user.name}</strong> ({user.email})
                    </p>
                    {user.role === 'admin' && (
                      <button
                        type="button"
                        className="kb-btn-primary"
                        onClick={() => {
                          setSettingsOpen(false);
                          setScreen('match');
                          setBottomTab('admin');
                        }}
                      >
                        Open Match Control (Admin)
                      </button>
                    )}
                    <button type="button" className="kb-btn-secondary" onClick={handleLogout}>
                      Sign out
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="kb-btn-primary"
                    onClick={() => {
                      setSettingsOpen(false);
                      setAuthOpen(true);
                    }}
                  >
                    Sign in / Sign up
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ========= MODALS, DRAWERS & FLASH ========= */}
        <MatchCanvasFlash flash={flash} onDismiss={clearFlash} />

        <PlayerDrawer
          drawer={drawer}
          onClose={() => setDrawer(null)}
          onSelectPlayer={openPlayer}
          onSelectTeam={openTeam}
        />

        {authOpen && (
          <AuthModal
            onClose={() => setAuthOpen(false)}
            onAuthenticated={(authedUser) => {
              setUser(authedUser);
              setAuthOpen(false);
              showToast(`Welcome, ${authedUser?.name || 'fan'}!`, 'ok');
            }}
          />
        )}

        {toast && <div className={`kb-toast ${toast.kind}`}>{toast.text}</div>}
      </div>
    </div>
  );
}