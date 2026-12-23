import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

const TEAM_THEMES = {
  IND: { primary: '#2563eb', glow: 'rgba(37, 99, 235, 0.48)', accent: '#60a5fa' },
  AUS: { primary: '#eab308', glow: 'rgba(234, 179, 8, 0.44)', accent: '#fde047' },
  ENG: { primary: '#dc2626', glow: 'rgba(220, 38, 38, 0.44)', accent: '#f87171' },
  PAK: { primary: '#16a34a', glow: 'rgba(22, 163, 74, 0.44)', accent: '#4ade80' },
  SA: { primary: '#059669', glow: 'rgba(5, 150, 105, 0.44)', accent: '#34d399' },
  NZ: { primary: '#94a3b8', glow: 'rgba(148, 163, 184, 0.42)', accent: '#e2e8f0' },
  SL: { primary: '#1d4ed8', glow: 'rgba(29, 78, 216, 0.44)', accent: '#93c5fd' },
  WI: { primary: '#9f1239', glow: 'rgba(159, 18, 57, 0.44)', accent: '#fb7185' },
};

const FALLBACK_A = { primary: '#10b981', glow: 'rgba(16, 185, 129, 0.45)', accent: '#6ee7b7' };
const FALLBACK_B = { primary: '#f59e0b', glow: 'rgba(245, 158, 11, 0.45)', accent: '#fcd34d' };

const PHASES = [
  { key: 'clash', duration: 1700 },
  { key: 'team_a', duration: 2400 },
  { key: 'team_b', duration: 2400 },
  { key: 'outro', duration: 650 },
];

function getTheme(shortName, fallback) {
  return TEAM_THEMES[String(shortName || '').toUpperCase()] || fallback;
}

function formatRole(role) {
  const r = String(role || '').toLowerCase();
  if (r === 'wicket_keeper') return 'WK';
  if (r === 'all_rounder') return 'ALL-R';
  if (r === 'bowler') return 'BOWL';
  return 'BAT';
}

