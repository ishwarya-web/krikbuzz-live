import { GoogleGenAI } from '@google/genai';
import { pool } from '../db/pool.js';

let aiClient = null;

function getModelName() {
  return process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
}

function getClient() {
  if (!process.env.GEMINI_API_KEY) {
    const err = new Error('GEMINI_API_KEY is missing from backend/.env');
    err.code = 'AI_NOT_CONFIGURED';
    throw err;
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }
  return aiClient;
}

function formatOvers(legalBalls) {
  const balls = Number(legalBalls) || 0;
  return `${Math.floor(balls / 6)}.${balls % 6}`;
}

function calcRunRate(runs, legalBalls) {
  const balls = Number(legalBalls) || 0;
  if (balls === 0) return '0.00';
  return ((Number(runs) || 0) / (balls / 6)).toFixed(2);
}

function formatDeliveryLine(d) {
  const outcome = d.is_wicket
    ? `WICKET (${d.wicket_type || 'out'})`
    : d.extra_type
      ? `${d.extra_type.toUpperCase()} +${d.extras}${d.runs_bat > 0 ? ` (+${d.runs_bat} bat)` : ''}`
      : `${d.runs_bat} run(s)`;
  return `[seq ${d.seq}] Inn ${d.innings_number} Over ${d.over_number}.${d.ball_in_over} | ${d.bowler_name} to ${d.batsman_name}: ${outcome} — ${d.commentary}`;
}

