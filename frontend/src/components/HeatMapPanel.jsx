import { useMemo, useState } from 'react';

const PITCH_LENGTHS = [
  { id: 'short', label: 'Short' },
  { id: 'good', label: 'Good' },
  { id: 'full', label: 'Full' },
  { id: 'yorker', label: 'Yorker' },
];

const PITCH_LINES = [
  { id: 'wide_off', label: 'Wide Off', short: 'W.Off' },
  { id: 'off', label: 'Off', short: 'Off' },
  { id: 'middle', label: 'Middle', short: 'Mid' },
  { id: 'leg', label: 'Leg', short: 'Leg' },
  { id: 'wide_leg', label: 'Wide Leg', short: 'W.Leg' },
];

const SHOT_ZONES = [
  { id: 'long_off', label: 'Long Off', short: 'Long Off', start: 0, end: 45 },
  { id: 'extra_cover', label: 'Extra Cover', short: 'Ex Cover', start: 45, end: 90 },
  { id: 'point', label: 'Point', short: 'Point', start: 90, end: 135 },
  { id: 'third_man', label: 'Third Man', short: '3rd Man', start: 135, end: 180 },
  { id: 'fine_leg', label: 'Fine Leg', short: 'Fine Leg', start: 180, end: 225 },
  { id: 'square_leg', label: 'Square Leg', short: 'Sq Leg', start: 225, end: 270 },
  { id: 'mid_wicket', label: 'Mid-Wicket', short: 'Mid Wkt', start: 270, end: 315 },
  { id: 'long_on', label: 'Long On', short: 'Long On', start: 315, end: 360 },
];

const METRICS = [
  { id: 'balls', label: 'Balls' },
  { id: 'runs', label: 'Runs' },
  { id: 'boundaries', label: '4s / 6s' },
  { id: 'wickets', label: 'Wickets' },
  { id: 'dots', label: 'Dots' },
];

