import 'dotenv/config';
import { pool } from './pool.js';

const ROLE_ORDER = {
  batsman: 1,
  wicket_keeper: 2,
  all_rounder: 3,
  bowler: 4,
};

const CANDIDATES = {
  IND: [
    { name: 'Rohit Sharma', role: 'batsman', jersey_number: 45, economy_rate: 0.0 },
    { name: 'Yashasvi Jaiswal', role: 'batsman', jersey_number: 64, economy_rate: 0.0 },
    { name: 'Virat Kohli', role: 'batsman', jersey_number: 18, economy_rate: 0.0 },
    { name: 'Suryakumar Yadav', role: 'batsman', jersey_number: 63, economy_rate: 0.0 },
    { name: 'Rishabh Pant', role: 'wicket_keeper', jersey_number: 17, economy_rate: 0.0 },
    { name: 'Hardik Pandya', role: 'all_rounder', jersey_number: 33, economy_rate: 8.1 },
    { name: 'Ravindra Jadeja', role: 'all_rounder', jersey_number: 8, economy_rate: 7.1 },
    { name: 'Axar Patel', role: 'all_rounder', jersey_number: 20, economy_rate: 7.2 },
    { name: 'Kuldeep Yadav', role: 'bowler', jersey_number: 23, economy_rate: 6.7 },
    { name: 'Jasprit Bumrah', role: 'bowler', jersey_number: 93, economy_rate: 6.3 },
    { name: 'Arshdeep Singh', role: 'bowler', jersey_number: 2, economy_rate: 8.2 },
    { name: 'Shubman Gill', role: 'batsman', jersey_number: 77, economy_rate: 0.0 },
    { name: 'KL Rahul', role: 'wicket_keeper', jersey_number: 1, economy_rate: 0.0 },
    { name: 'Mohammed Siraj', role: 'bowler', jersey_number: 73, economy_rate: 7.9 },
  ],
  AUS: [
    { name: 'Travis Head', role: 'batsman', jersey_number: 62, economy_rate: 0.0 },
    { name: 'Mitchell Marsh', role: 'all_rounder', jersey_number: 8, economy_rate: 7.8 },
    { name: 'David Warner', role: 'batsman', jersey_number: 31, economy_rate: 0.0 },
    { name: 'Steve Smith', role: 'batsman', jersey_number: 49, economy_rate: 0.0 },
    { name: 'Glenn Maxwell', role: 'all_rounder', jersey_number: 32, economy_rate: 7.6 },
    { name: 'Josh Inglis', role: 'wicket_keeper', jersey_number: 48, economy_rate: 0.0 },
    { name: 'Marcus Stoinis', role: 'all_rounder', jersey_number: 17, economy_rate: 8.4 },
    { name: 'Pat Cummins', role: 'bowler', jersey_number: 30, economy_rate: 7.3 },
    { name: 'Mitchell Starc', role: 'bowler', jersey_number: 56, economy_rate: 7.7 },
    { name: 'Adam Zampa', role: 'bowler', jersey_number: 88, economy_rate: 7.2 },
    { name: 'Josh Hazlewood', role: 'bowler', jersey_number: 38, economy_rate: 7.4 },
    { name: 'Cameron Green', role: 'all_rounder', jersey_number: 42, economy_rate: 8.2 },
    { name: 'Matthew Wade', role: 'wicket_keeper', jersey_number: 13, economy_rate: 0.0 },
    { name: 'Nathan Ellis', role: 'bowler', jersey_number: 12, economy_rate: 7.9 },
  ],
};

const CAPTAIN_PRIORITY = {
  IND: ['rohit sharma', 'suryakumar yadav', 'hardik pandya', 'virat kohli'],
  AUS: ['pat cummins', 'mitchell marsh', 'steve smith', 'travis head'],
};

function getCandidateRank(shortName, playerName) {
  const list = CANDIDATES[shortName] || [];
  const idx = list.findIndex((c) => c.name.toLowerCase() === playerName.toLowerCase());
  return idx === -1 ? 99 : idx;
}