async function buildMatchContext(matchId) {
  const { rows: [match] } = await pool.query(
    `SELECT
       m.*,
       ta.name AS team_a_name,
       ta.short_name AS team_a_short,
       tb.name AS team_b_name,
       tb.short_name AS team_b_short,
       tw.short_name AS toss_winner_short
     FROM matches m
     JOIN teams ta ON ta.id = m.team_a_id
     JOIN teams tb ON tb.id = m.team_b_id
     LEFT JOIN teams tw ON tw.id = m.toss_winner_id
     WHERE m.id = $1`,
    [String(matchId)]
  );

  if (!match) {
    const err = new Error('Match not found');
    err.code = 'MATCH_NOT_FOUND';
    throw err;
  }

  const { rows: inningsRows } = await pool.query(
    `SELECT
       i.*,
       bt.short_name AS batting_team_short,
       bwt.short_name AS bowling_team_short,
       s.name AS striker_name,
       ns.name AS non_striker_name,
       cb.name AS current_bowler_name
     FROM innings i
     JOIN teams bt ON bt.id = i.batting_team_id
     JOIN teams bwt ON bwt.id = i.bowling_team_id
     LEFT JOIN players s ON s.id = i.striker_id
     LEFT JOIN players ns ON ns.id = i.non_striker_id
     LEFT JOIN players cb ON cb.id = i.current_bowler_id
     WHERE i.match_id = $1
     ORDER BY i.innings_number ASC`,
    [String(matchId)]
  );

  const { rows: battingRows } = await pool.query(
    `SELECT
       p.name,
       COALESCE(SUM(d.runs_bat), 0)::int AS runs,
       COUNT(*) FILTER (WHERE d.extra_type IS DISTINCT FROM 'wide')::int AS balls,
       COUNT(*) FILTER (WHERE d.runs_bat = 4)::int AS fours,
       COUNT(*) FILTER (WHERE d.runs_bat = 6)::int AS sixes
     FROM deliveries d
     JOIN players p ON p.id = d.batsman_id
     WHERE d.match_id = $1
     GROUP BY p.id, p.name
     ORDER BY runs DESC, balls ASC`,
    [String(matchId)]
  );

  const { rows: bowlingRows } = await pool.query(
    `SELECT
       p.name,
       COUNT(*) FILTER (WHERE d.is_legal_ball = TRUE)::int AS legal_balls,
       COALESCE(SUM(
         d.runs_bat + CASE WHEN d.extra_type IN ('wide', 'no_ball') THEN d.extras ELSE 0 END
       ), 0)::int AS runs_conceded,
       COUNT(*) FILTER (
         WHERE d.is_wicket = TRUE AND COALESCE(d.wicket_type, '') <> 'run_out'
       )::int AS wickets
     FROM deliveries d
     JOIN players p ON p.id = d.bowler_id
     WHERE d.match_id = $1
     GROUP BY p.id, p.name
     ORDER BY wickets DESC, runs_conceded ASC`,
    [String(matchId)]
  );

  const { rows: recentRows } = await pool.query(
    `SELECT
       d.seq,
       i.innings_number,
       d.over_number,
       d.ball_in_over,
       bat.name AS batsman_name,
       bowl.name AS bowler_name,
       d.runs_bat,
       d.extras,
       d.extra_type,
       d.is_wicket,
       d.wicket_type,
       d.commentary
     FROM deliveries d
     JOIN innings i ON i.id = d.innings_id
     JOIN players bat ON bat.id = d.batsman_id
     JOIN players bowl ON bowl.id = d.bowler_id
     WHERE d.match_id = $1
     ORDER BY d.seq DESC
     LIMIT 24`,
    [String(matchId)]
  );

  const lines = [
    `MATCH: ${match.title} (${match.format}, ${match.total_overs} overs) at ${match.venue}`,
    `STATUS: ${match.status} — ${match.status_text}`,
    match.toss_winner_short ? `TOSS: ${match.toss_winner_short} elected to ${match.toss_decision}` : null,
    `LAST_SEQ: ${match.last_seq}`,
    '',
    'INNINGS:',
    inningsRows.length === 0
      ? '  No innings started yet.'
      : inningsRows.map((i) => {
          const ov = formatOvers(i.legal_balls);
          const rr = calcRunRate(i.runs, i.legal_balls);
          const target = i.target_runs ? `, target ${i.target_runs}` : '';
          const crease = [
            i.striker_name ? `striker: ${i.striker_name}` : null,
            i.non_striker_name ? `non-striker: ${i.non_striker_name}` : null,
            i.current_bowler_name ? `bowler: ${i.current_bowler_name}` : null,
          ].filter(Boolean).join(', ');
          return `  Innings ${i.innings_number}: ${i.batting_team_short} ${i.runs}/${i.wickets} (${ov} ov, RR ${rr}, extras ${i.extras}${target})${crease ? ` | ${crease}` : ''}`;
        }).join('\n'),
    '',
    'MATCH BATTING STATS:',
    battingRows.length === 0
      ? '  No batting data yet.'
      : battingRows.map((b) => `  ${b.name}: ${b.runs} (${b.balls}b, 4s:${b.fours}, 6s:${b.sixes})`).join('\n'),
    '',
    'MATCH BOWLING STATS:',
    bowlingRows.length === 0
      ? '  No bowling data yet.'
      : bowlingRows.map((bw) => `  ${bw.name}: ${formatOvers(bw.legal_balls)} ov, ${bw.runs_conceded} runs, ${bw.wickets} wkts`).join('\n'),
    '',
    'RECENT DELIVERIES (oldest to newest):',
    recentRows.length === 0
      ? '  No deliveries bowled yet.'
      : recentRows.reverse().map(formatDeliveryLine).join('\n'),
  ].filter((line) => line !== null);

  return {
    match,
    groundedSeq: String(match.last_seq),
    contextText: lines.join('\n'),
  };
}

export async function answerMatchQuestion({ matchId, question, qaType = 'ask_match', overNumber = null }) {
  const { groundedSeq, contextText } = await buildMatchContext(matchId);
  const ai = getClient();
  const model = getModelName();

  const toneHint = qaType === 'over_break'
    ? 'You are answering a fan question live during an over break. Keep it energetic, clear, and concise (2 to 3 sentences).'
    : 'You are the Krikbuzz Live match assistant. Keep the answer factual, clear, and concise (2 to 4 sentences).';

  const prompt = `${toneHint}
Strict rules:
- Use ONLY the match data provided below.
- If the requested detail is not in the provided match data, say plainly that it is not available in the match feed yet.
- Do not invent stats, future events, or outside trivia.

--- MATCH DATA ---
${contextText}
--- END MATCH DATA ---

${overNumber ? `Context: Over ${overNumber}\n` : ''}Viewer question: ${question}`;

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
  });

  const answer = response.text?.trim();
  if (!answer) {
    throw new Error('Gemini returned an empty response');
  }

  return { answer, groundedSeq, model };
}