function sectorPath(cx, cy, r, startDeg, endDeg) {
  const s = (startDeg * Math.PI) / 180;
  const e = (endDeg * Math.PI) / 180;
  const x1 = cx + r * Math.sin(s);
  const y1 = cy - r * Math.cos(s);
  const x2 = cx + r * Math.sin(e);
  const y2 = cy - r * Math.cos(e);
  return `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
}

function polarPoint(cx, cy, r, deg) {
  const rad = (deg * Math.PI) / 180;
  return {
    x: cx + r * Math.sin(rad),
    y: cy - r * Math.cos(rad),
  };
}

function emptyBucket() {
  return {
    balls: 0,
    runs: 0,
    fours: 0,
    sixes: 0,
    boundaries: 0,
    wickets: 0,
    dots: 0,
    deliveries: [],
  };
}

function formatPitchLabel(zoneId) {
  if (!zoneId) return '';
  for (const len of PITCH_LENGTHS) {
    if (zoneId.startsWith(`${len.id}_`)) {
      const lineId = zoneId.slice(len.id.length + 1);
      const line = PITCH_LINES.find((l) => l.id === lineId);
      return `${len.label} · ${line ? line.label : lineId}`;
    }
  }
  return zoneId.replace(/_/g, ' ');
}

function formatShotLabel(zoneId) {
  if (!zoneId) return '';
  return SHOT_ZONES.find((z) => z.id === zoneId)?.label || zoneId.replace(/_/g, ' ');
}

function getHeatFill(val, maxVal, metric) {
  if (!val || !maxVal) return 'rgba(148, 163, 184, 0.08)';
  const ratio = Math.min(1, Math.max(0.18, val / maxVal));
  const alpha = (0.16 + ratio * 0.62).toFixed(2);
  if (metric === 'wickets') return `rgba(239, 68, 68, ${alpha})`;
  if (metric === 'boundaries') return `rgba(59, 130, 246, ${alpha})`;
  if (metric === 'dots') return `rgba(148, 163, 184, ${alpha})`;
  return `rgba(16, 185, 129, ${alpha})`;
}

export default function HeatMapPanel({ deliveries = [], innings = [] }) {
  const [inningsFilter, setInningsFilter] = useState('all');
  const [batterFilter, setBatterFilter] = useState('all');
  const [bowlerFilter, setBowlerFilter] = useState('all');
  const [metric, setMetric] = useState('runs');
  const [selected, setSelected] = useState(null); // { kind: 'pitch' | 'shot', id }

  const inningsNumById = useMemo(() => {
    const map = new Map();
    for (const inn of innings) {
      if (inn?.id != null && inn?.innings_number != null) {
        map.set(String(inn.id), Number(inn.innings_number));
      }
    }
    return map;
  }, [innings]);

  const getInningsNumber = (d) => {
    if (d?.innings_number != null) return Number(d.innings_number);
    if (d?.innings_id != null && inningsNumById.has(String(d.innings_id))) {
      return inningsNumById.get(String(d.innings_id));
    }
    return null;
  };

  const inningsNumbers = useMemo(() => {
    const nums = new Set();
    for (const inn of innings) {
      if (inn?.innings_number != null) nums.add(Number(inn.innings_number));
    }
    for (const d of deliveries) {
      const n = getInningsNumber(d);
      if (n != null) nums.add(n);
    }
    return [...nums].sort((a, b) => a - b);
  }, [innings, deliveries, inningsNumById]);

  const { batters, bowlers } = useMemo(() => {
    const batMap = new Map();
    const bowlMap = new Map();
    for (const d of deliveries) {
      if (inningsFilter !== 'all' && getInningsNumber(d) !== Number(inningsFilter)) {
        continue;
      }
      if (d.batsman_id && d.batsman_name) batMap.set(String(d.batsman_id), d.batsman_name);
      if (d.bowler_id && d.bowler_name) bowlMap.set(String(d.bowler_id), d.bowler_name);
    }
    return {
      batters: [...batMap.entries()].sort((a, b) => a[1].localeCompare(b[1])),
      bowlers: [...bowlMap.entries()].sort((a, b) => a[1].localeCompare(b[1])),
    };
  }, [deliveries, inningsFilter, inningsNumById]);

  const filtered = useMemo(() => {
    return deliveries.filter((d) => {
      if (inningsFilter !== 'all' && getInningsNumber(d) !== Number(inningsFilter)) {
        return false;
      }
      if (batterFilter !== 'all' && String(d.batsman_id) !== batterFilter) return false;
      if (bowlerFilter !== 'all' && String(d.bowler_id) !== bowlerFilter) return false;
      return true;
    });
  }, [deliveries, inningsFilter, batterFilter, bowlerFilter, inningsNumById]);

  const { pitchMap, shotMap, pitchTagged, shotTagged, maxPitch, maxShot } = useMemo(() => {
    const pMap = new Map();
    const sMap = new Map();
    let pCount = 0;
    let sCount = 0;

    for (const d of filtered) {
      const batRuns = Number(d.runs_bat) || 0;
      const ex = Number(d.extras) || 0;
      const isWide = d.extra_type === 'wide';
      const isNoBall = d.extra_type === 'no_ball';
      const bowlerRuns = batRuns + (isWide || isNoBall ? ex : 0);
      const isDot = Boolean(d.is_legal_ball) && bowlerRuns === 0;
      const isWkt = Boolean(d.is_wicket);

      const pZone = d.pitch_zone ? String(d.pitch_zone).trim().toLowerCase() : '';
      const sZone = d.shot_zone ? String(d.shot_zone).trim().toLowerCase() : '';

      if (pZone) {
        pCount += 1;
        if (!pMap.has(pZone)) pMap.set(pZone, emptyBucket());
        const b = pMap.get(pZone);
        b.balls += 1;
        b.runs += bowlerRuns;
        if (batRuns === 4) b.fours += 1;
        if (batRuns === 6) b.sixes += 1;
        if (batRuns === 4 || batRuns === 6) b.boundaries += 1;
        if (isWkt) b.wickets += 1;
        if (isDot) b.dots += 1;
        b.deliveries.push(d);
      }

      if (sZone) {
        sCount += 1;
        if (!sMap.has(sZone)) sMap.set(sZone, emptyBucket());
        const b = sMap.get(sZone);
        b.balls += 1;
        b.runs += batRuns;
        if (batRuns === 4) b.fours += 1;
        if (batRuns === 6) b.sixes += 1;
        if (batRuns === 4 || batRuns === 6) b.boundaries += 1;
        if (isWkt) b.wickets += 1;
        if (isDot) b.dots += 1;
        b.deliveries.push(d);
      }
    }

    let mp = 0;
    for (const b of pMap.values()) mp = Math.max(mp, b[metric] || 0);
    let ms = 0;
    for (const b of sMap.values()) ms = Math.max(ms, b[metric] || 0);

    return {
      pitchMap: pMap,
      shotMap: sMap,
      pitchTagged: pCount,
      shotTagged: sCount,
      maxPitch: mp,
      maxShot: ms,
    };
  }, [filtered, metric]);

  const selectedBucket = useMemo(() => {
    if (!selected) return null;
    const map = selected.kind === 'pitch' ? pitchMap : shotMap;
    return map.get(selected.id) || emptyBucket();
  }, [selected, pitchMap, shotMap]);

  const metricTitle = METRICS.find((m) => m.id === metric)?.label || 'Runs';

  function toggleSelected(kind, id) {
    setSelected((prev) => (prev && prev.kind === kind && prev.id === id ? null : { kind, id }));
  }

  return (
    <div className="panel-stack">
      <div className="sub-card stack-form">
        <div className="sub-head">
          <h4>Heat Map &amp; Wagon Wheel</h4>
          <span className="muted-sm">
            Tagged: {pitchTagged}/{filtered.length} pitch · {shotTagged}/{filtered.length} shot
          </span>
        </div>

        <div className="hm-filters">
          <label className="field">
            <span>Innings</span>
            <select
              value={inningsFilter}
              onChange={(e) => {
                setInningsFilter(e.target.value);
                setBatterFilter('all');
                setBowlerFilter('all');
              }}
            >
              <option value="all">All Innings</option>
              {inningsNumbers.map((num) => (
                <option key={num} value={String(num)}>
                  Innings {num}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Batter</span>
            <select value={batterFilter} onChange={(e) => setBatterFilter(e.target.value)}>
              <option value="all">All Batters</option>
              {batters.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Bowler</span>
            <select value={bowlerFilter} onChange={(e) => setBowlerFilter(e.target.value)}>
              <option value="all">All Bowlers</option>
              {bowlers.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="hm-metric-row">
          {METRICS.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`btn-chip ${metric === m.id ? 'active' : ''}`}
              onClick={() => setMetric(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="sub-card">
          <p className="muted-sm">No deliveries match the current filters.</p>
        </div>
      ) : (
        <div className="hm-grid">
          {/* Pitch Map (4×5) */}
          <div className="sub-card">
            <div className="sub-head">
              <h4>Pitch Map</h4>
              <span className="muted-sm">Bowler → Batter (RHB)</span>
            </div>

            <div className="hm-pitch-surface">
              <div className="hm-pitch-end-label">▲ Bowler End</div>

              <div className="hm-pitch-cols">
                <div className="hm-pitch-corner" />
                {PITCH_LINES.map((line) => (
                  <div key={line.id} className="hm-pitch-col-lbl" title={line.label}>
                    {line.short}
                  </div>
                ))}
              </div>

              {PITCH_LENGTHS.map((len) => (
                <div key={len.id} className="hm-pitch-row">
                  <div className="hm-pitch-row-lbl">{len.label}</div>
                  {PITCH_LINES.map((line) => {
                    const zoneId = `${len.id}_${line.id}`;
                    const b = pitchMap.get(zoneId) || emptyBucket();
                    const val = b[metric] || 0;
                    const isSel = selected?.kind === 'pitch' && selected?.id === zoneId;
                    return (
                      <button
                        key={zoneId}
                        type="button"
                        className={`hm-cell ${isSel ? 'selected' : ''}`}
                        style={{ backgroundColor: getHeatFill(val, maxPitch, metric) }}
                        onClick={() => toggleSelected('pitch', zoneId)}
                        title={`${len.label} · ${line.label}: ${b.balls}b, ${b.runs}r, ${b.wickets}w, ${b.boundaries} bdry`}
                      >
                        <span className="hm-cell-val">{b.balls > 0 ? val : '·'}</span>
                        {b.wickets > 0 && metric !== 'wickets' && (
                          <span className="hm-cell-wkt">{b.wickets}W</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}

              <div className="hm-stumps-bar" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <div className="hm-pitch-end-label">▼ Batter / Stumps</div>
            </div>

            {pitchTagged === 0 && (
              <p className="muted-sm" style={{ marginTop: 8 }}>
                No deliveries tagged with a pitch zone yet. Tag zones in Admin → Scorer.
              </p>
            )}
          </div>

          {/* Wagon Wheel (8-sector radial SVG) */}
          <div className="sub-card">
            <div className="sub-head">
              <h4>Wagon Wheel</h4>
              <span className="muted-sm">Bat runs · RHB view</span>
            </div>

            <div className="hm-wheel-wrap">
              <svg viewBox="0 0 300 300" className="hm-wheel-svg" role="img" aria-label="Shot wagon wheel">
                <circle cx="150" cy="150" r="126" className="hm-wheel-outer" />

                {SHOT_ZONES.map((z) => {
                  const b = shotMap.get(z.id) || emptyBucket();
                  const val = b[metric] || 0;
                  const mid = (z.start + z.end) / 2;
                  const lblPos = polarPoint(150, 150, 91, mid);
                  const valPos = polarPoint(150, 150, 58, mid);
                  const isSel = selected?.kind === 'shot' && selected?.id === z.id;
                  return (
                    <g
                      key={z.id}
                      className="hm-sector-group"
                      onClick={() => toggleSelected('shot', z.id)}
                    >
                      <title>
                        {`${z.label}: ${b.balls}b, ${b.runs}r, ${b.fours}×4, ${b.sixes}×6, ${b.wickets}w`}
                      </title>
                      <path
                        d={sectorPath(150, 150, 124, z.start, z.end)}
                        fill={getHeatFill(val, maxShot, metric)}
                        className={`hm-sector ${isSel ? 'selected' : ''}`}
                      />
                      <text
                        x={lblPos.x.toFixed(1)}
                        y={lblPos.y.toFixed(1)}
                        className="hm-sector-label"
                      >
                        {z.short}
                      </text>
                      <text
                        x={valPos.x.toFixed(1)}
                        y={valPos.y.toFixed(1)}
                        className="hm-sector-val"
                      >
                        {b.balls > 0 ? val : '·'}
                      </text>
                    </g>
                  );
                })}

                <circle cx="150" cy="150" r="46" className="hm-wheel-circle30" />
                <rect x="145" y="137" width="10" height="26" rx="2" className="hm-wheel-pitch" />

                <text x="150" y="14" className="hm-wheel-compass">
                  BOWLER
                </text>
                <text x="150" y="294" className="hm-wheel-compass">
                  KEEPER
                </text>
                <text x="12" y="153" className="hm-wheel-side" textAnchor="start">
                  LEG
                </text>
                <text x="288" y="153" className="hm-wheel-side" textAnchor="end">
                  OFF
                </text>
              </svg>
            </div>

            {shotTagged === 0 && (
              <p className="muted-sm" style={{ marginTop: 8 }}>
                No deliveries tagged with a shot zone yet. Tag zones in Admin → Scorer.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Zone Detail Drawer / Card */}
      {selected && selectedBucket && (
        <div className="sub-card stack-form">
          <div className="sub-head">
            <h4>
              {selected.kind === 'pitch'
                ? `Pitch: ${formatPitchLabel(selected.id)}`
                : `Shot: ${formatShotLabel(selected.id)}`}
            </h4>
            <button type="button" className="btn-chip" onClick={() => setSelected(null)}>
              Clear
            </button>
          </div>

          <div className="hm-detail-stats">
            <div className="stat-box">
              <div className="stat-val">{selectedBucket.balls}</div>
              <div className="stat-lbl">Balls</div>
            </div>
            <div className="stat-box">
              <div className="stat-val">{selectedBucket.runs}</div>
              <div className="stat-lbl">{selected.kind === 'pitch' ? 'Runs Conc.' : 'Bat Runs'}</div>
            </div>
            <div className="stat-box">
              <div className="stat-val">
                {selectedBucket.fours}/{selectedBucket.sixes}
              </div>
              <div className="stat-lbl">4s / 6s</div>
            </div>
            <div className="stat-box">
              <div className="stat-val">{selectedBucket.wickets}</div>
              <div className="stat-lbl">Wickets</div>
            </div>
            <div className="stat-box">
              <div className="stat-val">{selectedBucket.dots}</div>
              <div className="stat-lbl">Dots</div>
            </div>
          </div>

          {selectedBucket.deliveries.length === 0 ? (
            <p className="muted-sm">No balls recorded in this zone for the current filters.</p>
          ) : (
            <div className="hm-detail-list">
              {[...selectedBucket.deliveries]
                .sort((a, b) => Number(b.seq ?? 0) - Number(a.seq ?? 0))
                .slice(0, 8)
                .map((d) => (
                  <div key={d.id || d.seq} className="hm-detail-item">
                    <span className="hm-detail-ov">
                      {d.over_number}.{d.ball_in_over}
                    </span>
                    <span className="hm-detail-txt">
                      <strong>{d.bowler_name}</strong> to <strong>{d.batsman_name}</strong>
                      {' — '}
                      {d.is_wicket
                        ? `WICKET (${String(d.wicket_type || 'out').replace(/_/g, ' ')})`
                        : d.extra_type
                          ? `${d.extras} ${String(d.extra_type).replace(/_/g, ' ')}`
                          : `${d.runs_bat} run(s)`}
                    </span>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      <p className="muted-sm">
        Showing heat intensity by <strong>{metricTitle}</strong>. Pitch Map tracks bowler runs
        conceded; Wagon Wheel tracks runs scored off the bat. Click any cell or sector to inspect
        deliveries.
      </p>
    </div>
  );
}