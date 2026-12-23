  import { useEffect, useMemo, useState } from 'react';

function shortName(fullName) {
  if (!fullName) return '';
  const parts = String(fullName).trim().split(/\s+/);
  return parts[parts.length - 1].slice(0, 10);
}

export default function FieldMapCorner({
  match,
  activeInnings,
  fieldMaps = [],
  players = [],
  lineups,
}) {
  const [collapsed, setCollapsed] = useState(false);

  const inningsMaps = useMemo(() => {
    if (!activeInnings) return [];
    return fieldMaps
      .filter((fm) => Number(fm.innings_number) === Number(activeInnings.innings_number))
      .sort((a, b) => Number(a.over_number) - Number(b.over_number));
  }, [fieldMaps, activeInnings]);

  const [viewIndex, setViewIndex] = useState(0);

  useEffect(() => {
    if (inningsMaps.length > 0) {
      setViewIndex(inningsMaps.length - 1);
    } else {
      setViewIndex(0);
    }
  }, [match?.id, activeInnings?.innings_number, inningsMaps.length]);

  const nameById = useMemo(() => {
    const map = new Map();
    for (const p of players) map.set(String(p.id), p.name);
    for (const p of lineups?.team_a?.players || []) map.set(String(p.player_id), p.name);
    for (const p of lineups?.team_b?.players || []) map.set(String(p.player_id), p.name);
    return map;
  }, [players, lineups]);

  const currentMap = inningsMaps[viewIndex] || null;
  const positions = Array.isArray(currentMap?.positions)
    ? currentMap.positions
    : Array.isArray(currentMap?.fielders)
      ? currentMap.fielders
      : [];

  if (collapsed) {
    return (
      <button
        type="button"
        className="field-corner-pill"
        onClick={() => setCollapsed(false)}
      >
        Field {currentMap ? `· Ov ${currentMap.over_number}` : ''}
      </button>
    );
  }

  return (
    <div className="field-corner-card" aria-label="Live field placement">
      <div className="field-corner-head">
        <div>
          <strong>
            {currentMap
              ? `Inn ${currentMap.innings_number} · Ov ${currentMap.over_number}`
              : 'Field Map'}
          </strong>
          <span className="fm-preset-tag">
            {currentMap
              ? currentMap.preset || currentMap.preset_name || 'Custom'
              : 'No field saved yet'}
          </span>
        </div>
        <button
          type="button"
          className="fm-min-btn"
          aria-label="Minimize field map"
          onClick={() => setCollapsed(true)}
        >
          −
        </button>
      </div>

      <svg viewBox="0 0 100 100" className="field-svg">
        <circle cx="50" cy="50" r="46" className="fm-boundary" />
        <circle cx="50" cy="50" r="24" className="fm-circle30" />
        <rect x="47.5" y="40" width="5" height="20" rx="0.8" className="fm-pitch" />
        <circle cx="50" cy="42.5" r="1.4" className="fm-batter" />
        <circle cx="50" cy="57.5" r="1.1" className="fm-batter" />
        <text x="18" y="51" className="fm-side-label">OFF</text>
        <text x="82" y="51" className="fm-side-label">LEG</text>

        {positions.map((pos, idx) => {
          const dotCls =
            pos.role === 'wk'
              ? 'fm-dot-wk'
              : pos.role === 'bowler'
                ? 'fm-dot-bowler'
                : 'fm-dot-fielder';
          const pName = pos.player_id ? nameById.get(String(pos.player_id)) : '';
          const caption = pName ? shortName(pName) : pos.label || '';

          return (
            <g
              key={pos.id || idx}
              transform={`translate(${Number(pos.x ?? 50)}, ${Number(pos.y ?? 50)})`}
              className="fm-node"
            >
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

      {inningsMaps.length > 1 && (
        <div className="field-corner-nav">
          <button
            type="button"
            className="fm-nav-btn"
            disabled={viewIndex <= 0}
            onClick={() => setViewIndex((i) => Math.max(0, i - 1))}
          >
            ‹ Prev
          </button>
          <span className="muted-sm">
            {viewIndex + 1}/{inningsMaps.length}
          </span>
          <button
            type="button"
            className="fm-nav-btn"
            disabled={viewIndex >= inningsMaps.length - 1}
            onClick={() => setViewIndex((i) => Math.min(inningsMaps.length - 1, i + 1))}
          >
            Next ›
          </button>
        </div>
      )}
    </div>
  );
}