export default function PlayingXIIntro({ lineups, onComplete }) {
  const [phaseIndex, setPhaseIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const match = lineups?.match || {};
  const teamA = lineups?.team_a || { short_name: 'TMA', name: 'Team A', players: [] };
  const teamB = lineups?.team_b || { short_name: 'TMB', name: 'Team B', players: [] };

  const themeA = useMemo(() => getTheme(teamA.short_name, FALLBACK_A), [teamA.short_name]);
  const themeB = useMemo(() => getTheme(teamB.short_name, FALLBACK_B), [teamB.short_name]);

  const currentPhase = PHASES[phaseIndex] || PHASES[PHASES.length - 1];
  const activeTeam = currentPhase.key === 'team_b' ? teamB : teamA;
  const activeTheme = currentPhase.key === 'team_b' ? themeB : themeA;

  // Auto-advance phases
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => {
      if (phaseIndex >= PHASES.length - 1) {
        onComplete();
      } else {
        setPhaseIndex((prev) => prev + 1);
      }
    }, currentPhase.duration);
    return () => clearTimeout(timer);
  }, [phaseIndex, paused, currentPhase.duration, onComplete]);

  // Keyboard navigation: Esc skips, Left/Right steps phases, Space toggles pause
  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        onComplete();
      } else if (e.key === 'ArrowRight') {
        setPhaseIndex((prev) => (prev < 2 ? prev + 1 : prev));
      } else if (e.key === 'ArrowLeft') {
        setPhaseIndex((prev) => (prev > 0 ? prev - 1 : prev));
      } else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onComplete]);

  const cssVars = {
    '--team-a-primary': themeA.primary,
    '--team-a-glow': themeA.glow,
    '--team-a-accent': themeA.accent,
    '--team-b-primary': themeB.primary,
    '--team-b-glow': themeB.glow,
    '--team-b-accent': themeB.accent,
    '--active-primary': activeTheme.primary,
    '--active-glow': activeTheme.glow,
    '--active-accent': activeTheme.accent,
  };

  return (
    <motion.div
      className="intro-overlay"
      style={cssVars}
      initial={{ opacity: 0 }}
      animate={{ opacity: currentPhase.key === 'outro' ? 0 : 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: currentPhase.key === 'outro' ? 0.55 : 0.35 }}
    >
      {/* Tilted 3D Stadium Floor & Pitch */}
      <div className="intro-stage-bg" aria-hidden="true">
        <div className="intro-spotlight intro-spotlight-left" />
        <div className="intro-spotlight intro-spotlight-right" />
        <motion.div
          className="intro-pitch-plane"
          animate={
            currentPhase.key === 'outro'
              ? { rotateX: 18, scale: 1.85, translateZ: 220 }
              : currentPhase.key === 'team_a'
                ? { rotateX: 60, rotateZ: -6, scale: 1.08 }
                : currentPhase.key === 'team_b'
                  ? { rotateX: 60, rotateZ: 6, scale: 1.08 }
                  : { rotateX: 62, rotateZ: 0, scale: 1 }
          }
          transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="intro-grid-lines" />
          <div className="intro-pitch-strip">
            <div className="intro-crease intro-crease-top" />
            <div className="intro-crease intro-crease-bottom" />
          </div>
        </motion.div>
      </div>

      {/* Top Controls */}
      <div className="intro-topbar">
        <div className="intro-live-pill">
          <span className="intro-dot" />
          <span>
            {match.format || 'T20'} • {match.total_overs || 20} Overs
          </span>
        </div>

        <div className="intro-controls">
          <button
            type="button"
            className="intro-ctrl-btn"
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button
            type="button"
            className="intro-ctrl-btn intro-skip-btn"
            onClick={onComplete}
          >
            Skip Intro (Esc)
          </button>
        </div>
      </div>

      {/* 3D Perspective Stage */}
      <div className="intro-content">
        <AnimatePresence mode="wait">
          {currentPhase.key === 'clash' && (
            <motion.div
              key="clash"
              className="intro-clash"
              initial={{ opacity: 0, scale: 0.86, rotateX: 16 }}
              animate={{ opacity: 1, scale: 1, rotateX: 0 }}
              exit={{ opacity: 0, scale: 1.15, rotateX: -14 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            >
              <p className="intro-eyebrow">MATCHDAY LINEUP</p>

              <div className="intro-versus-row">
                <motion.div
                  className="intro-team-emblem intro-emblem-a"
                  initial={{ x: -160, rotateY: 42, opacity: 0 }}
                  animate={{ x: 0, rotateY: 14, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 130, damping: 16, delay: 0.1 }}
                >
                  <span className="intro-team-code">{teamA.short_name}</span>
                  <span className="intro-team-full">{teamA.name}</span>
                </motion.div>

                <motion.div
                  className="intro-vs-badge"
                  initial={{ scale: 0, rotate: -35 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: 'spring', stiffness: 200, damping: 14, delay: 0.25 }}
                >
                  VS
                </motion.div>

                <motion.div
                  className="intro-team-emblem intro-emblem-b"
                  initial={{ x: 160, rotateY: -42, opacity: 0 }}
                  animate={{ x: 0, rotateY: -14, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 130, damping: 16, delay: 0.1 }}
                >
                  <span className="intro-team-code">{teamB.short_name}</span>
                  <span className="intro-team-full">{teamB.name}</span>
                </motion.div>
              </div>

              <motion.div
                className="intro-clash-meta"
                initial={{ y: 20, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: 0.38, duration: 0.35 }}
              >
                <h2>{match.title}</h2>
                <p>
                  {match.venue}
                  {match.toss_winner_short
                    ? ` • Toss: ${match.toss_winner_short} elected to ${match.toss_decision}`
                    : ''}
                </p>
              </motion.div>
            </motion.div>
          )}

          {(currentPhase.key === 'team_a' || currentPhase.key === 'team_b') && (
            <motion.div
              key={currentPhase.key}
              className="intro-lineup-scene"
              initial={{
                opacity: 0,
                x: currentPhase.key === 'team_a' ? -90 : 90,
                rotateY: currentPhase.key === 'team_a' ? 18 : -18,
              }}
              animate={{ opacity: 1, x: 0, rotateY: 0 }}
              exit={{
                opacity: 0,
                x: currentPhase.key === 'team_a' ? 90 : -90,
                rotateY: currentPhase.key === 'team_a' ? -18 : 18,
              }}
              transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="intro-team-banner">
                <span className="intro-banner-code">{activeTeam.short_name}</span>
                <div>
                  <p className="intro-banner-kicker">PLAYING XI</p>
                  <h2 className="intro-banner-name">{activeTeam.name}</h2>
                </div>
              </div>

              <div className="intro-xi-grid">
                {(activeTeam.players || []).map((p, idx) => (
                  <motion.div
                    key={p.player_id}
                    className={`intro-player-card ${p.is_captain ? 'is-captain' : ''}`}
                    initial={{ opacity: 0, y: 34, rotateX: 38, scale: 0.9 }}
                    animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
                    transition={{
                      type: 'spring',
                      stiffness: 170,
                      damping: 17,
                      delay: 0.08 + idx * 0.065,
                    }}
                  >
                    <div className="intro-jersey-wm">
                      {p.jersey_number ? `#${p.jersey_number}` : p.batting_order}
                    </div>

                    <div className="intro-card-top">
                      <span className="intro-order-num">
                        {String(p.batting_order).padStart(2, '0')}
                      </span>
                      <div className="intro-card-tags">
                        {p.is_captain && <span className="intro-tag intro-tag-c">C</span>}
                        {p.is_wicket_keeper && <span className="intro-tag intro-tag-wk">WK</span>}
                        <span className="intro-tag intro-tag-role">{formatRole(p.role)}</span>
                      </div>
                    </div>

                    <div className="intro-player-name">{p.name}</div>
                    <div className="intro-player-sub">
                      {p.jersey_number ? `Jersey ${p.jersey_number}` : 'Squad Member'}
                    </div>
                  </motion.div>
                ))}
              </div>
            </motion.div>
          )}

          {currentPhase.key === 'outro' && (
            <motion.div
              key="outro"
              className="intro-outro"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1.15 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.4 }}
            >
              <span>ENTERING LIVE MATCH CENTER</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Segmented Broadcast Timeline */}
      <div className="intro-footer">
        <div className="intro-phases">
          {[
            { label: 'Matchup', idx: 0 },
            { label: `${teamA.short_name} XI`, idx: 1 },
            { label: `${teamB.short_name} XI`, idx: 2 },
          ].map((step) => {
            const isActive = phaseIndex === step.idx;
            const isDone = phaseIndex > step.idx;
            return (
              <button
                key={step.label}
                type="button"
                className={`intro-phase-btn ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}`}
                onClick={() => setPhaseIndex(step.idx)}
              >
                <span className="intro-phase-label">{step.label}</span>
                <span className="intro-phase-track">
                  <span
                    className="intro-phase-fill"
                    style={{
                      width: isDone ? '100%' : isActive ? '100%' : '0%',
                      transitionDuration: isActive && !paused ? `${PHASES[step.idx].duration}ms` : '0ms',
                    }}
                  />
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </motion.div>
  );
}