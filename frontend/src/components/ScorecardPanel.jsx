import { useEffect, useState } from 'react';

function ManhattanChart({ overs, teamShort }) {
  if (!overs || overs.length === 0) {
    return <p className="muted-sm">Over-by-over chart appears once deliveries are bowled.</p>;
  }

  const svgW = 600;
  const svgH = 216;
  const padLeft = 36;
  const padRight = 16;
  const padTop = 30;
  const padBottom = 30;
  const plotW = svgW - padLeft - padRight;
  const plotH = svgH - padTop - padBottom;

  const peakRuns = Math.max(...overs.map((o) => Number(o.runs) || 0));
  const rawMax = Math.max(6, peakRuns);
  const yMax = Math.ceil(rawMax / 2) * 2;
  const midVal = Math.round(yMax / 2);

  const slotCount = Math.max(overs.length, 6);
  const slotW = plotW / slotCount;
  const barW = Math.min(34, Math.max(8, slotW * 0.62));

  const yTicks = [0, midVal, yMax];

  return (
    <div className="manhattan-wrap">
      <div className="sub-head">
        <h4>Runs Per Over — {teamShort}</h4>
        <div className="chart-legend">
          <span className="legend-dot bar" /> Runs
          <span className="legend-dot wkt" /> Wicket
          <span className="chart-peak-pill">Peak: {peakRuns}</span>
        </div>
      </div>
      <svg
        className="manhattan-svg"
        viewBox={`0 0 ${svgW} ${svgH}`}
        role="img"
        aria-label={`Runs per over bar chart for ${teamShort}`}
      >
        {yTicks.map((tick) => {
          const y = padTop + plotH - (tick / yMax) * plotH;
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={svgW - padRight}
                y2={y}
                className="chart-grid-line"
              />
              <text x={padLeft - 8} y={y + 4} textAnchor="end" className="chart-axis-text">
                {tick}
              </text>
            </g>
          );
        })}

        {overs.map((ov, idx) => {
          const runs = Number(ov.runs) || 0;
          const wkts = Number(ov.wickets) || 0;
          const barH = (runs / yMax) * plotH;
          const cx = padLeft + idx * slotW + slotW / 2;
          const x = cx - barW / 2;
          const y = padTop + plotH - barH;

          return (
            <g key={ov.over_number}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={Math.max(barH, runs > 0 ? 3 : 0)}
                rx={4}
                className={wkts > 0 ? 'chart-bar has-wkt' : 'chart-bar'}
              >
                <title>
                  Over {ov.over_number}: {runs} run(s), {wkts} wicket(s) (Total: {ov.cumulative_runs}/{ov.cumulative_wickets})
                </title>
              </rect>

              {runs > 0 && wkts === 0 && (
                <text
                  x={cx}
                  y={Math.max(12, y - 5)}
                  textAnchor="middle"
                  className="chart-val-text"
                >
                  {runs}
                </text>
              )}

              {Array.from({ length: wkts }).map((_, wIdx) => {
                const wy = Math.max(9, y - 10 - wIdx * 13);
                return (
                  <g key={wIdx}>
                    <circle cx={cx} cy={wy} r={6} className="chart-wkt-dot" />
                    <text x={cx} y={wy + 3} textAnchor="middle" className="chart-wkt-text">
                      W
                    </text>
                  </g>
                );
              })}

              <text x={cx} y={svgH - 10} textAnchor="middle" className="chart-axis-text">
                {ov.over_number}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function ScorecardPanel({ scorecard, onSelectPlayer, onSelectTeam }) {
  const innings = scorecard?.innings || [];
  const [selectedInnNum, setSelectedInnNum] = useState(null);

  useEffect(() => {
    if (innings.length === 0) {
      setSelectedInnNum(null);
      return;
    }
    const exists = innings.some((i) => i.innings_number === selectedInnNum);
    if (!exists) {
      setSelectedInnNum(innings[innings.length - 1].innings_number);
    }
  }, [scorecard?.match?.id, innings.length, selectedInnNum]);

  if (innings.length === 0) {
    return (
      <div className="sub-card">
        <p className="muted-sm">Scorecard will appear once the first innings begins.</p>
      </div>
    );
  }

  const inn =
    innings.find((i) => i.innings_number === selectedInnNum) || innings[innings.length - 1];

  const extrasParts = [];
  if (inn.extras.wides > 0) extrasParts.push(`wd ${inn.extras.wides}`);
  if (inn.extras.no_balls > 0) extrasParts.push(`nb ${inn.extras.no_balls}`);
  if (inn.extras.byes > 0) extrasParts.push(`b ${inn.extras.byes}`);
  if (inn.extras.leg_byes > 0) extrasParts.push(`lb ${inn.extras.leg_byes}`);
  if (inn.extras.penalties > 0) extrasParts.push(`p ${inn.extras.penalties}`);

  return (
    <div className="panel-stack">
      {innings.length > 1 && (
        <div className="inn-switcher">
          {innings.map((item) => (
            <button
              key={item.innings_id}
              type="button"
              className={`tab-btn ${item.innings_number === inn.innings_number ? 'active' : ''}`}
              onClick={() => setSelectedInnNum(item.innings_number)}
            >
              Inn {item.innings_number}: {item.batting_team_short} {item.runs}/{item.wickets}
            </button>
          ))}
        </div>
      )}

      <div className="sub-card sc-innings-card">
        <div className="sc-head-bar">
          <h4>
            <button
              type="button"
              className="team-link"
              onClick={() => onSelectTeam(inn.batting_team_id)}
            >
              {inn.batting_team_name}
            </button>{' '}
            Innings
          </h4>
          <span className="sc-score-pill">
            <span className="sc-score-main">
              {inn.runs}/{inn.wickets}
            </span>
            <span className="sc-score-meta">
              {inn.overs} ov • RR {inn.run_rate}
            </span>
          </span>
        </div>

        <div className="sc-innings-body">
          <div className="table-scroll">
            <table className="sc-table">
              <thead>
                <tr>
                  <th>Batter</th>
                  <th>Dismissal</th>
                  <th className="num">R</th>
                  <th className="num">B</th>
                  <th className="num">4s</th>
                  <th className="num">6s</th>
                  <th className="num">SR</th>
                </tr>
              </thead>
              <tbody>
                {inn.batting.map((b) => (
                  <tr key={b.player_id} className={b.is_at_crease ? 'row-active' : ''}>
                    <td className="batter-cell">
                      {b.is_at_crease && <span className="crease-dot" aria-hidden="true" />}
                      <button
                        type="button"
                        className="player-link"
                        onClick={() => onSelectPlayer(b.player_id)}
                      >
                        {b.name}
                        {b.is_on_strike ? ' *' : ''}
                      </button>
                      {b.is_captain && <span className="mini-tag c">C</span>}
                      {b.is_wicket_keeper && <span className="mini-tag wk">WK</span>}
                    </td>
                    <td className="dismissal-cell">{b.dismissal_text}</td>
                    <td className="num strong">{b.runs}</td>
                    <td className="num">{b.balls}</td>
                    <td className="num">{b.fours}</td>
                    <td className="num">{b.sixes}</td>
                    <td className="num">{b.strike_rate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="sc-summary-row">
            <span>
              <strong>Extras:</strong> {inn.extras.total}
              {extrasParts.length > 0 ? ` (${extrasParts.join(', ')})` : ''}
            </span>
            <span>
              <strong>Total:</strong> {inn.runs}/{inn.wickets} ({inn.overs} ov, RR {inn.run_rate})
            </span>
          </div>

          {inn.did_not_bat?.length > 0 && (
            <div className="dnb-block">
              <span className="dnb-label">Did not bat:</span>
              <div className="dnb-chips">
                {inn.did_not_bat.map((p) => (
                  <button
                    key={p.player_id}
                    type="button"
                    className="dnb-chip"
                    onClick={() => onSelectPlayer(p.player_id)}
                  >
                    {p.name}
                    {p.is_captain ? ' (C)' : ''}
                    {p.is_wicket_keeper ? ' (WK)' : ''}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {inn.fall_of_wickets?.length > 0 && (
        <div className="sub-card">
          <h4>Fall of Wickets</h4>
          <div className="fow-list">
            {inn.fall_of_wickets.map((fw) => (
              <button
                key={`${fw.wicket_number}-${fw.player_id}`}
                type="button"
                className="fow-chip"
                onClick={() => onSelectPlayer(fw.player_id)}
              >
                <span className="fow-num">
                  {fw.wicket_number}-{fw.score}
                </span>
                ({fw.player_name}, {fw.over} ov)
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="sub-card">
        <div className="sub-head">
          <h4>
            <button
              type="button"
              className="team-link"
              onClick={() => onSelectTeam(inn.bowling_team_id)}
            >
              {inn.bowling_team_name}
            </button>{' '}
            Bowling
          </h4>
        </div>

        {inn.bowling.length === 0 ? (
          <p className="muted-sm">No overs bowled yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="sc-table">
              <thead>
                <tr>
                  <th>Bowler</th>
                  <th className="num">O</th>
                  <th className="num">M</th>
                  <th className="num">R</th>
                  <th className="num">W</th>
                  <th className="num">ECON</th>
                  <th className="num">0s</th>
                  <th className="num">Wd</th>
                  <th className="num">Nb</th>
                </tr>
              </thead>
              <tbody>
                {inn.bowling.map((bw) => (
                  <tr key={bw.player_id}>
                    <td className="batter-cell">
                      <button
                        type="button"
                        className="player-link"
                        onClick={() => onSelectPlayer(bw.player_id)}
                      >
                        {bw.name}
                      </button>
                      {bw.is_captain && <span className="mini-tag c">C</span>}
                    </td>
                    <td className="num">{bw.overs}</td>
                    <td className="num">{bw.maidens}</td>
                    <td className="num">{bw.runs_conceded}</td>
                    <td className={`num strong ${bw.wickets > 0 ? 'sc-wkt-col' : ''}`}>
                      {bw.wickets}
                    </td>
                    <td className="num">{bw.economy}</td>
                    <td className="num">{bw.dots}</td>
                    <td className="num">{bw.wides}</td>
                    <td className="num">{bw.no_balls}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="sub-card">
        <ManhattanChart overs={inn.overs_summary} teamShort={inn.batting_team_short} />
      </div>
    </div>
  );
}