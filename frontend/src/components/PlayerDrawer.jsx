import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch } from '../api.js';

function formatRole(role) {
  const r = String(role || '').toLowerCase();
  if (r === 'wicket_keeper') return 'Wicket-Keeper';
  if (r === 'all_rounder') return 'All-Rounder';
  if (r === 'bowler') return 'Bowler';
  return 'Batter';
}

export default function PlayerDrawer({ drawer, onClose, onSelectPlayer, onSelectTeam }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [playerData, setPlayerData] = useState(null);
  const [teamData, setTeamData] = useState(null);

  const isOpen = Boolean(drawer);

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!drawer) return;
    let cancelled = false;
    setLoading(true);
    setError('');

    async function load() {
      try {
        if (drawer.mode === 'player' && drawer.playerId) {
          const res = await apiFetch(`/api/players/${drawer.playerId}`);
          if (!cancelled) {
            setPlayerData(res);
            setTeamData(null);
          }
        } else if (drawer.mode === 'team' && drawer.teamId) {
          const res = await apiFetch(`/api/teams/${drawer.teamId}`);
          if (!cancelled) {
            setTeamData(res);
            setPlayerData(null);
          }
        }
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [drawer]);

  const p = playerData?.player || null;
  const bat = playerData?.live_stats?.batting || {
    runs: 0,
    balls_faced: 0,
    fours: 0,
    sixes: 0,
  };
  const bowl = playerData?.live_stats?.bowling || {
    legal_balls: 0,
    runs_conceded: 0,
    wickets: 0,
    overs: '0.0',
  };

  const strikeRate =
    bat.balls_faced > 0 ? ((bat.runs / bat.balls_faced) * 100).toFixed(1) : '0.0';
  const economy =
    bowl.legal_balls > 0
      ? (bowl.runs_conceded / (bowl.legal_balls / 6)).toFixed(2)
      : '0.00';

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="drawer-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
        >
          <motion.aside
            className="drawer-panel"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Player and Team Profile"
          >
            <div className="drawer-head">
              <span className="format-tag">
                {drawer.mode === 'team' ? 'TEAM SQUAD' : 'PLAYER PROFILE'}
              </span>
              <button type="button" className="btn-ghost" onClick={onClose}>
                Close (Esc)
              </button>
            </div>

            {loading && <p className="muted-sm">Loading profile...</p>}
            {error && <p className="inline-err">{error}</p>}

            {!loading && !error && drawer.mode === 'player' && p && (
              <div className="panel-stack">
                <div className="profile-hero">
                  <div className="profile-jersey">
                    {p.jersey_number ? `#${p.jersey_number}` : '—'}
                  </div>
                  <div>
                    <h2 className="profile-name">{p.name}</h2>
                    <div className="profile-meta">
                      <button
                        type="button"
                        className="profile-team-btn"
                        onClick={() => onSelectTeam(p.team_id)}
                      >
                        {p.team_name} ({p.team_short_name})
                      </button>
                      <span className="badge">{formatRole(p.role)}</span>
                    </div>
                  </div>
                </div>

                <div className="sub-card">
                  <h4>Batting Stats (Tracked Deliveries)</h4>
                  <div className="stat-grid-4">
                    <div className="stat-box">
                      <div className="stat-val">{bat.runs}</div>
                      <div className="stat-lbl">Runs</div>
                    </div>
                    <div className="stat-box">
                      <div className="stat-val">{bat.balls_faced}</div>
                      <div className="stat-lbl">Balls</div>
                    </div>
                    <div className="stat-box">
                      <div className="stat-val">{strikeRate}</div>
                      <div className="stat-lbl">SR</div>
                    </div>
                    <div className="stat-box">
                      <div className="stat-val">
                        {bat.fours}/{bat.sixes}
                      </div>
                      <div className="stat-lbl">4s / 6s</div>
                    </div>
                  </div>
                </div>

                <div className="sub-card">
                  <h4>Bowling Stats (Tracked Deliveries)</h4>
                  <div className="stat-grid-4">
                    <div className="stat-box">
                      <div className="stat-val">{bowl.overs}</div>
                      <div className="stat-lbl">Overs</div>
                    </div>
                    <div className="stat-box">
                      <div className="stat-val">{bowl.wickets}</div>
                      <div className="stat-lbl">Wickets</div>
                    </div>
                    <div className="stat-box">
                      <div className="stat-val">{bowl.runs_conceded}</div>
                      <div className="stat-lbl">Runs</div>
                    </div>
                    <div className="stat-box">
                      <div className="stat-val">{economy}</div>
                      <div className="stat-lbl">Econ</div>
                    </div>
                  </div>
                  {p.economy_rate !== undefined && Number(p.economy_rate) > 0 && (
                    <p className="muted-sm" style={{ marginTop: 10 }}>
                      Seeded career economy reference: <strong>{p.economy_rate}</strong>
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => onSelectTeam(p.team_id)}
                >
                  Browse Full {p.team_name} Squad
                </button>
              </div>
            )}

            {!loading && !error && drawer.mode === 'team' && teamData?.team && (
              <div className="panel-stack">
                <div className="profile-hero">
                  <div className="profile-jersey team">{teamData.team.short_name}</div>
                  <div>
                    <h2 className="profile-name">{teamData.team.name}</h2>
                    <p className="muted-sm">
                      {teamData.players?.length || 0} registered players
                    </p>
                  </div>
                </div>

                <div className="squad-list">
                  {(teamData.players || []).map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      className="squad-row"
                      onClick={() => onSelectPlayer(pl.id)}
                    >
                      <span className="squad-jersey">
                        {pl.jersey_number ? `#${pl.jersey_number}` : '—'}
                      </span>
                      <span className="squad-info">
                        <strong>{pl.name}</strong>
                        <span>{formatRole(pl.role)}</span>
                      </span>
                      <span className="squad-arrow">View →</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}