import { useEffect, useRef, useState } from 'react';

const STORAGE_KEY = 'krikbuzz_notif_prefs';

export const DEFAULT_NOTIF_PREFS = {
  enabled: false,
  flashPopups: false,
  sound: true,
  wickets: true,
  boundaries: true,
  overSummary: true,
  predictions: true,
  matchStatus: true,
};

export function loadNotifPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_NOTIF_PREFS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_NOTIF_PREFS,
      ...parsed,
      flashPopups: Boolean(parsed?.flashPopups),
    };
  } catch {
    return DEFAULT_NOTIF_PREFS;
  }
}

export function saveNotifPrefs(prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage failures in restricted browsers
  }
}

let audioCtx = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playChime(kind = 'info') {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const patterns = {
      wicket: [
        { freq: 240, delay: 0, dur: 0.14 },
        { freq: 180, delay: 0.16, dur: 0.24 },
      ],
      six: [
        { freq: 523, delay: 0, dur: 0.1 },
        { freq: 659, delay: 0.1, dur: 0.1 },
        { freq: 784, delay: 0.2, dur: 0.22 },
      ],
      four: [
        { freq: 523, delay: 0, dur: 0.1 },
        { freq: 659, delay: 0.12, dur: 0.18 },
      ],
      info: [{ freq: 587, delay: 0, dur: 0.14 }],
    };

    const notes = patterns[kind] || patterns.info;
    const now = ctx.currentTime;

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'wicket' ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(n.freq, now + n.delay);
      gain.gain.setValueAtTime(0.0001, now + n.delay);
      gain.gain.exponentialRampToValueAtTime(0.09, now + n.delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.delay + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.delay);
      osc.stop(now + n.delay + n.dur + 0.02);
    }
  } catch {
    // Ignore autoplay restrictions
  }
}

export function sendMatchNotification({ title, body, tag, kind = 'info', prefs }) {
  if (prefs?.sound) playChime(kind);
  if (!prefs?.enabled) return;
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    const n = new Notification(title, {
      body,
      tag: tag || undefined,
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    // Some mobile browsers require a Service Worker for OS notifications
  }
}

const TOGGLES = [
  { key: 'flashPopups', label: 'Screen pop-ups (4s, 6s & W)' },
  { key: 'wickets', label: 'Wickets (W)' },
  { key: 'boundaries', label: 'Boundaries (4s & 6s)' },
  { key: 'overSummary', label: 'Over complete & summary' },
  { key: 'predictions', label: 'Predictions settled' },
  { key: 'matchStatus', label: 'Match status (breaks / result)' },
  { key: 'sound', label: 'Sound chime' },
];

export default function NotificationBell({
  prefs,
  onChange,
  history = [],
  unread = 0,
  onOpen,
  onClearHistory,
  onTest,
}) {
  const [open, setOpen] = useState(false);
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const [permission, setPermission] = useState(
    supported ? Notification.permission : 'unsupported'
  );
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  function handleTogglePopover() {
    const next = !open;
    setOpen(next);
    if (next) {
      if (supported) setPermission(Notification.permission);
      onOpen?.();
    }
  }

  async function handleEnableBrowserAlerts() {
    if (!supported) {
      setPermission('unsupported');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result === 'granted') {
        const nextPrefs = { ...prefs, enabled: true };
        onChange(nextPrefs);
        sendMatchNotification({
          title: 'Krikbuzz Live alerts enabled',
          body: 'You will get live wickets, boundaries, and over updates.',
          tag: 'krikbuzz-test',
          kind: 'four',
          prefs: nextPrefs,
        });
      }
    } catch {
      setPermission(Notification.permission || 'denied');
    }
  }

  const browserOn = permission === 'granted' && prefs.enabled;

  return (
    <div className="notif-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`notif-btn ${browserOn ? 'is-on' : ''}`}
        onClick={handleTogglePopover}
        aria-label="Match notifications"
        title="Match notifications"
      >
        <span aria-hidden="true">🔔</span>
        {unread > 0 && <span className="notif-badge">{unread > 9 ? '9+' : unread}</span>}
      </button>

      {open && (
        <div className="notif-popover" role="dialog" aria-label="Notification settings">
          <div className="notif-head">
            <h4>Live Alerts</h4>
            <div className="notif-head-actions">
              <button type="button" className="notif-link-btn" onClick={onTest}>
                Test
              </button>
              <button
                type="button"
                className="notif-link-btn"
                onClick={() => setOpen(false)}
              >
                Close
              </button>
            </div>
          </div>

          <div className="notif-perm-box">
            {permission === 'unsupported' && (
              <p className="muted-sm">
                Browser pop-ups aren&apos;t supported here. In-app alerts and sound still work.
              </p>
            )}

            {permission === 'denied' && (
              <p className="muted-sm">
                Browser alerts are blocked. Allow notifications for this site in browser settings
                to enable pop-ups.
              </p>
            )}

            {permission === 'default' && (
              <button
                type="button"
                className="btn-primary notif-enable-btn"
                onClick={handleEnableBrowserAlerts}
              >
                Enable Browser Alerts
              </button>
            )}

            {permission === 'granted' && (
              <label className="notif-toggle-row notif-master">
                <span>Browser pop-up alerts</span>
                <input
                  type="checkbox"
                  checked={prefs.enabled}
                  onChange={(e) => onChange({ ...prefs, enabled: e.target.checked })}
                />
              </label>
            )}
          </div>

          <div className="notif-toggles">
            {TOGGLES.map((item) => (
              <label key={item.key} className="notif-toggle-row">
                <span>{item.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(prefs[item.key])}
                  onChange={(e) => onChange({ ...prefs, [item.key]: e.target.checked })}
                />
              </label>
            ))}
          </div>

          <div className="notif-history">
            <div className="notif-head">
              <span className="muted-sm">Recent ({history.length})</span>
              {history.length > 0 && (
                <button type="button" className="notif-link-btn" onClick={onClearHistory}>
                  Clear
                </button>
              )}
            </div>

            {history.length === 0 ? (
              <p className="muted-sm">No alerts yet.</p>
            ) : (
              <div className="notif-list">
                {history.map((item) => (
                  <div key={item.id} className={`notif-item kind-${item.kind || 'info'}`}>
                    <div className="notif-item-top">
                      <strong>{item.title}</strong>
                      <span>{item.time}</span>
                    </div>
                    <p>{item.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}