export async function generateDeliveryCommentary({
  inningsNumber,
  overNumber,
  ballInOver,
  batsmanName,
  bowlerName,
  runsBat,
  extras,
  extraType,
  isWicket,
  wicketType,
  scoreText,
}) {
  try {
    const ai = getClient();
    const model = getModelName();

    const eventDesc = isWicket
      ? `WICKET (${wicketType || 'out'})`
      : extraType
        ? `${extraType.toUpperCase()} (${extras} extra(s), ${runsBat} off the bat)`
        : `${runsBat} run(s) off the bat`;

    const prompt = `Write ONE punchy live cricket commentary sentence (max 22 words, no hashtags, no quotes) describing only this delivery:
Innings ${inningsNumber}, Over ${overNumber}.${ballInOver}, ${bowlerName} to ${batsmanName}, outcome: ${eventDesc}. Score after ball: ${scoreText}.`;

    const response = await ai.models.generateContent({
      model,
      contents: prompt,
    });

    return response.text?.trim() || null;
  } catch (err) {
    console.error('AI commentary fallback triggered:', err.message);
    return null;
  }
}

export async function generateOverSummary({ matchId, inningsNumber, overNumber }) {
  const { match, groundedSeq } = await buildMatchContext(matchId);

  const targetInnings = inningsNumber ? Number(inningsNumber) : Number(match.current_innings);
  let targetOver = overNumber ? Number(overNumber) : null;

  if (!targetOver) {
    const { rows: [latest] } = await pool.query(
      `SELECT MAX(d.over_number)::int AS max_over
       FROM deliveries d
       JOIN innings i ON i.id = d.innings_id
       WHERE d.match_id = $1 AND i.innings_number = $2`,
      [String(matchId), targetInnings]
    );
    targetOver = latest?.max_over || null;
  }

  if (!targetOver) {
    const err = new Error('No deliveries found to summarize for this innings');
    err.code = 'OVER_NOT_FOUND';
    throw err;
  }

  const { rows: overBalls } = await pool.query(
    `SELECT
       d.seq,
       i.innings_number,
       d.over_number,
       d.ball_in_over,
       bat.name AS batsman_name,
       bowl.name AS bowler_name,
       d.runs_bat,
       d.extras,
       d.extra_type,
       d.is_wicket,
       d.wicket_type,
       d.commentary
     FROM deliveries d
     JOIN innings i ON i.id = d.innings_id
     JOIN players bat ON bat.id = d.batsman_id
     JOIN players bowl ON bowl.id = d.bowler_id
     WHERE d.match_id = $1 AND i.innings_number = $2 AND d.over_number = $3
     ORDER BY d.seq ASC`,
    [String(matchId), targetInnings, targetOver]
  );

  if (overBalls.length === 0) {
    const err = new Error(`No deliveries found for innings ${targetInnings}, over ${targetOver}`);
    err.code = 'OVER_NOT_FOUND';
    throw err;
  }

  const totalRuns = overBalls.reduce((sum, d) => sum + Number(d.runs_bat) + Number(d.extras), 0);
  const wickets = overBalls.filter((d) => d.is_wicket).length;

  const ai = getClient();
  const model = getModelName();

  const prompt = `Write a crisp 2-sentence cricket over-break summary using ONLY these ball-by-ball events. No invented facts.
Match status: ${match.status_text}
Over ${targetOver} totals: ${totalRuns} run(s), ${wickets} wicket(s)
Events:
${overBalls.map(formatDeliveryLine).join('\n')}`;

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
  });

  const summary = response.text?.trim();
  if (!summary) {
    throw new Error('Gemini returned an empty summary');
  }

  return {
    innings_number: targetInnings,
    over_number: targetOver,
    runs: totalRuns,
    wickets,
    summary,
    grounded_seq: groundedSeq,
    model,
  };
}