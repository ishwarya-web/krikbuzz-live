import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { pool } from './pool.js';

async function seed() {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Users (local dev accounts)
    const adminHash = await bcrypt.hash('admin123', 10);
    const fanHash = await bcrypt.hash('fan123', 10);

    await client.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'admin'), ($4, $5, $6, 'fan')
       ON CONFLICT (email) DO NOTHING`,
      ['Match Admin', 'admin@krikbuzz.live', adminHash, 'Cricket Fan', 'fan@krikbuzz.live', fanHash]
    );

    const { rows: [fanUser] } = await client.query(
      `SELECT id FROM users WHERE email = $1`,
      ['fan@krikbuzz.live']
    );

    // 2. Teams
    const teamsData = [
      ['India', 'IND', 'India', 'Wankhede Stadium, Mumbai'],
      ['Australia', 'AUS', 'Australia', 'Melbourne Cricket Ground'],
    ];

    for (const [name, shortName, country, homeVenue] of teamsData) {
      await client.query(
        `INSERT INTO teams (name, short_name, country, home_venue)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (short_name) DO NOTHING`,
        [name, shortName, country, homeVenue]
      );
    }

    const { rows: teamRows } = await client.query(
      `SELECT id, short_name FROM teams WHERE short_name IN ('IND', 'AUS')`
    );
    const teamId = Object.fromEntries(teamRows.map((t) => [t.short_name, t.id]));

    // 3. Players (sample demo stats for testing)
    const playersData = [
      [teamId.IND, 'Rohit Sharma', 45, 'batsman', 'Right-hand bat', 'Right-arm offbreak', 120, 3600, 1, 32.00, 140.00, 9.50, 'Explosive opening batter and powerplay aggressor.'],
      [teamId.IND, 'Virat Kohli', 18, 'batsman', 'Right-hand bat', 'Right-arm medium', 115, 3800, 4, 48.00, 137.00, 8.00, 'Consistent anchor and chase specialist.'],
      [teamId.IND, 'Suryakumar Yadav', 63, 'batsman', 'Right-hand bat', 'Right-arm medium', 70, 2300, 0, 40.00, 165.00, 0.00, '360-degree stroke maker in the middle overs.'],
      [teamId.IND, 'Hardik Pandya', 33, 'all_rounder', 'Right-hand bat', 'Right-arm fast-medium', 95, 1500, 75, 27.50, 145.00, 8.10, 'Impact seam-bowling all-rounder and finisher.'],
      [teamId.IND, 'Rishabh Pant', 17, 'wicket_keeper', 'Left-hand bat', null, 70, 1150, 0, 23.50, 127.00, 0.00, 'Attacking left-handed wicket-keeper batter.'],
      [teamId.IND, 'Jasprit Bumrah', 93, 'bowler', 'Right-hand bat', 'Right-arm fast', 65, 10, 80, 4.00, 65.00, 6.30, 'Pace spearhead famous for pinpoint yorkers.'],

      [teamId.AUS, 'Travis Head', 62, 'batsman', 'Left-hand bat', 'Right-arm offbreak', 35, 950, 1, 33.00, 158.00, 8.80, 'Aggressive left-handed opener.'],
      [teamId.AUS, 'Mitchell Marsh', 8, 'all_rounder', 'Right-hand bat', 'Right-arm medium', 60, 1500, 15, 32.00, 135.00, 8.20, 'Hard-hitting top-order batter and part-time seamer.'],
      [teamId.AUS, 'Glenn Maxwell', 32, 'all_rounder', 'Right-hand bat', 'Right-arm offbreak', 105, 2400, 40, 29.50, 154.00, 7.60, 'Dynamic finisher and handy off-spinner.'],
      [teamId.AUS, 'Josh Inglis', 48, 'wicket_keeper', 'Right-hand bat', null, 25, 620, 0, 29.00, 155.00, 0.00, 'Sharp glovework and quick scoring in the middle.'],
      [teamId.AUS, 'Pat Cummins', 30, 'bowler', 'Right-hand bat', 'Right-arm fast', 55, 150, 62, 12.00, 114.00, 7.30, 'Reliable fast bowler with clever slower balls.'],
      [teamId.AUS, 'Mitchell Starc', 56, 'bowler', 'Left-hand bat', 'Left-arm fast', 60, 90, 74, 9.50, 106.00, 7.70, 'Left-arm quick who swings the new ball sharply.'],
    ];

    const playerIdByName = {};
    for (const p of playersData) {
      const [team_id, name] = p;
      const existing = await client.query(
        `SELECT id FROM players WHERE team_id = $1 AND name = $2 LIMIT 1`,
        [team_id, name]
      );
      if (existing.rows.length > 0) {
        playerIdByName[name] = existing.rows[0].id;
      } else {
        const inserted = await client.query(
          `INSERT INTO players (
            team_id, name, jersey_number, role, batting_style, bowling_style,
            matches_played, runs_scored, wickets_taken, batting_average, strike_rate, economy_rate, bio
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
          RETURNING id`,
          p
        );
        playerIdByName[name] = inserted.rows[0].id;
      }
    }

    // 4. Matches
    const liveTitle = 'India vs Australia - 1st T20I';
    const existingLive = await client.query(
      `SELECT id FROM matches WHERE title = $1 LIMIT 1`,
      [liveTitle]
    );

    if (existingLive.rows.length === 0) {
      const { rows: [liveMatch] } = await client.query(
        `INSERT INTO matches (
          title, format, venue, team_a_id, team_b_id,
          toss_winner_id, toss_decision, status, total_overs,
          current_innings, last_seq, scheduled_at, status_text
        ) VALUES ($1, 'T20', $2, $3, $4, $3, 'bat', 'live', 20, 1, 7, NOW() - INTERVAL '10 minutes', $5)
        RETURNING id`,
        [
          liveTitle,
          'Wankhede Stadium, Mumbai',
          teamId.IND,
          teamId.AUS,
          'IND 15/0 (1.0 ov) - Live, Over 2 about to begin',
        ]
      );

      // 5. Innings 1 (after Over 1: 15/0, 6 legal balls, 1 wide)
      const { rows: [innings1] } = await client.query(
        `INSERT INTO innings (
          match_id, innings_number, batting_team_id, bowling_team_id,
          runs, wickets, legal_balls, extras,
          striker_id, non_striker_id, current_bowler_id, is_completed
        ) VALUES ($1, 1, $2, $3, 15, 0, 6, 1, $4, $5, $6, FALSE)
        RETURNING id`,
        [
          liveMatch.id,
          teamId.IND,
          teamId.AUS,
          playerIdByName['Virat Kohli'],
          playerIdByName['Rohit Sharma'],
          playerIdByName['Pat Cummins'],
        ]
      );

      // 6. Over 1 Deliveries (7 events: 6 legal balls + 1 wide)
      const deliveries = [
        [1, 1, 1, 'Rohit Sharma', 'Mitchell Starc', 1, 0, null, true, 'Full on the pads, tucked to fine leg to get off the mark.'],
        [2, 1, 2, 'Virat Kohli', 'Mitchell Starc', 4, 0, null, true, 'FOUR! Crisp cover drive racing across the Wankhede outfield.'],
        [3, 1, 3, 'Virat Kohli', 'Mitchell Starc', 0, 0, null, true, 'Good length outside off, solidly defended back to the bowler.'],
        [4, 1, 4, 'Virat Kohli', 'Mitchell Starc', 6, 0, null, true, 'SIX! Picked up effortlessly over deep mid-wicket!'],
        [5, 1, 5, 'Virat Kohli', 'Mitchell Starc', 0, 1, 'wide', false, 'WIDE! Drifts down the leg side, keeper gathers safely.'],
        [6, 1, 5, 'Virat Kohli', 'Mitchell Starc', 2, 0, null, true, 'Flicked into the deep square-leg gap, easy couple taken.'],
        [7, 1, 6, 'Virat Kohli', 'Mitchell Starc', 1, 0, null, true, 'Pushed to mid-on for a quick single to close an eventful over.'],
      ];

      for (const [seq, overNo, ballNo, batsman, bowler, runsBat, extras, extraType, isLegal, commentary] of deliveries) {
        await client.query(
          `INSERT INTO deliveries (
            match_id, innings_id, seq, over_number, ball_in_over,
            batsman_id, bowler_id, runs_bat, extras, extra_type,
            is_legal_ball, is_wicket, commentary
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,FALSE,$12)
          ON CONFLICT (match_id, seq) DO NOTHING`,
          [
            liveMatch.id,
            innings1.id,
            seq,
            overNo,
            ballNo,
            playerIdByName[batsman],
            playerIdByName[bowler],
            runsBat,
            extras,
            extraType,
            isLegal,
            commentary,
          ]
        );
      }

      // 7. Starter live chat message
      await client.query(
        `INSERT INTO chat_messages (match_id, user_id, body, moderation_status)
         VALUES ($1, $2, $3, 'approved')`,
        [liveMatch.id, fanUser.id, 'Electric start at Wankhede! What a six by Kohli!']
      );
    }

    const upcomingTitle = 'Australia vs India - 2nd T20I';
    const existingUpcoming = await client.query(
      `SELECT id FROM matches WHERE title = $1 LIMIT 1`,
      [upcomingTitle]
    );

    if (existingUpcoming.rows.length === 0) {
      await client.query(
        `INSERT INTO matches (
          title, format, venue, team_a_id, team_b_id,
          status, total_overs, current_innings, last_seq, scheduled_at, status_text
        ) VALUES ($1, 'T20', $2, $3, $4, 'upcoming', 20, 1, 0, NOW() + INTERVAL '2 days', 'Scheduled')`,
        [upcomingTitle, 'Melbourne Cricket Ground', teamId.AUS, teamId.IND]
      );
    }

    await client.query('COMMIT');

    const summary = await client.query(`
      SELECT
        (SELECT COUNT(*) FROM users) AS users,
        (SELECT COUNT(*) FROM teams) AS teams,
        (SELECT COUNT(*) FROM players) AS players,
        (SELECT COUNT(*) FROM matches) AS matches,
        (SELECT COUNT(*) FROM deliveries) AS deliveries,
        (SELECT COUNT(*) FROM chat_messages) AS chats
    `);
    console.log('Seed complete!', summary.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});