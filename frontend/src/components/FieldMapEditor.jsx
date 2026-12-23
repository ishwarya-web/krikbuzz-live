import { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../api.js';

const PRESETS = {
  balanced: {
    name: 'Balanced',
    positions: [
      { id: 'wk', code: 'WK', label: 'Keeper', role: 'wk', x: 50, y: 33 },
      { id: 'bowler', code: 'BOW', label: 'Bowler', role: 'bowler', x: 50, y: 64 },
      { id: 'f1', code: 'SL', label: '1st Slip', role: 'fielder', x: 44, y: 33 },
      { id: 'f2', code: 'PT', label: 'Point', role: 'fielder', x: 29, y: 43 },
      { id: 'f3', code: 'CV', label: 'Cover', role: 'fielder', x: 29, y: 55 },
      { id: 'f4', code: 'MO', label: 'Mid-off', role: 'fielder', x: 39, y: 65 },
      { id: 'f5', code: 'MN', label: 'Mid-on', role: 'fielder', x: 61, y: 65 },
      { id: 'f6', code: 'MW', label: 'Mid-wkt', role: 'fielder', x: 71, y: 55 },
      { id: 'f7', code: 'SLG', label: 'Sq Leg', role: 'fielder', x: 71, y: 43 },
      { id: 'f8', code: '3M', label: 'Third Man', role: 'fielder', x: 31, y: 17 },
      { id: 'f9', code: 'FL', label: 'Fine Leg', role: 'fielder', x: 69, y: 17 },
    ],
  },
  powerplay: {
    name: 'Powerplay',
    positions: [
      { id: 'wk', code: 'WK', label: 'Keeper', role: 'wk', x: 50, y: 33 },
      { id: 'bowler', code: 'BOW', label: 'Bowler', role: 'bowler', x: 50, y: 64 },
      { id: 'f1', code: '1S', label: '1st Slip', role: 'fielder', x: 44, y: 33 },
      { id: 'f2', code: '2S', label: '2nd Slip', role: 'fielder', x: 39, y: 36 },
      { id: 'f3', code: 'PT', label: 'Point', role: 'fielder', x: 31, y: 44 },
      { id: 'f4', code: 'CV', label: 'Cover', role: 'fielder', x: 32, y: 56 },
      { id: 'f5', code: 'MO', label: 'Mid-off', role: 'fielder', x: 40, y: 64 },
      { id: 'f6', code: 'MN', label: 'Mid-on', role: 'fielder', x: 60, y: 64 },
      { id: 'f7', code: 'MW', label: 'Mid-wkt', role: 'fielder', x: 68, y: 54 },
      { id: 'f8', code: '3M', label: 'Third Man', role: 'fielder', x: 31, y: 17 },
      { id: 'f9', code: 'FL', label: 'Fine Leg', role: 'fielder', x: 69, y: 17 },
    ],
  },
  attacking: {
    name: 'Attacking',
    positions: [
      { id: 'wk', code: 'WK', label: 'Keeper', role: 'wk', x: 50, y: 36 },
      { id: 'bowler', code: 'BOW', label: 'Bowler', role: 'bowler', x: 50, y: 64 },
      { id: 'f1', code: '1S', label: '1st Slip', role: 'fielder', x: 44, y: 35 },
      { id: 'f2', code: '2S', label: '2nd Slip', role: 'fielder', x: 39, y: 37 },
      { id: 'f3', code: 'GL', label: 'Gully', role: 'fielder', x: 34, y: 41 },
      { id: 'f4', code: 'SC', label: 'Sh Cover', role: 'fielder', x: 35, y: 53 },
      { id: 'f5', code: 'MO', label: 'Mid-off', role: 'fielder', x: 41, y: 63 },
      { id: 'f6', code: 'MN', label: 'Mid-on', role: 'fielder', x: 59, y: 63 },
      { id: 'f7', code: 'SM', label: 'Sh Mid-wkt', role: 'fielder', x: 64, y: 53 },
      { id: 'f8', code: 'SLG', label: 'Short Leg', role: 'fielder', x: 58, y: 43 },
      { id: 'f9', code: 'FL', label: 'Fine Leg', role: 'fielder', x: 68, y: 17 },
    ],
  },
  death: {
    name: 'Death / Defensive',
    positions: [
      { id: 'wk', code: 'WK', label: 'Keeper', role: 'wk', x: 50, y: 32 },
      { id: 'bowler', code: 'BOW', label: 'Bowler', role: 'bowler', x: 50, y: 64 },
      { id: 'f1', code: 'DP', label: 'Deep Pt', role: 'fielder', x: 14, y: 42 },
      { id: 'f2', code: 'DC', label: 'Deep Cov', role: 'fielder', x: 14, y: 58 },
      { id: 'f3', code: 'LO', label: 'Long-off', role: 'fielder', x: 32, y: 86 },
      { id: 'f4', code: 'LN', label: 'Long-on', role: 'fielder', x: 68, y: 86 },
      { id: 'f5', code: 'DM', label: 'Deep MW', role: 'fielder', x: 86, y: 56 },
      { id: 'f6', code: 'ST', label: 'Sh Third', role: 'fielder', x: 34, y: 29 },
      { id: 'f7', code: 'FL', label: 'Fine Leg', role: 'fielder', x: 70, y: 17 },
      { id: 'f8', code: 'MO', label: 'Mid-off', role: 'fielder', x: 40, y: 61 },
      { id: 'f9', code: 'MN', label: 'Mid-on', role: 'fielder', x: 60, y: 61 },
    ],
  },
};

function shortName(fullName) {
  if (!fullName) return '';
  const parts = String(fullName).trim().split(/\s+/);
  return parts[parts.length - 1].slice(0, 10);
}

function hydratePositions(rawList, bowlingPlayers, currentBowlerId) {
  const wk =
    bowlingPlayers.find((p) => p.is_wicket_keeper) ||
    bowlingPlayers.find((p) => p.role === 'wicket_keeper') ||
    null;

  return rawList.map((pos, idx) => {
    let playerId = pos.player_id ? String(pos.player_id) : '';
    if (!playerId && pos.role === 'wk' && wk) playerId = String(wk.id);
    if (!playerId && pos.role === 'bowler' && currentBowlerId) {
      playerId = String(currentBowlerId);
    }
    return {
      id: pos.id || `pos_${idx}`,
      code: pos.code || (pos.role === 'wk' ? 'WK' : pos.role === 'bowler' ? 'BOW' : `F${idx}`),
      label: pos.label || 'Fielder',
      role: pos.role || 'fielder',
      player_id: playerId,
      x: Number(pos.x ?? 50),
      y: Number(pos.y ?? 50),
    };
  });
}

export default function FieldMapEditor({
  match,
  activeInnings,
  bowlingPlayers = [],
  fieldMaps = [],
  onSaved,
  onToast,
}) {
  const svgRef = useRef(null);
  const maxOvers = Number(match?.total_overs || 20);
  const currentOver = activeInnings
    ? Math.min(maxOvers, Math.floor(Number(activeInnings.legal_balls || 0) / 6) + 1)
    : 1;

  const [overNumber, setOverNumber] = useState(currentOver);
  const [preset, setPreset] = useState('balanced');
  const [positions, setPositions] = useState(() =>
    hydratePositions(
      PRESETS.balanced.positions,
      bowlingPlayers,
      activeInnings?.current_bowler_id
    )
  );
  const [selectedId, setSelectedId] = useState('f1');
  const [draggingId, setDraggingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const playerById = useMemo(() => {
    const map = new Map();
    for (const p of bowlingPlayers) map.set(String(p.id), p);
    return map;
  }, [bowlingPlayers]);

  useEffect(() => {
    setOverNumber(currentOver);
  }, [activeInnings?.id, currentOver]);

  useEffect(() => {
    if (!activeInnings) return;
    const saved = fieldMaps.find(
      (fm) =>
        Number(fm.innings_number) === Number(activeInnings.innings_number) &&
        Number(fm.over_number) === Number(overNumber)
    );
    if (saved) {
      const savedPositions = Array.isArray(saved.positions)
        ? saved.positions
        : Array.isArray(saved.fielders)
          ? saved.fielders
          : PRESETS.balanced.positions;
      setPreset(saved.preset || saved.preset_name || 'custom');
      setPositions(
        hydratePositions(savedPositions, bowlingPlayers, activeInnings.current_bowler_id)
      );
    } else {
      setPreset('balanced');
      setPositions(
        hydratePositions(
          PRESETS.balanced.positions,
          bowlingPlayers,
          activeInnings.current_bowler_id
        )
      );
    }
    setError('');
  }, [activeInnings?.id, activeInnings?.innings_number, overNumber, fieldMaps, bowlingPlayers]);

  if (!activeInnings) {
    return (
      <div className="sub-card">
        <p className="muted-sm">Start the match before setting the field placement.</p>
      </div>
    );
  }

  function applyPreset(key) {
    const tpl = PRESETS[key];
    if (!tpl) return;
    setPreset(key);
    setPositions(
      hydratePositions(tpl.positions, bowlingPlayers, activeInnings.current_bowler_id)
    );
    setError('');
  }

  function clientToSvg(clientX, clientY) {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;

    const rawX = ((clientX - rect.left) / rect.width) * 100;
    const rawY = ((clientY - rect.top) / rect.height) * 100;
    const dx = rawX - 50;
    const dy = rawY - 50;
    const dist = Math.hypot(dx, dy);
    const maxR = 44;

    if (dist > maxR) {
      return {
        x: Number((50 + (dx / dist) * maxR).toFixed(1)),
        y: Number((50 + (dy / dist) * maxR).toFixed(1)),
      };
    }
    return {
      x: Number(rawX.toFixed(1)),
      y: Number(rawY.toFixed(1)),
    };
  }

  function handlePointerDown(e, posId) {
    e.stopPropagation();
    setSelectedId(posId);
    setDraggingId(posId);
    try {
      svgRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
  }

  function handlePointerMove(e) {
    if (!draggingId) return;
    const pt = clientToSvg(e.clientX, e.clientY);
    if (!pt) return;
    setPreset('custom');
    setPositions((prev) =>
      prev.map((p) => (p.id === draggingId ? { ...p, x: pt.x, y: pt.y } : p))
    );
  }

  function handlePointerUp(e) {
    if (!draggingId) return;
    setDraggingId(null);
    try {
      svgRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  }

  const selected = positions.find((p) => p.id === selectedId) || positions[0] || null;

  function updateSelected(patch) {
    if (!selected) return;
    setPositions((prev) =>
      prev.map((p) => (p.id === selected.id ? { ...p, ...patch } : p))
    );
  }

  async function handleSave() {
    const ov = Number(overNumber);
    if (!Number.isInteger(ov) || ov < 1 || ov > maxOvers) {
      setError(`Over must be between 1 and ${maxOvers}.`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload = {
        innings_number: Number(activeInnings.innings_number),
        over_number: ov,
        preset,
        positions: positions.map((p) => ({
          id: p.id,
          code: p.code,
          label: p.label,
          role: p.role,
          player_id: p.player_id || null,
          x: Number(p.x),
          y: Number(p.y),
        })),
      };
      const data = await apiFetch(`/api/admin/matches/${match.id}/field-map`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      const savedMap = data.field_map || {
        ...payload,
        match_id: String(match.id),
      };
      if (onSaved) onSaved(savedMap);
      if (onToast) onToast(`Saved field map for Over ${ov}`, 'ok');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sub-card stack-form">
      <div className="sub-head">
        <h4>Field Map (Inn {activeInnings.innings_number})</h4>
        <label className="fm-over-input">
          <span className="muted-sm">Over</span>
          <input
            type="number"
            min={1}
            max={maxOvers}
            value={overNumber}
            onChange={(e) => setOverNumber(e.target.value)}
          />
        </label>
      </div>

      <div className="btn-row">
        {Object.entries(PRESETS).map(([key, tpl]) => (
          <button
            key={key}
            type="button"
            className={`btn-chip ${preset === key ? 'ok' : ''}`}
            onClick={() => applyPreset(key)}
          >
            {tpl.name}
          </button>
        ))}
      </div>

      <div className="fm-editor-wrap">
        <svg
          ref={svgRef}
          viewBox="0 0 100 100"
          className="field-svg"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <circle cx="50" cy="50" r="46" className="fm-boundary" />
          <circle cx="50" cy="50" r="24" className="fm-circle30" />
          <rect x="47.5" y="40" width="5" height="20" rx="0.8" className="fm-pitch" />
          <circle cx="50" cy="42.5" r="1.4" className="fm-batter" />
          <circle cx="50" cy="57.5" r="1.1" className="fm-batter" />
          <text x="18" y="51" className="fm-side-label">OFF</text>
          <text x="82" y="51" className="fm-side-label">LEG</text>

          {positions.map((pos) => {
            const isSel = selected?.id === pos.id;
            const dotCls =
              pos.role === 'wk'
                ? 'fm-dot-wk'
                : pos.role === 'bowler'
                  ? 'fm-dot-bowler'
                  : 'fm-dot-fielder';
            const assigned = pos.player_id ? playerById.get(String(pos.player_id)) : null;
            const caption = assigned ? shortName(assigned.name) : pos.label;

            return (
              <g
                key={pos.id}
                transform={`translate(${pos.x}, ${pos.y})`}
                className="fm-node draggable"
                onPointerDown={(e) => handlePointerDown(e, pos.id)}
              >
                {isSel && <circle r="4.6" className="fm-sel-ring" />}
                <circle r="3.4" className={dotCls} />
                <text y="0.9" className="fm-dot-code">
                  {String(pos.code || '').slice(0, 3)}
                </text>
                <text y="6.3" className="fm-dot-label">
                  {caption}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {selected && (
        <div className="grid-2">
          <label className="field">
            <span>Position label</span>
            <input
              type="text"
              value={selected.label}
              maxLength={24}
              onChange={(e) => updateSelected({ label: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Assign player</span>
            <select
              value={selected.player_id || ''}
              onChange={(e) => updateSelected({ player_id: e.target.value })}
            >
              <option value="">— unassigned —</option>
              {bowlingPlayers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.is_wicket_keeper ? ' (WK)' : ''}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      <p className="muted-sm">Drag any fielder dot on the oval, then save for Over {overNumber}.</p>

      {error && <p className="inline-err">{error}</p>}

      <button type="button" className="btn-primary" disabled={busy} onClick={handleSave}>
        {busy ? 'Saving...' : `Save Field Map (Over ${overNumber})`}
      </button>
    </div>
  );
}