async function run() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Create match_lineups table
    await client.query(`
      CREATE TABLE IF NOT EXISTS match_lineups (
        id BIGSERIAL PRIMARY KEY,
        match_id BIGINT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        team_id BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
        player_id BIGINT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        batting_order INT NOT NULL CHECK (batting_order BETWEEN 1 AND 11),
        is_captain BOOLEAN NOT NULL DEFAULT FALSE,
        is_wicket_keeper BOOLEAN NOT NULL DEFAULT FALSE,
        UNIQUE (match_id, player_id),
        UNIQUE (match_id, team_id, batting_order)
      )
    `);

    // 2. Inspect players columns so inserts match your schema
    const { rows: colRows } = await client.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'players'
      ORDER BY ordinal_position
    `);
    const playerCols = new Set(colRows.map((c) => c.column_name));
    const hasEconomy = playerCols.has('economy_rate');

    // 3. Top up IND and AUS to 11 players each
    const { rows: teams } = await client.query(
      `SELECT id, name, short_name FROM teams ORDER BY short_name ASC`
    );

    for (const team of teams) {
      const { rows: existing } = await client.query(
        `SELECT id, name, role, jersey_number
         FROM players
         WHERE team_id = $1`,
        [team.id]
      );

      const existingNames = new Set(existing.map((p) => p.name.trim().toLowerCase()));
      const usedJerseys = new Set(
        existing.map((p) => Number(p.jersey_number)).filter((n) => Number.isInteger(n) && n > 0)
      );

      const pickJersey = (preferred) => {
        if (!usedJerseys.has(preferred)) {
          usedJerseys.add(preferred);
          return preferred;
        }
        for (let n = 1; n <= 99; n++) {
          if (!usedJerseys.has(n)) {
            usedJerseys.add(n);
            return n;
          }
        }
        return preferred;
      };

      const poolList = CANDIDATES[team.short_name] || [];
      let count = existing.length;
      let added = 0;

      for (const cand of poolList) {
        if (count >= 11) break;
        if (existingNames.has(cand.name.toLowerCase())) continue;

        const jersey = pickJersey(cand.jersey_number);
        if (hasEconomy) {
          await client.query(
            `INSERT INTO players (team_id, name, role, jersey_number, economy_rate)
             VALUES ($1, $2, $3, $4, $5)`,
            [team.id, cand.name, cand.role, jersey, cand.economy_rate]
          );
        } else {
          await client.query(
            `INSERT INTO players (team_id, name, role, jersey_number)
             VALUES ($1, $2, $3, $4)`,
            [team.id, cand.name, cand.role, jersey]
          );
        }
        existingNames.add(cand.name.toLowerCase());
        count++;
        added++;
      }

      console.log(`${team.short_name}: had ${existing.length}, added ${added}, now ${count} players`);
    }

    // 4. Seed Playing XI for every existing match (skip if already populated)
    const { rows: matches } = await client.query(
      `SELECT id, title, team_a_id, team_b_id FROM matches ORDER BY id ASC`
    );

    for (const match of matches) {
      const { rows: activeInnings } = await client.query(
        `SELECT striker_id, non_striker_id, current_bowler_id
         FROM innings
         WHERE match_id = $1`,
        [match.id]
      );
      const { rows: deliveredIds } = await client.query(
        `SELECT DISTINCT batsman_id AS pid FROM deliveries WHERE match_id = $1
         UNION
         SELECT DISTINCT bowler_id AS pid FROM deliveries WHERE match_id = $1`,
        [match.id]
      );

      const mustInclude = new Set();
      for (const inn of activeInnings) {
        if (inn.striker_id) mustInclude.add(String(inn.striker_id));
        if (inn.non_striker_id) mustInclude.add(String(inn.non_striker_id));
        if (inn.current_bowler_id) mustInclude.add(String(inn.current_bowler_id));
      }
      for (const d of deliveredIds) {
        if (d.pid) mustInclude.add(String(d.pid));
      }

      for (const teamId of [match.team_a_id, match.team_b_id]) {
        const team = teams.find((t) => String(t.id) === String(teamId));
        if (!team) continue;

        const { rows: [cnt] } = await client.query(
          `SELECT COUNT(*)::int AS total
           FROM match_lineups
           WHERE match_id = $1 AND team_id = $2`,
          [match.id, team.id]
        );
        if (cnt.total > 0) {
          console.log(`Match ${match.id} ${team.short_name}: already has ${cnt.total} lineup rows, skipping`);
          continue;
        }

        const { rows: teamPlayers } = await client.query(
          `SELECT id, name, role, jersey_number
           FROM players
           WHERE team_id = $1`,
          [team.id]
        );

        const pinned = teamPlayers.filter((p) => mustInclude.has(String(p.id)));
        const others = teamPlayers.filter((p) => !mustInclude.has(String(p.id)));

        const xi = [...pinned, ...others].slice(0, 11).sort((a, b) => {
          const roleDiff = (ROLE_ORDER[a.role] || 9) - (ROLE_ORDER[b.role] || 9);
          if (roleDiff !== 0) return roleDiff;
          const rankDiff =
            getCandidateRank(team.short_name, a.name) -
            getCandidateRank(team.short_name, b.name);
          if (rankDiff !== 0) return rankDiff;
          return (Number(a.jersey_number) || 99) - (Number(b.jersey_number) || 99);
        });

        const capList = CAPTAIN_PRIORITY[team.short_name] || [];
        const captain =
          capList
            .map((cname) => xi.find((p) => p.name.toLowerCase() === cname))
            .find(Boolean) || xi[0];
        const keeper = xi.find((p) => p.role === 'wicket_keeper') || null;

        for (let i = 0; i < xi.length; i++) {
          const p = xi[i];
          const isCaptain = captain ? String(p.id) === String(captain.id) : false;
          const isKeeper = keeper ? String(p.id) === String(keeper.id) : false;

          await client.query(
            `INSERT INTO match_lineups (
               match_id, team_id, player_id, batting_order, is_captain, is_wicket_keeper
             ) VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT DO NOTHING`,
            [match.id, team.id, p.id, i + 1, isCaptain, isKeeper]
          );
        }

        const summary = xi
          .map((p, i) => {
            const tags = [
              captain && String(p.id) === String(captain.id) ? 'C' : '',
              keeper && String(p.id) === String(keeper.id) ? 'WK' : '',
            ]
              .filter(Boolean)
              .join('/');
            return `${i + 1}. ${p.name}${tags ? ` (${tags})` : ''}`;
          })
          .join(', ');
        console.log(`Match ${match.id} ${team.short_name} XI: ${summary}`);
      }
    }

    await client.query('COMMIT');
    console.log('players columns:', [...playerCols].join(', '));
    console.log('Migration complete.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration failed:', err.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

run();